import { describe, expect, it } from 'vitest';
import type { ClassRoster, StudentOverride } from '@/types';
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
const fromFile =
  (overrides?: Record<string, StudentOverride>) =>
  (rosterId: string): Record<string, StudentOverride> | undefined =>
    rosterId === 'r1' ? overrides : undefined;
const fileOf = (r: ClassRoster) => fromFile(r.defaultOverridesByStudentId);

describe('subShareRosterSupports', () => {
  it('keeps only read-aloud and a language, keyed by sourcedId', () => {
    const r = roster();
    const out = subShareRosterSupports([r], shared, fileOf(r), 5);
    expect(out).toEqual({
      kind: 'rosterSupports',
      bundledAt: 5,
      byRosterId: {
        r1: {
          'sid-a': { readAloud: true, language: 'es' },
          'sid-b': { readAloud: false },
        },
      },
    });
    expect(JSON.stringify(out)).not.toContain('Period 1');
  });

  it('bundles the class list file, not support staff values merged into the visible roster', () => {
    const visible = roster({
      defaultOverridesByStudentId: { a: { readAloud: true, language: 'so' } },
    });
    expect(
      subShareRosterSupports([visible], shared, fromFile({}), 5)
    ).toBeNull();
  });

  it('keys a test-class student by lowercased email', () => {
    const r = roster({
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
    });
    const out = subShareRosterSupports([r], shared, fileOf(r), 5);
    expect(out?.byRosterId).toEqual({
      r1: { 'test:kid@x.org': { language: 'so' } },
    });
  });

  it('leaves out rosters the share does not cover', () => {
    const other = roster({ id: 'r2' });
    const out = subShareRosterSupports(
      [roster({ defaultOverridesByStudentId: {} }), other],
      shared,
      (id) => (id === 'r2' ? other.defaultOverridesByStudentId : {}),
      5
    );
    expect(out).toBeNull();
  });

  it('keeps the saved doc when a shared class list did not load', () => {
    expect(
      subShareRosterSupports(
        [roster({ loadError: 'Drive unavailable' })],
        shared,
        fromFile({ a: { readAloud: true } }),
        5
      )
    ).toBeUndefined();
    expect(subShareRosterSupports([], shared, fromFile({}), 5)).toBeUndefined();
  });

  it('returns nothing when no student has a carried support', () => {
    expect(
      subShareRosterSupports(
        [roster()],
        shared,
        fromFile({ a: { timeMultiplier: 2 } }),
        5
      )
    ).toBeNull();
  });
});
