import { describe, expect, it } from 'vitest';
import { readLicensure, renewalWindow, topicCounts } from './plLicensureLogic';

const profile = (email: string, topicsDone: string[] = []) =>
  readLicensure({
    email,
    tier: 3,
    renewalDate: '2028-06-30',
    topicsDone,
  });

describe('licensure profiles', () => {
  it('reads a stored profile and drops unknown topics', () => {
    expect(
      readLicensure({
        email: 'Pat@X.org',
        tier: 4,
        renewalDate: '2030-06-30',
        topicsDone: ['reading', 'made-up', 7],
      })
    ).toEqual({
      email: 'pat@x.org',
      tier: 4,
      renewalDate: '2030-06-30',
      topicsDone: ['reading'],
    });
    expect(
      readLicensure({ email: 'a@x.org', tier: 2, renewalDate: '2030-06-30' })
    ).toBeNull();
    expect(
      readLicensure({ email: 'a@x.org', tier: 3, renewalDate: 'soon' })
    ).toBeNull();
    expect(readLicensure({ tier: 3, renewalDate: '2030-06-30' })).toBeNull();
  });

  it('covers three years before a Tier 3 renewal and five before Tier 4', () => {
    const t3 = renewalWindow({ tier: 3, renewalDate: '2028-06-30' });
    expect(new Date(t3.start).getUTCFullYear()).toBe(2025);
    const t4 = renewalWindow({ tier: 4, renewalDate: '2028-06-30' });
    expect(new Date(t4.start).getUTCFullYear()).toBe(2023);
    expect(t4.end).toBe(t3.end);
  });
});

describe('topic counts', () => {
  const staff = new Set([
    'a@x.org',
    'b@x.org',
    'c@x.org',
    'd@x.org',
    'e@x.org',
  ]);
  const all = ['a', 'b', 'c', 'd', 'e'].map((n) =>
    profile(`${n}@x.org`, n === 'a' ? ['reading'] : [])
  );
  const profiles = all.flatMap((p) => (p ? [p] : []));

  it('counts who still needs each topic, using records in the window', () => {
    const counts = topicCounts({
      profiles,
      records: new Map([
        [
          'b@x.org',
          [
            {
              completedAt: Date.UTC(2027, 1, 1),
              topics: ['reading', 'suicide'],
            },
          ],
        ],
        [
          'c@x.org',
          [{ completedAt: Date.UTC(2020, 1, 1), topics: ['reading'] }],
        ],
      ]),
      staff,
      minGroup: 5,
    });
    expect(counts.hidden).toBe(false);
    expect(counts.profiles).toBe(5);
    const by = Object.fromEntries(counts.needed.map((n) => [n.id, n.count]));
    expect(by.reading).toBe(3);
    expect(by.suicide).toBe(4);
    expect(by.pbis).toBe(5);
    expect(counts.needed).toHaveLength(8);
  });

  it('hides counts under the group minimum and skips people who left', () => {
    const counts = topicCounts({
      profiles,
      records: new Map(),
      staff: new Set(['a@x.org', 'b@x.org', 'c@x.org', 'd@x.org']),
      minGroup: 5,
    });
    expect(counts).toEqual({
      profiles: 4,
      minGroup: 5,
      hidden: true,
      needed: [],
    });
  });
});
