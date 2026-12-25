/* eslint-disable @typescript-eslint/require-await -- the Firestore doubles
   mirror the async Admin-SDK surface without awaiting anything. */

import { describe, it, expect, vi, beforeEach } from 'vitest';

import {
  computeStudentUid,
  DEFAULT_CLASSLINK_ORG_ID,
} from '../classlinkShared';
import { classroomAddonNet } from '../classroomAddonAuth';
import {
  oneRosterUidsByEmail,
  oneRosterUidsByUniqueEmail,
  resolveClasslinkIdentity,
} from './classlinkBridge';

const HMAC = 'test-hmac-secret';
const CREDS = {
  tenantUrl: 'https://tenant.example',
  clientId: 'cl-id',
  clientSecret: 'cl-secret',
};

const store = new Map<string, Record<string, unknown>>();

const db = {
  doc: (path: string) => ({
    get: async () => {
      const data = store.get(path);
      return { exists: !!data, data: () => data };
    },
    set: async (data: Record<string, unknown>) => {
      store.set(path, { ...(store.get(path) ?? {}), ...data });
    },
  }),
  collection: (name: string) => ({
    where: (field: string, _op: string, value: unknown) => ({
      limit: () => ({
        get: async () => ({
          docs: [...store]
            .filter(([p, v]) => p.startsWith(`${name}/`) && v[field] === value)
            .map(([p, v]) => ({ id: p.slice(name.length + 1), data: () => v })),
        }),
      }),
    }),
  }),
} as unknown as Parameters<typeof resolveClasslinkIdentity>[0];

const ROSTER = [
  {
    sourcedId: 'sid-alice',
    email: 'Alice@school.edu',
    givenName: 'Alice',
    familyName: 'A',
  },
  {
    sourcedId: 'sid-bob',
    email: 'bob@school.edu',
    givenName: 'Bob',
    familyName: 'B',
  },
];

function linkSection(contextId = 'ctx-1', classlinkClassId = 'class-7') {
  store.set(`lti_course_links/${contextId}`, {
    classlinkClassId,
    teacherUid: 'teacher-1',
  });
}

function input(overrides: Record<string, unknown> = {}) {
  return {
    contextId: 'ctx-1' as string | null,
    email: 'alice@school.edu' as string | null,
    subUid: 'sub-uid-alice',
    hmacSecret: HMAC,
    classlink: CREDS,
    ...overrides,
  };
}

const spyOnFetchStudents = () =>
  vi.spyOn(classroomAddonNet, 'fetchClassStudents');
let fetchSpy: ReturnType<typeof spyOnFetchStudents>;

