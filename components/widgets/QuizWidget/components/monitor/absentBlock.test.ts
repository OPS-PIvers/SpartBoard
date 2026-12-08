import { describe, expect, it } from 'vitest';
import { absentUntilChanges, endOfLocalDay } from './absentBlock';
import type { NotJoinedStudent } from './rosterNotJoined';

const row = (uid: string | null, absent: boolean): NotJoinedStudent => ({
  key: uid ?? 'r:s',
  name: 'Student',
  studentUid: uid,
  period: 'P1',
  periodKey: 'c1',
  absent,
  rosterId: 'r',
  studentId: 's',
  onPaper: false,
});

const NOW = 1_000;
const UNTIL = 9_000;

describe('absentUntilChanges', () => {
  it('marks a newly absent student', () => {
    expect(absentUntilChanges(undefined, [row('a', true)], UNTIL, NOW)).toEqual(
      { set: { a: UNTIL }, clear: [] }
    );
  });

  it('clears a student no longer absent', () => {
    expect(
      absentUntilChanges({ a: UNTIL }, [row('a', false)], UNTIL, NOW)
    ).toEqual({ set: {}, clear: ['a'] });
  });

  it('returns null when nothing changes', () => {
    expect(
      absentUntilChanges(
        { a: UNTIL, joined: UNTIL },
        [row('a', true), row('b', false)],
        UNTIL,
        NOW
      )
    ).toBeNull();
  });

  it('re-marks a student whose old mark ran out, and leaves an expired one alone', () => {
    expect(
      absentUntilChanges({ a: NOW - 1 }, [row('a', true)], UNTIL, NOW)
    ).toEqual({ set: { a: UNTIL }, clear: [] });
    expect(
      absentUntilChanges({ a: NOW - 1 }, [row('a', false)], UNTIL, NOW)
    ).toBeNull();
  });

  it('skips rows without a signed-in student', () => {
    expect(
      absentUntilChanges(undefined, [row(null, true)], UNTIL, NOW)
    ).toBeNull();
  });
});

describe('endOfLocalDay', () => {
  it('is the next local midnight', () => {
    const now = new Date(2026, 11, 8, 13, 30).getTime();
    expect(endOfLocalDay(now)).toBe(new Date(2026, 11, 9).getTime());
  });
});
