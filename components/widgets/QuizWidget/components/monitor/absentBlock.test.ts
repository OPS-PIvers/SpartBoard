import { describe, expect, it } from 'vitest';
import { endOfLocalDay, nextAbsentUntil } from './absentBlock';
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

describe('nextAbsentUntil', () => {
  it('adds a newly absent student', () => {
    expect(nextAbsentUntil(undefined, [row('a', true)], UNTIL, NOW)).toEqual({
      a: UNTIL,
    });
  });

  it('removes a student no longer absent', () => {
    expect(
      nextAbsentUntil({ a: UNTIL }, [row('a', false)], UNTIL, NOW)
    ).toEqual({});
  });

  it('returns null when nothing changes', () => {
    expect(
      nextAbsentUntil(
        { a: UNTIL },
        [row('a', true), row('b', false)],
        UNTIL,
        NOW
      )
    ).toBeNull();
  });

  it('keeps students who joined since, and drops expired marks on a write', () => {
    expect(
      nextAbsentUntil(
        { joined: UNTIL, old: NOW - 1 },
        [row('a', true)],
        UNTIL,
        NOW
      )
    ).toEqual({ joined: UNTIL, a: UNTIL });
  });

  it('re-marks a student whose old mark ran out', () => {
    expect(
      nextAbsentUntil({ a: NOW - 1 }, [row('a', true)], UNTIL, NOW)
    ).toEqual({ a: UNTIL });
  });

  it('skips rows without a signed-in student', () => {
    expect(
      nextAbsentUntil(undefined, [row(null, true)], UNTIL, NOW)
    ).toBeNull();
  });
});

describe('endOfLocalDay', () => {
  it('is the next local midnight', () => {
    const now = new Date(2026, 11, 8, 13, 30).getTime();
    expect(endOfLocalDay(now)).toBe(new Date(2026, 11, 9).getTime());
  });
});
