import { describe, expect, it } from 'vitest';
import type { ClassRoster } from '@/types';
import { subShareRosterSupports } from './subShareRosterSupports';

const roster = (over: Partial<ClassRoster> = {}): ClassRoster => ({
  id: 'r1',
  name: 'Period 1',
  driveFileId: 'file-1',
  studentCount: 3,
  createdAt: 0,
  students: [
    {
      id: 'a',
      firstName: 'A',
      lastName: 'A',
      pin: '01',
      classLinkSourcedId: 'sid-a',
    },
    {
      id: 'b',
      firstName: 'B',
      lastName: 'B',
      pin: '02',
      classLinkSourcedId: 'sid-b',
    },
    { id: 'c', firstName: 'C', lastName: 'C', pin: '03' },
  ],
  defaultOverridesByStudentId: {
    a: { readAloud: true, language: 'es', timeMultiplier: 2 },
    b: { timeMultiplier: 1.5, readAloud: false },
    c: { readAloud: true },
  },
  ...over,
});

const shared = [{ id: 'r1', name: 'Period 1', driveFileId: 'file-1' }];

describe('subShareRosterSupports', () => {
  it('keeps only read-aloud and a language, keyed by sourcedId', () => {
    const out = subShareRosterSupports([roster()], shared, 5);
    expect(out).toEqual({
      kind: 'rosterSupports',
      bundledAt: 5,
      byRosterId: { r1: { 'sid-a': { readAloud: true, language: 'es' } } },
    });
    expect(JSON.stringify(out)).not.toContain('Period 1');
  });

  it('keys a test-class student by lowercased email', () => {
    const out = subShareRosterSupports(
      [
        roster({
          testClassId: 'test-class',
          students: [
            {
              id: 'a',
              firstName: 'A',
              lastName: 'A',
              pin: '01',
              email: 'Kid@X.org',
            },
          ],
          defaultOverridesByStudentId: { a: { language: 'so' } },
        }),
      ],
      shared,
      5
    );
    expect(out?.byRosterId).toEqual({
      r1: { 'test:kid@x.org': { language: 'so' } },
    });
  });

  it('leaves out rosters the share does not cover', () => {
    expect(
      subShareRosterSupports([roster({ id: 'r2' })], shared, 5)
    ).toBeNull();
  });

  it('returns nothing when no student has a carried support', () => {
    expect(
      subShareRosterSupports(
        [roster({ defaultOverridesByStudentId: { a: { timeMultiplier: 2 } } })],
        shared,
        5
      )
    ).toBeNull();
  });
});
