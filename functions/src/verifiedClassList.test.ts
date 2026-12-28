/* eslint-disable @typescript-eslint/require-await -- mocks mirror the async Admin SDK surface. */
import { describe, it, expect, vi } from 'vitest';

const issuer = vi.hoisted((): { email: string | null } => ({
  email: 't@lakev.k12.mn.us',
}));
vi.mock('./firebaseAdmin', () => ({
  auth: () => ({
    getUser: async () => ({ email: issuer.email, emailVerified: true }),
  }),
}));
vi.mock('./classlinkShared', () => ({
  DEFAULT_CLASSLINK_ORG_ID: 'orono',
  normalizeEmailDomain: (email: string) => email.slice(email.indexOf('@')),
  resolveOrgIdForDomain: async () => 'lakev',
}));

import {
  MAX_CLASSLINK_IDS,
  MAX_LMS_IDS,
  MAX_VERIFIED_CLASS_IDS,
  isLmsClassId,
  mergeVerifiedClasses,
  missingFromVerified,
  refusedAddedClassTargets,
  refusedClassTargets,
  staffEmailFromToken,
  unverifiedClassIds,
  writeVerifiedClasses,
} from './verifiedClassList';

type Doc = Record<string, unknown>;

function stubDb(docs: Record<string, Doc>) {
  const ref = (path: string) => ({ path });
  return {
    docs,
    doc: (path: string) => ({
      path,
      get: () =>
        Promise.resolve({ exists: path in docs, data: () => docs[path] }),
    }),
    collection: (c: string) => ({ doc: (id: string) => ref(`${c}/${id}`) }),
    runTransaction: async <T>(
      fn: (tx: {
        get: (r: { path: string }) => Promise<unknown>;
        set: (r: { path: string }, d: Doc) => void;
      }) => Promise<T>
    ) =>
      fn({
        get: async (r) => ({
          exists: r.path in docs,
          data: () => docs[r.path],
        }),
        set: (r, d) => {
          docs[r.path] = d;
        },
      }),
  } as never;
}

describe('mergeVerifiedClasses', () => {
  it('replaces ClassLink and test parts and keeps LMS ids', () => {
    const out = mergeVerifiedClasses(
      { classlink: ['old'], test: ['t-old'], lms: ['schoology:1'] },
      {
        issuerOrgId: 'orono',
        classlink: ['cl-1', 'cl-1'],
        test: ['t-1'],
        addLms: ['classroom:9'],
      },
      5
    );
    expect(out).toEqual({
      ids: ['cl-1', 't-1', 'schoology:1', 'classroom:9'],
      classlink: ['cl-1'],
      test: ['t-1'],
      lms: ['schoology:1', 'classroom:9'],
      updatedAt: 5,
      classlinkAt: 5,
    });
  });

  it('keeps the stored part when a source could not answer', () => {
    const out = mergeVerifiedClasses(
      { classlink: ['cl-1'], test: ['t-1'], lms: [] },
      { classlink: null, test: null },
      1
    );
    expect(out.ids).toEqual(['cl-1', 't-1']);
    expect(out.classlinkAt).toBeUndefined();
    expect(
      mergeVerifiedClasses({ classlinkAt: 3 }, { classlink: null, test: [] }, 9)
        .classlinkAt
    ).toBe(3);
  });

  it('accepts only prefixed LMS ids and drops malformed entries', () => {
    const out = mergeVerifiedClasses(
      { classlink: ['ok', 7, '', 'x'.repeat(301)] },
      {
        classlink: null,
        test: [],
        addLms: ['cl-2', 'schoology:', 'classroom:5'],
      },
      1
    );
    expect(out.ids).toEqual(['ok', 'classroom:5']);
  });

  it('caps each source and keeps the newest LMS ids', () => {
    const many = Array.from(
      { length: MAX_CLASSLINK_IDS + 5 },
      (_, i) => `c${i}`
    );
    const oldLms = Array.from(
      { length: MAX_LMS_IDS },
      (_, i) => `schoology:${i}`
    );
    const out = mergeVerifiedClasses(
      { lms: oldLms },
      {
        issuerOrgId: 'orono',
        classlink: many,
        test: [],
        addLms: ['classroom:new', 'schoology:0'],
      },
      1
    );
    expect(out.classlink).toHaveLength(MAX_CLASSLINK_IDS);
    expect(out.lms).toHaveLength(MAX_LMS_IDS);
    expect(out.lms.slice(-2)).toEqual(['classroom:new', 'schoology:0']);
    expect(out.lms).not.toContain('schoology:1');
    expect(out.ids).toContain('classroom:new');
    expect(out.ids.length).toBeLessThanOrEqual(MAX_VERIFIED_CLASS_IDS);
  });

  it('adds dialog classes without marking ClassLink freshly read', () => {
    const out = mergeVerifiedClasses(
      { classlink: ['a'], classlinkAt: 2 },
      {
        issuerOrgId: 'orono',
        classlink: null,
        test: null,
        addClasslink: ['b'],
      },
      9
    );
    expect(out.classlink).toEqual(['b', 'a']);
    expect(out.classlinkAt).toBe(2);
  });

  it('qualifies new and already stored ids outside Orono, never LMS ids', () => {
    const out = mergeVerifiedClasses(
      { classlink: ['a', 'lakev:b'], lms: ['schoology:1'] },
      {
        issuerOrgId: 'lakev',
        classlink: null,
        addClasslink: ['b', 'c'],
        test: ['t-1'],
        addLms: ['classroom:9'],
      },
      1
    );
    expect(out.ids).toEqual([
      'lakev:b',
      'lakev:c',
      'lakev:a',
      'lakev:t-1',
      'schoology:1',
      'classroom:9',
    ]);
  });

  it('refuses class ids whose district is unknown', () => {
    for (const sources of [
      { classlink: ['a'], test: null },
      { classlink: null, test: ['t'] },
      { classlink: null, test: null, addClasslink: ['a'] },
    ]) {
      expect(() => mergeVerifiedClasses(undefined, sources, 1)).toThrow(
        'The district of a class id is unknown'
      );
    }
  });
});

