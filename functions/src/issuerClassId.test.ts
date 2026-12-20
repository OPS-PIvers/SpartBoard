import { describe, it, expect, vi, beforeEach } from 'vitest';

const { getUser } = vi.hoisted(() => ({ getUser: vi.fn() }));
vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  auth: () => ({ getUser }),
}));

import {
  mayCarryDistrictPrefix,
  rawClassIdForEmail,
  rawClassIdsForEmail,
  teacherIssuerOrgs,
} from './issuerClassId';
import { unverifiedClassIds } from './verifiedClassList';
import { loadTestClassMembership } from './studentTargetDirectory';

type Doc = Record<string, unknown>;

function stubDb(docs: Record<string, Doc>, domainOrgs: Record<string, string>) {
  const lookups: string[] = [];
  const db = {
    doc: (path: string) => ({
      get: () =>
        Promise.resolve({
          exists: path in docs,
          data: () => docs[path],
          get: (field: string) => docs[path]?.[field],
        }),
    }),
    collectionGroup: () => {
      let domain = '';
      const q = {
        where: (field: string, _op: string, value: string) => {
          if (field === 'domain') domain = value;
          return q;
        },
        get: () => {
          lookups.push(domain);
          const orgId = domainOrgs[domain];
          return Promise.resolve({
            docs: orgId
              ? [
                  {
                    ref: {
                      path: `organizations/${orgId}/domains/d1`,
                      parent: { parent: { id: orgId } },
                    },
                  },
                ]
              : [],
          });
        },
      };
      return q;
    },
  };
  return { db: db as never, lookups };
}

const domains = { '@orono.k12.mn.us': 'orono', '@lakeview.org': 'lakeview' };

beforeEach(() => {
  getUser.mockReset();
});

describe('mayCarryDistrictPrefix', () => {
  it('skips ids that can never hold a district prefix', () => {
    for (const id of ['sec-1', 'schoology:1', 'classroom:2', 'local:3'])
      expect(mayCarryDistrictPrefix(id)).toBe(false);
    expect(mayCarryDistrictPrefix('lakeview:sec-1')).toBe(true);
  });
});

describe('rawClassIdForEmail', () => {
  it('passes a raw Orono id through without a lookup', async () => {
    const { db, lookups } = stubDb({}, domains);
    expect(await rawClassIdForEmail(db, 'sec-1', 't@orono.k12.mn.us')).toBe(
      'sec-1'
    );
    expect(lookups).toEqual([]);
  });

  it('strips the prefix of the teacher district only', async () => {
    const { db } = stubDb({}, domains);
    expect(
      await rawClassIdForEmail(db, 'lakeview:sec-1', 't@lakeview.org')
    ).toBe('sec-1');
    expect(
      await rawClassIdForEmail(db, 'lakeview:sec-1', 't@orono.k12.mn.us')
    ).toBe('lakeview:sec-1');
  });

  it('keeps the prefix when the teacher district is unknown', async () => {
    const { db } = stubDb({}, domains);
    expect(
      await rawClassIdForEmail(db, 'lakeview:sec-1', 't@unknown.org')
    ).toBe('lakeview:sec-1');
  });
});

describe('rawClassIdsForEmail', () => {
  it('returns ids unchanged with no lookup when none can carry a prefix', async () => {
    const { db, lookups } = stubDb({}, domains);
    const raw = await rawClassIdsForEmail(
      db,
      ['sec-1', 'schoology:2'],
      't@lakeview.org'
    );
    expect(raw('sec-1')).toBe('sec-1');
    expect(lookups).toEqual([]);
  });

  it('strips only the teacher district and keeps it when unknown', async () => {
    const { db } = stubDb({}, domains);
    const raw = await rawClassIdsForEmail(db, ['lakeview:a'], 't@lakeview.org');
    expect(raw('lakeview:a')).toBe('a');
    expect(raw('other:a')).toBe('other:a');
    const none = await rawClassIdsForEmail(db, ['lakeview:a'], undefined);
    expect(none('lakeview:a')).toBe('lakeview:a');
  });
});

