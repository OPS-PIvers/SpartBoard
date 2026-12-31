import { describe, expect, it } from 'vitest';
import type { PeriodAccess, PeriodAccessSessionFields } from '@/types';
import {
  effectivePeriodState,
  isMarkedAbsent,
  nextScheduledOpen,
  pickPeriodKey,
  studentCanEnter,
  studentClassesClosed,
  laterClosesOf,
  studentPeriodKeys,
  studentSetTime,
  summarizePeriods,
  timeSetInMonitor,
} from './periodAccess';

const NOW = 1_000_000;

const period = (over: Partial<PeriodAccess> = {}): PeriodAccess => ({
  state: 'open',
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label: 'P1',
  ...over,
});

describe('effectivePeriodState', () => {
  it('reports stored paused and closed as they are', () => {
    expect(effectivePeriodState(period({ state: 'paused' }), NOW)).toBe(
      'paused'
    );
    expect(effectivePeriodState(period({ state: 'closed' }), NOW)).toBe(
      'closed'
    );
  });

  it('resolves an open window against the clock', () => {
    expect(effectivePeriodState(period(), NOW)).toBe('open');
    expect(effectivePeriodState(period({ openAt: NOW + 1 }), NOW)).toBe(
      'scheduled'
    );
    expect(effectivePeriodState(period({ openAt: NOW }), NOW)).toBe('open');
    expect(effectivePeriodState(period({ closeAt: NOW }), NOW)).toBe('ended');
    expect(effectivePeriodState(period({ closeAt: NOW + 1 }), NOW)).toBe(
      'open'
    );
  });
});

describe('studentCanEnter', () => {
  const session: PeriodAccessSessionFields = {
    accessMode: 'assessment',
    periodAccess: {
      A: period({ label: 'P1' }),
      B: period({ state: 'closed', label: 'P3' }),
    },
  };

  it('lets every student through a legacy session', () => {
    expect(studentCanEnter({}, [], 'u', NOW)).toBe(true);
    expect(studentCanEnter(null, [], 'u', NOW)).toBe(true);
  });

  it('follows the student period', () => {
    expect(studentCanEnter(session, ['A'], 'u', NOW)).toBe(true);
    expect(studentCanEnter(session, ['B'], 'u', NOW)).toBe(false);
    expect(studentCanEnter(session, [], 'u', NOW)).toBe(false);
  });

  it('lets a student in when any of their periods is open', () => {
    expect(studentCanEnter(session, ['B', 'A'], 'u', NOW)).toBe(true);
  });

  it('honours an unexpired Let in now pass only', () => {
    expect(
      studentCanEnter(
        { ...session, studentAccess: { u: NOW + 1 } },
        ['B'],
        'u',
        NOW
      )
    ).toBe(true);
    expect(
      studentCanEnter(
        { ...session, studentAccess: { u: NOW } },
        ['B'],
        'u',
        NOW
      )
    ).toBe(false);
  });

  it('keeps a student with a later Opens out of their open class', () => {
    const later = {
      ...session,
      studentOwnTimes: { u: { openAt: NOW + 5 } },
    };
    expect(studentCanEnter(later, ['A'], 'u', NOW)).toBe(false);
    expect(studentCanEnter(later, ['A'], 'other', NOW)).toBe(true);
    expect(studentCanEnter(later, ['A'], 'u', NOW + 5)).toBe(true);
    expect(nextScheduledOpen(later, ['A'], NOW, 'u')).toBe(NOW + 5);
    const shut = {
      ...later,
      periodAccess: {
        A: period({ state: 'closed', closedAt: 1 }),
      },
    };
    expect(studentClassesClosed(shut, ['A'], 'u', NOW)).toBe(false);
    expect(studentClassesClosed(shut, ['A'], 'u', NOW + 5)).toBe(true);
    expect(studentClassesClosed(shut, ['A'], 'other', NOW)).toBe(true);
    expect(
      studentCanEnter(
        { ...later, studentAccess: { u: NOW + 1 } },
        ['A'],
        'u',
        NOW
      )
    ).toBe(true);
  });

  it('waits for the start of a time set for the student', () => {
    const timed = {
      ...session,
      studentAccess: { u: NOW + 60_000 },
      studentAccessFrom: { u: NOW + 1 },
    };
    expect(studentCanEnter(timed, ['B'], 'u', NOW)).toBe(false);
    expect(studentCanEnter(timed, ['B'], 'u', NOW + 1)).toBe(true);
    expect(studentCanEnter(timed, ['B'], 'u', NOW + 60_000)).toBe(false);
    expect(studentSetTime(timed, 'u')).toEqual({
      from: NOW + 1,
      until: NOW + 60_000,
    });
    expect(studentSetTime(timed, 'other')).toBeNull();
    expect(nextScheduledOpen(timed, ['B'], NOW, 'u')).toBe(NOW + 1);
    expect(nextScheduledOpen(timed, ['B'], NOW)).toBeNull();
    expect(nextScheduledOpen(timed, ['B'], NOW + 1, 'u')).toBeNull();
  });
});