describe('missingFromVerified', () => {
  const missing = (verified: string[], ids: string[]) =>
    missingFromVerified(stubDb({}), 'u', new Set(verified), ids);

  it('matches either form of the district the teacher belongs to', async () => {
    expect(await missing(['lakev:a'], ['a', 'lakev:b'])).toEqual(['lakev:b']);
    expect(await missing(['a'], ['lakev:a'])).toEqual([]);
  });

  it('never matches the prefix of another district', async () => {
    expect(await missing(['lakev:a'], ['other:a'])).toEqual(['other:a']);
  });

  it('refuses the raw id when the teacher has no known account', async () => {
    issuer.email = null;
    expect(await missing(['lakev:a'], ['a'])).toEqual(['a']);
    issuer.email = 't@lakev.k12.mn.us';
  });
});

describe('isLmsClassId', () => {
  it('needs a known prefix and a non-empty id', () => {
    expect(isLmsClassId('schoology:abc')).toBe(true);
    expect(isLmsClassId('classroom:1')).toBe(true);
    expect(isLmsClassId('classroom:')).toBe(false);
    expect(isLmsClassId('lti:1')).toBe(false);
  });
});

describe('staffEmailFromToken', () => {
  it('returns a verified staff address, lowercased', () => {
    expect(
      staffEmailFromToken({ email: 'T@Orono.k12.mn.us', email_verified: true })
    ).toBe('t@orono.k12.mn.us');
  });

  it('refuses students, PIN tokens and unverified addresses', () => {
    expect(
      staffEmailFromToken({
        email: 'a@b.c',
        email_verified: true,
        studentRole: true,
      })
    ).toBeNull();
    expect(
      staffEmailFromToken({
        email: 'a@b.c',
        email_verified: true,
        pinLogin: true,
      })
    ).toBeNull();
    expect(
      staffEmailFromToken({ email: 'a@b.c', email_verified: false })
    ).toBeNull();
    expect(staffEmailFromToken(null)).toBeNull();
  });
});

describe('unverifiedClassIds', () => {
  it('returns the ids missing from the list', async () => {
    const db = stubDb({
      'verified_classes/u': { ids: ['a', 'b'], classlinkAt: 1 },
    });
    expect(await unverifiedClassIds(db, 'u', ['a', 'c'])).toEqual(['c']);
  });

  it('does not narrow a teacher with no list, or one ClassLink never answered for', async () => {
    expect(await unverifiedClassIds(stubDb({}), 'u', ['a'])).toEqual([]);
    const db = stubDb({ 'verified_classes/u': { ids: ['schoology:1'] } });
    expect(await unverifiedClassIds(db, 'u', ['a'])).toEqual([]);
  });

  it('narrows those teachers too once super admins turn on enforce', async () => {
    const enforce = { enabled: true, enforce: true };
    const none = stubDb({ 'admin_settings/verified_classes_fill': enforce });
    expect(await unverifiedClassIds(none, 'u', ['a'])).toEqual(['a']);
    const uncounted = stubDb({
      'admin_settings/verified_classes_fill': enforce,
      'verified_classes/u': { ids: ['schoology:1'] },
    });
    expect(
      await unverifiedClassIds(uncounted, 'u', ['a', 'schoology:1'])
    ).toEqual(['a']);
  });

  it('keeps the allowance when the fill switch is on without enforce', async () => {
    const db = stubDb({
      'admin_settings/verified_classes_fill': { enabled: true },
    });
    expect(await unverifiedClassIds(db, 'u', ['a'])).toEqual([]);
  });
});