beforeEach(() => {
  store.clear();
  vi.restoreAllMocks();
  fetchSpy = spyOnFetchStudents().mockResolvedValue(ROSTER);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('resolveClasslinkIdentity — live match', () => {
  it('mints the SAME uid ClassLink SSO would, and reports the class id', async () => {
    linkSection();
    const result = await resolveClasslinkIdentity(db, input());
    expect(result).toEqual({
      uid: computeStudentUid('sid-alice', HMAC, DEFAULT_CLASSLINK_ORG_ID),
      classlinkClassId: 'class-7',
      live: true,
    });
  });

  it('matches the roster email case-insensitively', async () => {
    linkSection();
    const result = await resolveClasslinkIdentity(
      db,
      input({ email: 'BOB@SCHOOL.EDU' })
    );
    expect(result?.uid).toBe(
      computeStudentUid('sid-bob', HMAC, DEFAULT_CLASSLINK_ORG_ID)
    );
  });

  it('records the sticky mapping keyed by the sub-derived uid', async () => {
    linkSection();
    await resolveClasslinkIdentity(db, input());
    expect(store.get('lti_identity_bridge/sub-uid-alice')).toMatchObject({
      classlinkUid: computeStudentUid(
        'sid-alice',
        HMAC,
        DEFAULT_CLASSLINK_ORG_ID
      ),
      classlinkClassId: 'class-7',
    });
  });
});

describe('resolveClasslinkIdentity — co-teachers', () => {
  it("falls back to a co-teacher's linked class when the first class misses", async () => {
    store.set('lti_course_links/ctx-1', {
      classlinkClassId: 'class-7',
      teacherUid: 'teacher-1',
      contextId: 'ctx-1',
    });
    store.set('lti_course_links/ctx-1~teacher-2', {
      classlinkClassId: 'class-8',
      teacherUid: 'teacher-2',
      contextId: 'ctx-1',
    });
    fetchSpy.mockImplementation(async (_t, _i, _s, classId) =>
      classId === 'class-8' ? ROSTER : []
    );
    const result = await resolveClasslinkIdentity(db, input());
    expect(result).toEqual({
      uid: computeStudentUid('sid-alice', HMAC, DEFAULT_CLASSLINK_ORG_ID),
      classlinkClassId: 'class-8',
      live: true,
    });
  });

  it("still tries a co-teacher's class when the first class fails to load", async () => {
    store.set('lti_course_links/ctx-1', {
      classlinkClassId: 'class-7',
      teacherUid: 'teacher-1',
      contextId: 'ctx-1',
    });
    store.set('lti_course_links/ctx-1~teacher-2', {
      classlinkClassId: 'class-8',
      teacherUid: 'teacher-2',
      contextId: 'ctx-1',
    });
    fetchSpy.mockImplementation(async (_t, _i, _s, classId) => {
      if (classId === 'class-7') throw new Error('404');
      return ROSTER;
    });
    const result = await resolveClasslinkIdentity(db, input());
    expect(result?.classlinkClassId).toBe('class-8');
  });

  it('does not refetch a class the co-teacher shares', async () => {
    store.set('lti_course_links/ctx-1', {
      classlinkClassId: 'class-7',
      teacherUid: 'teacher-1',
      contextId: 'ctx-1',
    });
    store.set('lti_course_links/ctx-1~teacher-2', {
      classlinkClassId: 'class-7',
      teacherUid: 'teacher-2',
      contextId: 'ctx-1',
    });
    await resolveClasslinkIdentity(db, input({ email: 'nobody@school.edu' }));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

describe('resolveClasslinkIdentity — no bridge applies', () => {
  it('returns null for an unlinked section without fetching OneRoster', async () => {
    const result = await resolveClasslinkIdentity(db, input());
    expect(result).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns null when the platform released no email', async () => {
    linkSection();
    const result = await resolveClasslinkIdentity(db, input({ email: null }));
    expect(result).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns null when ClassLink is not configured', async () => {
    linkSection();
    const result = await resolveClasslinkIdentity(
      db,
      input({ classlink: { ...CREDS, tenantUrl: '' } })
    );
    expect(result).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns null when the student is not in the OneRoster roster', async () => {
    linkSection();
    const result = await resolveClasslinkIdentity(
      db,
      input({ email: 'carol@school.edu' })
    );
    expect(result).toBeNull();
  });

  it('refuses a slash-bearing contextId rather than escaping the collection', async () => {
    store.set('lti_course_links/ctx-1/evil/doc', {
      classlinkClassId: 'class-9',
    });
    const result = await resolveClasslinkIdentity(
      db,
      input({ contextId: 'ctx-1/evil/doc' })
    );
    expect(result).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('writes no sticky doc when nothing resolved', async () => {
    linkSection();
    await resolveClasslinkIdentity(db, input({ email: 'carol@school.edu' }));
    expect(store.has('lti_identity_bridge/sub-uid-alice')).toBe(false);
  });
});

describe('resolveClasslinkIdentity — stickiness', () => {
  it('restores the stored identity when OneRoster fails mid-assignment', async () => {
    linkSection();
    await resolveClasslinkIdentity(db, input());
    fetchSpy.mockRejectedValue(new Error('OneRoster 503'));

    const result = await resolveClasslinkIdentity(db, input());
    expect(result).toEqual({
      uid: computeStudentUid('sid-alice', HMAC, DEFAULT_CLASSLINK_ORG_ID),
      classlinkClassId: 'class-7',
      live: false,
    });
  });

  it('restores the stored identity when the section link disappears', async () => {
    linkSection();
    await resolveClasslinkIdentity(db, input());
    store.delete('lti_course_links/ctx-1');

    const result = await resolveClasslinkIdentity(db, input());
    expect(result?.uid).toBe(
      computeStudentUid('sid-alice', HMAC, DEFAULT_CLASSLINK_ORG_ID)
    );
    expect(result?.live).toBe(false);
  });

  it('restores the stored identity on a privacy-stripped relaunch (no contextId)', async () => {
    linkSection();
    await resolveClasslinkIdentity(db, input());

    const result = await resolveClasslinkIdentity(
      db,
      input({ contextId: null, email: null })
    );
    expect(result?.uid).toBe(
      computeStudentUid('sid-alice', HMAC, DEFAULT_CLASSLINK_ORG_ID)
    );
  });

  it('prefers a fresh live match over the stored one after a roster change', async () => {
    linkSection();
    await resolveClasslinkIdentity(db, input());
    fetchSpy.mockResolvedValue([
      { ...ROSTER[0], sourcedId: 'sid-alice-renamed' },
    ]);

    const result = await resolveClasslinkIdentity(db, input());
    expect(result?.uid).toBe(
      computeStudentUid('sid-alice-renamed', HMAC, DEFAULT_CLASSLINK_ORG_ID)
    );
    expect(result?.live).toBe(true);
    expect(store.get('lti_identity_bridge/sub-uid-alice')?.classlinkUid).toBe(
      computeStudentUid('sid-alice-renamed', HMAC, DEFAULT_CLASSLINK_ORG_ID)
    );
  });

  it('ignores a malformed sticky doc rather than minting a bad uid', async () => {
    store.set('lti_identity_bridge/sub-uid-alice', { classlinkUid: 42 });
    const result = await resolveClasslinkIdentity(db, input());
    expect(result).toBeNull();
  });
});

describe('resolveClasslinkIdentity — never blocks the student', () => {
  it('returns null instead of throwing when every Firestore read fails', async () => {
    const brokenDb = {
      doc: () => ({
        get: async () => {
          throw new Error('firestore down');
        },
        set: async () => {},
      }),
    } as unknown as Parameters<typeof resolveClasslinkIdentity>[0];

    await expect(
      resolveClasslinkIdentity(brokenDb, input())
    ).resolves.toBeNull();
  });

  it('still returns the live identity when the sticky write fails', async () => {
    linkSection();
    const failingDb = {
      doc: (path: string) => ({
        get: async () => {
          const data = store.get(path);
          return { exists: !!data, data: () => data };
        },
        set: async () => {
          throw new Error('write denied');
        },
      }),
    } as unknown as Parameters<typeof resolveClasslinkIdentity>[0];

    const result = await resolveClasslinkIdentity(failingDb, input());
    expect(result?.uid).toBe(
      computeStudentUid('sid-alice', HMAC, DEFAULT_CLASSLINK_ORG_ID)
    );
  });
});

describe('oneRosterUidsByUniqueEmail', () => {
  const TWINS = [
    ...ROSTER,
    {
      sourcedId: 'sid-alice-2',
      email: 'alice@SCHOOL.edu',
      givenName: 'Alice',
      familyName: 'Two',
    },
  ];

  it('maps each email that one student holds', async () => {
    const map = await oneRosterUidsByUniqueEmail(CREDS, 'class-7', HMAC);
    expect(map.get('alice@school.edu')).toBe(
      computeStudentUid('sid-alice', HMAC, DEFAULT_CLASSLINK_ORG_ID)
    );
    expect(map.get('bob@school.edu')).toBe(
      computeStudentUid('sid-bob', HMAC, DEFAULT_CLASSLINK_ORG_ID)
    );
  });

  it('drops an email two ClassLink students share', async () => {
    fetchSpy.mockResolvedValue(TWINS);
    const map = await oneRosterUidsByUniqueEmail(CREDS, 'class-7', HMAC);
    expect(map.has('alice@school.edu')).toBe(false);
    expect(map.has('bob@school.edu')).toBe(true);
  });

  it('keeps an email whose row is repeated for the same student', async () => {
    fetchSpy.mockResolvedValue([...ROSTER, ...ROSTER]);
    const map = await oneRosterUidsByUniqueEmail(CREDS, 'class-7', HMAC);
    expect(map.get('alice@school.edu')).toBe(
      computeStudentUid('sid-alice', HMAC, DEFAULT_CLASSLINK_ORG_ID)
    );
  });

  it('leaves the first-wins lookup unchanged for its other callers', async () => {
    fetchSpy.mockResolvedValue(TWINS);
    const map = await oneRosterUidsByEmail(CREDS, 'class-7', HMAC);
    expect(map.get('alice@school.edu')).toBe(
      computeStudentUid('sid-alice', HMAC, DEFAULT_CLASSLINK_ORG_ID)
    );
  });
});