describe('a later Closes alone, running from the class close', () => {
  const session: PeriodAccessSessionFields = {
    periodAccess: { A: period({ closeAt: NOW + 5 }) },
    studentOwnTimes: { u: { withClass: true } },
    studentAccess: { u: NOW + 9, v: NOW + 9 },
    studentAccessFrom: { u: NOW + 5, v: NOW + 5 },
  };

  it('lets only that student stay past the class close', () => {
    const enter = (uid: string, now: number) =>
      studentCanEnter(session, ['A'], uid, now);
    for (const now of [NOW, NOW + 5, NOW + 8])
      expect(enter('u', now)).toBe(true);
    expect(enter('u', NOW + 9)).toBe(false);
    expect(enter('w', NOW + 5)).toBe(false);
  });

  it('is not shown as a time set in the monitor', () => {
    expect(timeSetInMonitor(session, 'u', null, NOW + 9)).toBeNull();
    expect(timeSetInMonitor(session, 'v', null, NOW + 9)).toEqual({
      from: NOW + 5,
      until: NOW + 9,
    });
    const moved = { ...session, studentAccessFrom: { u: NOW + 6 } };
    expect(timeSetInMonitor(moved, 'u', null, NOW + 9)).toBeNull();
    const before = { ...session, studentAccessFrom: { u: NOW + 4 } };
    expect(timeSetInMonitor(before, 'u', null, NOW + 9)?.from).toBe(NOW + 4);
    const closedAgain = {
      ...session,
      periodAccess: {
        A: period({ state: 'closed', closeAt: NOW + 5, closedAt: NOW + 7 }),
      },
    };
    expect(timeSetInMonitor(closedAgain, 'u', 'A', NOW + 9)).toBeNull();
  });

  it('still shows a monitor time after the class when a later Closes is saved', () => {
    const time = { from: NOW + 50, until: NOW + 60 };
    const withTime = {
      ...session,
      studentAccess: { u: time.until },
      studentAccessFrom: { u: time.from },
    };
    expect(timeSetInMonitor(withTime, 'u', 'A', NOW + 10)).toEqual(time);
    expect(timeSetInMonitor(withTime, 'u', 'A', time.until)).toBeNull();
  });

  it('gives a start for every class that has opened', () => {
    const from = (row: Partial<PeriodAccess>, accessMode?: 'assessment') =>
      laterClosesOf(
        {
          accessMode,
          periodAccess: { A: period(row) },
          studentOwnTimes: { u: { withClass: true } },
        },
        'u',
        'A',
        NOW + 9,
        NOW
      )?.from;
    expect(from({})).toBe(NOW);
    expect(from({ openAt: NOW + 2 })).toBe(NOW + 2);
    expect(from({ state: 'paused' })).toBe(NOW);
    expect(from({}, 'assessment')).toBeNull();
    expect(from({ state: 'closed', closedAt: null })).toBeNull();
    expect(from({ state: 'closed', openAt: NOW - 2 })).toBeNull();
  });

  it('gives the later Closes from the pass, else from the saved times', () => {
    const opened = {
      ...session,
      periodAccess: { A: period({ openedAt: NOW - 3 }) },
    };
    expect(laterClosesOf(opened, 'u', 'A', NOW + 90, NOW)).toEqual({
      from: NOW - 3,
      until: NOW + 9,
    });
    const waiting = {
      ...opened,
      periodAccess: { A: period({ openAt: NOW - 4, openedAt: NOW - 3 }) },
      studentAccess: {},
      studentAccessFrom: {},
    };
    expect(laterClosesOf(waiting, 'u', 'A', NOW + 90, NOW)).toEqual({
      from: NOW - 4,
      until: NOW + 90,
    });
    expect(laterClosesOf(session, 'u', 'gone', null, NOW)?.from).toBe(NOW);
    expect(laterClosesOf(waiting, 'u', 'A', undefined, NOW)).toBeNull();
    expect(laterClosesOf(session, 'v', 'A', NOW + 90, NOW)).toBeNull();
  });

  it('gives no later Closes that does not outlast the class, or is over', () => {
    const until = (run: object, closeAt: number, row = {}) =>
      laterClosesOf(
        {
          periodAccess: { A: period(row) },
          studentOwnTimes: { u: { withClass: true } },
          ...run,
        },
        'u',
        'A',
        closeAt,
        NOW
      )?.until;
    expect(until({}, NOW + 4, { closeAt: NOW + 5 })).toBeUndefined();
    expect(until({}, NOW + 5, { closeAt: NOW + 5 })).toBeUndefined();
    expect(until({}, NOW + 6, { closeAt: NOW + 5 })).toBe(NOW + 6);
    expect(until({ closeAt: NOW + 5 }, NOW + 4)).toBeUndefined();
    expect(until({ dueLocks: true, dueAt: NOW + 5 }, NOW + 4)).toBeUndefined();
    expect(until({}, NOW - 1, { closeAt: NOW - 5 })).toBeUndefined();
    expect(until({}, NOW - 1)).toBeUndefined();
    expect(until({}, NOW + 1)).toBe(NOW + 1);
  });

  it('compares with the class of the student when it is known', () => {
    const two = {
      ...session,
      periodAccess: {
        A: period({ closeAt: NOW + 4 }),
        B: period({ closeAt: NOW + 5 }),
      },
    };
    expect(timeSetInMonitor(two, 'u', 'A', NOW + 9)).toBeNull();
    expect(timeSetInMonitor(two, 'u', 'B', NOW + 9)).toBeNull();
    const late = { A: two.periodAccess.B, B: period({ closeAt: NOW + 6 }) };
    expect(
      timeSetInMonitor({ ...two, periodAccess: late }, 'u', 'B', NOW + 9)?.from
    ).toBe(NOW + 5);
    expect(timeSetInMonitor(two, 'u', 'gone', NOW + 9)).toBeNull();
    expect(timeSetInMonitor(two, 'u', null, NOW + 9)).toBeNull();
  });
});