describe('teacherIssuerOrgs', () => {
  it('looks nothing up for raw ids and once per teacher otherwise', async () => {
    getUser.mockResolvedValue({ email: 't@lakeview.org', emailVerified: true });
    const { db, lookups } = stubDb({}, domains);
    const orgs = teacherIssuerOrgs(db);
    expect(await orgs('t1', ['sec-1', 'roster:r'])).toBeNull();
    expect(getUser).not.toHaveBeenCalled();
    expect(await orgs('t1', ['lakeview:sec-1'])).toBe('lakeview');
    expect(await orgs('t1', ['lakeview:sec-2'])).toBe('lakeview');
    expect(getUser).toHaveBeenCalledTimes(1);
    expect(lookups).toEqual(['@lakeview.org']);
  });

  it('gives no org for an unverified teacher', async () => {
    getUser.mockResolvedValue({
      email: 't@lakeview.org',
      emailVerified: false,
    });
    const { db } = stubDb({}, domains);
    expect(await teacherIssuerOrgs(db)('t1', ['lakeview:sec-1'])).toBeNull();
  });
});

describe('unverifiedClassIds with district-qualified ids', () => {
  const listed = { 'verified_classes/u': { ids: ['sec-1'], classlinkAt: 1 } };

  it('accepts a qualified id whose raw id is on the list', async () => {
    getUser.mockResolvedValue({ email: 't@lakeview.org', emailVerified: true });
    const { db } = stubDb(listed, domains);
    expect(
      await unverifiedClassIds(db, 'u', ['sec-1', 'lakeview:sec-1'])
    ).toEqual([]);
  });

  it('keeps Orono raw ids byte-identical with no account lookup', async () => {
    const { db, lookups } = stubDb(listed, domains);
    expect(await unverifiedClassIds(db, 'u', ['sec-1', 'sec-2'])).toEqual([
      'sec-2',
    ]);
    expect(getUser).not.toHaveBeenCalled();
    expect(lookups).toEqual([]);
  });

  it('refuses another district prefix', async () => {
    getUser.mockResolvedValue({ email: 't@lakeview.org', emailVerified: true });
    const { db } = stubDb(listed, domains);
    expect(await unverifiedClassIds(db, 'u', ['other:sec-1'])).toEqual([
      'other:sec-1',
    ]);
  });

  it('fails closed when the teacher district cannot be resolved', async () => {
    const { db } = stubDb(listed, domains);
    getUser.mockResolvedValue({
      email: 't@lakeview.org',
      emailVerified: false,
    });
    expect(await unverifiedClassIds(db, 'u', ['lakeview:sec-1'])).toEqual([
      'lakeview:sec-1',
    ]);
    const failing = {
      doc: (path: string) => ({
        get: () =>
          Promise.resolve({
            exists: path in listed,
            data: () => (listed as Record<string, Doc>)[path],
          }),
      }),
      collectionGroup: () => {
        const q = {
          where: () => q,
          get: () => Promise.reject(new Error('firestore down')),
        };
        return q;
      },
    } as never;
    getUser.mockResolvedValue({ email: 't@lakeview.org', emailVerified: true });
    expect(await unverifiedClassIds(failing, 'u', ['lakeview:sec-1'])).toEqual([
      'lakeview:sec-1',
    ]);
    getUser.mockRejectedValue(new Error('down'));
    expect(await unverifiedClassIds(db, 'u', ['lakeview:sec-1'])).toEqual([
      'lakeview:sec-1',
    ]);
  });
});

describe('loadTestClassMembership with district-qualified ids', () => {
  const docsFor = (orgId: string, email: string) => ({
    [`organizations/${orgId}/members/${email}`]: { roleId: 'domain_admin' },
    [`organizations/${orgId}/testClasses/t1`]: {
      memberEmails: ['Kid@school.org'],
    },
  });

  it('reads the same test class for a qualified id as for its raw id', async () => {
    const { db } = stubDb(docsFor('lakeview', 't@lakeview.org'), domains);
    const raw = await loadTestClassMembership(db, 't@lakeview.org', ['t1']);
    const qualified = await loadTestClassMembership(db, 't@lakeview.org', [
      'lakeview:t1',
    ]);
    expect(raw.membership).toEqual(new Map([['kid@school.org', 't1']]));
    expect(qualified.membership).toEqual(
      new Map([['kid@school.org', 'lakeview:t1']])
    );
  });

  it('keeps a raw Orono id byte-identical', async () => {
    const { db } = stubDb(docsFor('orono', 't@orono.k12.mn.us'), domains);
    const res = await loadTestClassMembership(db, 't@orono.k12.mn.us', ['t1']);
    expect(res.membership).toEqual(new Map([['kid@school.org', 't1']]));
    expect(res.authorized).toBe(true);
  });
});
