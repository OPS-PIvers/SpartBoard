import { describe, expect, it } from 'vitest';
import {
  buildDistrictReport,
  buildingAdminScope,
  licensureTopicCounts,
} from './plDistrict';
import { schoolYearRange } from './plDistrictLogic';
import { PL_TOPICS } from './plAuthoring';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

const dbWith = (member: Record<string, unknown> | undefined) => ({
  doc: () => ({
    get: () =>
      Promise.resolve({
        exists: member !== undefined,
        get: (k: string) => member?.[k],
      }),
  }),
});

describe('building admin scope', () => {
  it("is a live building admin's buildings, legacy ids included", async () => {
    const scope = await buildingAdminScope(
      dbWith({
        roleId: 'building_admin',
        status: 'active',
        buildingIds: ['orono-high-school', 'schumann'],
      }) as never,
      'ba@x.org'
    );
    expect([...(scope ?? [])].sort()).toEqual([
      'high',
      'orono-high-school',
      'schumann',
      'schumann-elementary',
    ]);
  });

  it('is null for anyone else', async () => {
    for (const member of [
      undefined,
      { roleId: 'teacher', buildingIds: ['high'] },
      { roleId: 'building_admin', status: 'inactive', buildingIds: ['high'] },
      { roleId: 'building_admin', buildingIds: [] },
    ]) {
      expect(await buildingAdminScope(dbWith(member) as never, 'x@x.org')).toBe(
        null
      );
    }
  });
});

describe('licensure topic counts', () => {
  const profile = (email: string) => ({
    plLicensure: true,
    email,
    tier: 3,
    renewalDate: '2027-06-30',
    topicsDone: [],
  });
  const STAFF = ['a', 'b', 'c', 'd', 'e', 'victim'].map((n) => `${n}@x.org`);

  function seeded(extra: Record<string, StubData> = {}) {
    const seed: Record<string, StubData> = {};
    for (const email of STAFF.slice(0, 4)) {
      seed[`users/${email[0]}/userProfile/licensure`] = profile(email);
    }
    return makeStubFirestore({ ...seed, ...extra });
  }
  const verified = (uids: readonly string[]) =>
    Promise.resolve(
      new Map(
        uids
          .filter((u) => u !== 'anon')
          .map((u) => [u, u === 'victim' ? 'victim@x.org' : `${u}@x.org`])
      )
    );

  it('counts a profile only for the account that owns it', async () => {
    const stub = seeded({
      'users/anon/userProfile/licensure': profile('victim@x.org'),
      'users/a2/userProfile/licensure': profile('victim@x.org'),
      'users/c/notes/licensure': profile('e@x.org'),
      'other/a/userProfile/licensure': profile('e@x.org'),
      'pl_records/v1': {
        email: 'victim@x.org',
        completedAt: Date.UTC(2026, 0, 1),
        topics: ['pbis'],
      },
    });
    const counts = await licensureTopicCounts(
      stub.db as never,
      new Set(STAFF),
      verified
    );
    expect(counts.profiles).toBe(4);
    expect(counts.hidden).toBe(true);
    expect(stub.reads).not.toContain('pl_records/v1');
  });

  it('keeps the owner profile when another account names the same email', async () => {
    const stub = seeded({
      'users/e/userProfile/licensure': profile('e@x.org'),
      'users/0/userProfile/licensure': {
        ...profile('e@x.org'),
        topicsDone: [...PL_TOPICS],
      },
    });
    const counts = await licensureTopicCounts(
      stub.db as never,
      new Set(STAFF),
      verified
    );
    expect(counts.profiles).toBe(5);
    expect(counts.needed.every((n) => n.count === 5)).toBe(true);
  });

  it('files a profile under its owner, whatever email it names', async () => {
    const stub = seeded({
      'users/e/userProfile/licensure': profile('victim@x.org'),
      'pl_records/e1': {
        email: 'e@x.org',
        completedAt: Date.UTC(2026, 0, 1),
        topics: ['pbis'],
      },
      'pl_records/v1': {
        email: 'victim@x.org',
        completedAt: Date.UTC(2026, 0, 1),
        topics: ['pbis'],
      },
    });
    const counts = await licensureTopicCounts(
      stub.db as never,
      new Set(STAFF),
      verified
    );
    expect(counts.profiles).toBe(5);
    expect(stub.reads).toContain('pl_records/e1');
    expect(stub.reads).not.toContain('pl_records/v1');
  });
});

describe('district report', () => {
  it('still loads when the licensure query fails', async () => {
    const stub = makeStubFirestore({
      'organizations/orono/members/pat@x.org': {
        roleId: 'teacher',
        buildingIds: ['high'],
      },
      'pl_records/r1': {
        email: 'pat@x.org',
        hours: 2,
        completedAt: schoolYearRange(2026).start + 1,
      },
    });
    stub.hooks.beforeQuery = (label) => {
      if (label === 'group:userProfile') {
        throw new Error('9 FAILED_PRECONDITION: The query requires an index.');
      }
    };
    const report = await buildDistrictReport(stub.db as never, 2026);
    expect(report.topics).toBeNull();
    expect(report.hours).toEqual({ total: 2, completions: 1, people: 1 });
  });
});
