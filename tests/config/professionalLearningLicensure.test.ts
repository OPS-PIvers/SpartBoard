import { describe, expect, it } from 'vitest';
import {
  licensureStatus,
  parseLicensure,
  type LicensureProfile,
} from '@/config/professionalLearningLicensure';
import { parseRecord } from '@/config/professionalLearningRecords';
import { readLicensure, topicCounts } from '@/functions/src/plLicensureLogic';

const at = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();

const record = (
  id: string,
  completedAt: number,
  hours: number,
  topics: string[]
) => {
  const r = parseRecord(id, { moduleId: id, completedAt, hours, topics });
  if (!r) throw new Error('bad record');
  return r;
};

const PROFILE: LicensureProfile = {
  tier: 3,
  renewalDate: '2028-06-30',
  approvedHours: 40,
  hoursUpdatedAt: at(2026, 9, 1),
  topicsDone: ['pbis', 'reading'],
};

describe('licensure profile', () => {
  it('reads a stored profile and drops what it does not know', () => {
    expect(
      parseLicensure({
        tier: 4,
        renewalDate: '2030-06-30',
        approvedHours: 9999,
        topicsDone: ['reading', 'reading', 'nope'],
        email: 'x@y.org',
      })
    ).toEqual({
      tier: 4,
      renewalDate: '2030-06-30',
      approvedHours: 500,
      hoursUpdatedAt: 0,
      topicsDone: ['reading'],
    });
    expect(parseLicensure({ tier: 5, renewalDate: '2030-06-30' })).toBeNull();
    expect(parseLicensure(null)).toBeNull();
  });

  it('adds records after the hours update as pending, inside the renewal window', () => {
    const status = licensureStatus(PROFILE, [
      record('a', at(2026, 10, 1), 3, ['suicide']),
      record('b', at(2026, 8, 1), 5, ['english-learners']),
      record('c', at(2024, 1, 1), 7, ['cultural']),
      record('d', at(2028, 7, 1), 2, ['curricula']),
    ]);
    expect(status).toEqual({
      required: 75,
      approved: 40,
      pending: 3,
      stillNeeded: 32,
      pendingTopics: ['suicide', 'english-learners'],
      topicsNeeded: [
        'curricula',
        'mental-health',
        'cultural',
        'american-indian',
      ],
    });
  });

  it('needs nothing more once approved hours reach the tier', () => {
    const status = licensureStatus(
      { ...PROFILE, tier: 4, approvedHours: 130 },
      []
    );
    expect(status.required).toBe(125);
    expect(status.stillNeeded).toBe(0);
  });

  it('counts topics the same way on the district report', () => {
    const records = [record('a', at(2026, 10, 1), 3, ['suicide'])];
    const server = readLicensure({ ...PROFILE, email: 'p@x.org' });
    if (!server) throw new Error('bad profile');
    const counts = topicCounts({
      profiles: [server],
      records: new Map([['p@x.org', records]]),
      staff: new Set(['p@x.org']),
      minGroup: 1,
    });
    expect(counts.needed.filter((n) => n.count > 0).map((n) => n.id)).toEqual(
      licensureStatus(PROFILE, records).topicsNeeded
    );
  });
});