describe('refusedClassTargets', () => {
  const listed = { ids: ['a'], classlinkAt: 1 };

  it('passes one unlisted LMS id in first place before enforce, as the rule does', async () => {
    const db = stubDb({ 'verified_classes/u': listed });
    expect(await refusedClassTargets(db, 'u', ['schoology:1', 'a'])).toEqual(
      []
    );
    expect(await refusedClassTargets(db, 'u', ['classroom:9'])).toEqual([]);
  });

  it('refuses the LMS id anywhere but first, a second unlisted id, or a non-LMS id', async () => {
    const db = stubDb({ 'verified_classes/u': listed });
    expect(await refusedClassTargets(db, 'u', ['a', 'schoology:1'])).toEqual([
      'schoology:1',
    ]);
    expect(
      await refusedClassTargets(db, 'u', ['schoology:1', 'classroom:2'])
    ).toEqual(['schoology:1', 'classroom:2']);
    expect(await refusedClassTargets(db, 'u', ['schoology:1', 'b'])).toEqual([
      'schoology:1',
      'b',
    ]);
    expect(await refusedClassTargets(db, 'u', ['b'])).toEqual(['b']);
    expect(await refusedClassTargets(db, 'u', ['schoology:'])).toEqual([
      'schoology:',
    ]);
    expect(await refusedClassTargets(db, 'u', ['schoology:\n'])).toEqual([
      'schoology:\n',
    ]);
  });

  it('treats newlines, carriage returns and line separators as the rule does', async () => {
    const db = stubDb({ 'verified_classes/u': listed });
    expect(await refusedClassTargets(db, 'u', ['schoology:1\n'])).toEqual([
      'schoology:1\n',
    ]);
    expect(await refusedClassTargets(db, 'u', ['schoology:1\nx'])).toEqual([
      'schoology:1\nx',
    ]);
    expect(await refusedClassTargets(db, 'u', ['schoology:1\r'])).toEqual([]);
    expect(
      await refusedClassTargets(db, 'u', ['classroom:\u2028', 'a'])
    ).toEqual([]);
    expect(await refusedClassTargets(db, 'u', ['schoology:\u2029x'])).toEqual(
      []
    );
  });

  it('refuses nothing before enforce when the list is missing or uncounted', async () => {
    expect(await refusedClassTargets(stubDb({}), 'u', ['b', 'c'])).toEqual([]);
    const uncounted = stubDb({ 'verified_classes/u': { ids: ['a'] } });
    expect(await refusedClassTargets(uncounted, 'u', ['b'])).toEqual([]);
  });

  it('refuses the unlisted LMS id once enforce is on', async () => {
    const db = stubDb({
      'verified_classes/u': listed,
      'admin_settings/verified_classes_fill': { enforce: true },
    });
    expect(await refusedClassTargets(db, 'u', ['schoology:1', 'a'])).toEqual([
      'schoology:1',
    ]);
  });
});

describe('refusedAddedClassTargets', () => {
  const listed = { ids: ['a'], classlinkAt: 1 };

  it('checks only ids the write adds, as classTargetsWriteOk does', async () => {
    const db = stubDb({ 'verified_classes/u': listed });
    expect(
      await refusedAddedClassTargets(db, 'u', ['a', 'kept', 'new'], ['kept'])
    ).toEqual(['new']);
    expect(
      await refusedAddedClassTargets(db, 'u', ['kept'], ['kept', 'gone'])
    ).toEqual([]);
  });

  it('passes an unlisted LMS id only when it leads the whole list', async () => {
    const db = stubDb({ 'verified_classes/u': listed });
    expect(
      await refusedAddedClassTargets(db, 'u', ['schoology:1', 'kept'], ['kept'])
    ).toEqual([]);
    expect(
      await refusedAddedClassTargets(db, 'u', ['kept', 'schoology:1'], ['kept'])
    ).toEqual(['schoology:1']);
  });
});

describe('writeVerifiedClasses', () => {
  it('merges into the stored doc', async () => {
    const docs: Record<string, Doc> = {
      'verified_classes/u': {
        classlink: ['a'],
        test: [],
        lms: ['schoology:1'],
      },
    };
    await writeVerifiedClasses(
      stubDb(docs),
      'u',
      { classlink: null, test: null, addLms: ['classroom:2'] },
      9
    );
    expect(docs['verified_classes/u']).toMatchObject({
      ids: ['a', 'schoology:1', 'classroom:2'],
      updatedAt: 9,
    });
  });
});