describe('studentPeriodKeys / pickPeriodKey', () => {
  const session: PeriodAccessSessionFields = {
    periodAccess: {
      A: period({ state: 'closed', label: 'P1' }),
      B: period({ label: 'P3' }),
      'roster:r1': period({ label: 'P5', verified: false }),
    },
  };

  it('matches claims first, then the picked period name', () => {
    expect(studentPeriodKeys(session, ['A', 'B', 'X'], 'P5')).toEqual([
      'A',
      'B',
    ]);
    expect(studentPeriodKeys(session, [], 'P5')).toEqual(['roster:r1']);
    expect(studentPeriodKeys(session, [], null)).toEqual([]);
  });

  it('prefers an open period', () => {
    expect(pickPeriodKey(session, ['A', 'B'], NOW)).toBe('B');
    expect(pickPeriodKey(session, ['A'], NOW)).toBe('A');
    expect(pickPeriodKey(session, [], NOW)).toBeNull();
  });
});

describe('nextScheduledOpen / summarizePeriods', () => {
  const session: PeriodAccessSessionFields = {
    periodAccess: {
      A: period({ openAt: NOW + 500 }),
      B: period({ openAt: NOW + 100 }),
      C: period(),
      D: period({ state: 'paused', openAt: NOW + 50 }),
    },
  };

  it('finds the earliest upcoming open among the student periods', () => {
    expect(nextScheduledOpen(session, ['A', 'B', 'C', 'D'], NOW)).toBe(
      NOW + 100
    );
    expect(nextScheduledOpen(session, ['C'], NOW)).toBeNull();
  });

  it('counts live periods', () => {
    expect(summarizePeriods(session, NOW)).toEqual({ live: 1, total: 4 });
    expect(summarizePeriods({}, NOW)).toBeNull();
  });
});

describe('isMarkedAbsent', () => {
  const now = 5_000;
  it('holds a student until the mark ends', () => {
    expect(isMarkedAbsent({ absentUntil: { u: 6_000 } }, 'u', now)).toBe(true);
    expect(isMarkedAbsent({ absentUntil: { u: 5_000 } }, 'u', now)).toBe(false);
    expect(isMarkedAbsent({ absentUntil: { u: 6_000 } }, 'v', now)).toBe(false);
    expect(isMarkedAbsent({ absentUntil: { u: 6_000 } }, null, now)).toBe(
      false
    );
  });
  it('gives way to a running Let in, not a scheduled one', () => {
    const s = { absentUntil: { u: 9_000 }, studentAccess: { u: 8_000 } };
    expect(isMarkedAbsent(s, 'u', now)).toBe(false);
    expect(
      isMarkedAbsent({ ...s, studentAccessFrom: { u: 7_000 } }, 'u', now)
    ).toBe(true);
  });
});
