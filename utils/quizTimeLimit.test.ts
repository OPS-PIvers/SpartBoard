import { describe, expect, it } from 'vitest';
import {
  classPauses,
  appendPauseSpan,
  attemptClockRanOut,
  clampQuizTimeLimitMinutes,
  formatTimeLeft,
  pausedMsSince,
  resolveAttemptDeadline,
  timestampMillis,
} from './quizTimeLimit';

describe('clampQuizTimeLimitMinutes', () => {
  it('keeps whole minutes in range', () => {
    expect(clampQuizTimeLimitMinutes(30)).toBe(30);
    expect(clampQuizTimeLimitMinutes('45')).toBe(45);
    expect(clampQuizTimeLimitMinutes(999)).toBe(240);
    expect(clampQuizTimeLimitMinutes(0.4)).toBe(1);
  });

  it('treats missing, zero and junk as no limit', () => {
    expect(clampQuizTimeLimitMinutes(null)).toBeNull();
    expect(clampQuizTimeLimitMinutes(undefined)).toBeNull();
    expect(clampQuizTimeLimitMinutes(0)).toBeNull();
    expect(clampQuizTimeLimitMinutes('abc')).toBeNull();
  });
});

describe('resolveAttemptDeadline', () => {
  const start = 1_000_000;

  it('adds the limit to the attempt start', () => {
    expect(resolveAttemptDeadline(start, 30, undefined)).toBe(
      start + 30 * 60_000
    );
  });

  it('scales by extended time', () => {
    expect(resolveAttemptDeadline(start, 30, 1.5)).toBe(start + 45 * 60_000);
    expect(resolveAttemptDeadline(start, 30, 2)).toBe(start + 60 * 60_000);
  });

  it('has no deadline for unlimited time, no limit, or no start yet', () => {
    expect(resolveAttemptDeadline(start, 30, 'unlimited')).toBeNull();
    expect(resolveAttemptDeadline(start, null, undefined)).toBeNull();
    expect(resolveAttemptDeadline(null, 30, undefined)).toBeNull();
  });
});

describe("Support staff's pause and added time", () => {
  const start = 1_000_000;

  it('adds time to the deadline', () => {
    expect(
      resolveAttemptDeadline(start, 30, undefined, undefined, {
        extraMs: 10 * 60_000,
      })
    ).toBe(start + 40 * 60_000);
  });

  it('has no deadline while the attempt is paused', () => {
    expect(
      resolveAttemptDeadline(start, 30, undefined, undefined, {
        pausedAt: start + 5,
        extraMs: 60_000,
      })
    ).toBeNull();
  });

  it('ignores a cleared pause and leaves untimed work untimed', () => {
    expect(
      resolveAttemptDeadline(start, 30, undefined, undefined, {
        pausedAt: null,
      })
    ).toBe(start + 30 * 60_000);
    expect(
      resolveAttemptDeadline(start, null, undefined, undefined, {
        extraMs: 60_000,
      })
    ).toBeNull();
  });
});

describe('pauses and the deadline', () => {
  const start = 1_000_000;
  const min = 60_000;

  it('pushes the deadline out by a pause that happened during the attempt', () => {
    const spans = [{ from: start + 5 * min, to: start + 15 * min }];
    expect(resolveAttemptDeadline(start, 30, undefined, spans)).toBe(
      start + 40 * min
    );
  });

  it('counts only the part of a pause after the attempt started', () => {
    const spans = [{ from: start - 10 * min, to: start + 2 * min }];
    expect(pausedMsSince(start, spans)).toBe(2 * min);
    expect(pausedMsSince(start, [{ from: start - 9, to: start - 1 }])).toBe(0);
  });

  it('ignores malformed spans', () => {
    expect(pausedMsSince(start, [{ from: 5, to: 1 }])).toBe(0);
    expect(pausedMsSince(start, undefined)).toBe(0);
  });

  it('appends a closed span on resume and keeps the newest 100', () => {
    expect(appendPauseSpan(undefined, 100, 250)).toEqual([
      { from: 100, to: 250 },
    ]);
    expect(appendPauseSpan([{ from: 1, to: 2 }], undefined, 250)).toBeNull();
    const many = Array.from({ length: 100 }, (_, i) => ({
      from: i,
      to: i + 1,
    }));
    const next = appendPauseSpan(many, 500, 800);
    expect(next).toHaveLength(100);
    expect(next?.[99]).toEqual({ from: 500, to: 800 });
    expect(next?.[0]).toEqual({ from: 1, to: 2 });
  });

  it('adds nothing for a pause an earlier Resume already closed (reopened run)', () => {
    expect(appendPauseSpan([{ from: 100, to: 200 }], 100, 5000)).toBeNull();
  });
});

describe('formatTimeLeft', () => {
  it('formats minutes and seconds, rounding up', () => {
    expect(formatTimeLeft(12 * 60_000 + 34_000)).toBe('12:34');
    expect(formatTimeLeft(59_001)).toBe('1:00');
    expect(formatTimeLeft(-5)).toBe('0:00');
  });

  it('adds hours from an hour up', () => {
    expect(formatTimeLeft(90 * 60_000)).toBe('1:30:00');
  });
});

describe('timestampMillis', () => {
  it('reads Timestamps and numbers', () => {
    expect(timestampMillis({ toMillis: () => 42 })).toBe(42);
    expect(timestampMillis(7)).toBe(7);
    expect(timestampMillis(null)).toBeNull();
  });
});

describe('attemptClockRanOut', () => {
  const start = 1_000_000;

  it('is true for a time-up attempt', () => {
    expect(attemptClockRanOut(true, start, 30, start)).toBe(true);
  });

  it('is true once the base limit has passed, even without timeUp', () => {
    expect(attemptClockRanOut(undefined, start, 30, start + 30 * 60_000)).toBe(
      true
    );
  });

  it('is false while time remains or with no limit', () => {
    expect(attemptClockRanOut(undefined, start, 30, start + 60_000)).toBe(
      false
    );
    expect(attemptClockRanOut(undefined, start, null, start + 1e9)).toBe(false);
    expect(attemptClockRanOut(undefined, null, 30, start + 1e9)).toBe(false);
  });

  it('does not count closed pauses as used time', () => {
    const spans = [{ from: start + 10 * 60_000, to: start + 70 * 60_000 }];
    expect(
      attemptClockRanOut(undefined, start, 30, start + 75 * 60_000, spans)
    ).toBe(false);
    expect(
      attemptClockRanOut(undefined, start, 30, start + 90 * 60_000, spans)
    ).toBe(true);
  });
});

describe('a pass saved after a class pause', () => {
  it('keeps the pause on the clock when the pass starts now', () => {
    const at = (h: number, m: number) => (h * 60 + m) * 60_000;
    const deadline = (from: number) => {
      const session = {
        periodAccess: {
          c: {
            state: 'open',
            pauseSpans: [{ from: at(8, 20), to: at(8, 50) }],
          },
        },
        studentAccess: { u: at(11, 0) },
        studentAccessFrom: { u: from },
      };
      const pauses = classPauses(session, 'c', { uid: 'u', now: at(9, 0) });
      return resolveAttemptDeadline(at(8, 5), 30, undefined, pauses.pauseSpans);
    };
    expect(deadline(at(9, 0))).toBe(at(9, 5));
    expect(deadline(at(8, 0))).toBe(at(8, 35));
  });
});

describe('classPauses', () => {
  it('joins the whole quiz pauses with the student class pauses', () => {
    const out = classPauses(
      {
        pauseSpans: [{ from: 10, to: 20 }],
        periodAccess: {
          a: {
            state: 'open',
            pauseSpans: [
              { from: 15, to: 30 },
              { from: 40, to: 50 },
            ],
          },
        },
      },
      'a'
    );
    expect(out.pauseSpans).toEqual([
      { from: 10, to: 30 },
      { from: 40, to: 50 },
    ]);
    expect(out.paused).toBe(false);
    expect(out.pausedAt).toBeUndefined();
  });
  it('holds the clock while the student class is paused', () => {
    const out = classPauses(
      {
        status: 'active',
        periodAccess: { a: { state: 'paused', pausedAt: 60 } },
      },
      'a'
    );
    expect(out.paused).toBe(true);
    expect(out.pausedAt).toBe(60);
    expect(
      resolveAttemptDeadline(0, 1, undefined, [{ from: 10, to: 30 }])
    ).toBe(60_000 + 20);
  });
  it('ignores another class and a missing class', () => {
    const s = { periodAccess: { b: { state: 'paused', pausedAt: 60 } } };
    expect(classPauses(s, 'a').paused).toBe(false);
    expect(classPauses(s, undefined).paused).toBe(false);
  });
  const MIN = 60_000;
  const closedAt = (pausedAt: number) => ({
    a: { state: 'closed', pausedAt },
  });
  it('runs the clock for a student on a Schedule pass while their class row stays closed', () => {
    const session = {
      status: 'active',
      periodAccess: closedAt(MIN),
      studentAccess: { u1: 100 * MIN },
      studentAccessFrom: { u1: 5 * MIN },
    };
    const out = classPauses(session, 'a', { uid: 'u1', now: 20 * MIN });
    expect(out.paused).toBe(false);
    expect(out.pausedAt).toBeUndefined();
    expect(out.pauseSpans).toEqual([{ from: MIN, to: 5 * MIN }]);
    expect(resolveAttemptDeadline(6 * MIN, 10, undefined, out.pauseSpans)).toBe(
      16 * MIN
    );
  });
  it('skips a class pause only up to a recorded Let in', () => {
    const session = {
      status: 'active',
      periodAccess: closedAt(10 * MIN),
      studentAccess: { u1: 100 * MIN },
      studentLetIn: { u1: { at: 40 * MIN, until: 100 * MIN } },
    };
    const out = classPauses(session, 'a', { uid: 'u1', now: 45 * MIN });
    expect(out.paused).toBe(false);
    expect(out.pauseSpans).toEqual([{ from: 10 * MIN, to: 40 * MIN }]);
    expect(resolveAttemptDeadline(0, 30, undefined, out.pauseSpans)).toBe(
      60 * MIN
    );
  });
  it('counts a finished Let in as time worked once an own time follows it', () => {
    const deadline = (
      startedAt: number,
      from: number,
      until: number,
      now: number,
      done = 110 * MIN
    ) =>
      resolveAttemptDeadline(
        startedAt,
        30,
        undefined,
        classPauses(
          {
            status: 'active',
            periodAccess: closedAt(10 * MIN),
            studentAccess: { u1: until },
            studentAccessFrom: { u1: from },
            studentLetIn: { u1: { at: 60 * MIN, until: 110 * MIN, done } },
          },
          'a',
          { uid: 'u1', now }
        ).pauseSpans
      );
    expect(deadline(80 * MIN, 90 * MIN, 180 * MIN, 100 * MIN)).toBe(110 * MIN);
    expect(deadline(90 * MIN, 300 * MIN, 360 * MIN, 305 * MIN)).toBe(310 * MIN);
    expect(deadline(65 * MIN, 300 * MIN, 360 * MIN, 305 * MIN, 75 * MIN)).toBe(
      320 * MIN
    );
  });
  it('counts recorded time worked once, beside the pass and the Let in', () => {
    const session = {
      status: 'active',
      periodAccess: closedAt(10 * MIN),
      studentAccess: { u1: 180 * MIN },
      studentAccessFrom: { u1: 60 * MIN },
      studentLetIn: { u1: { at: 20 * MIN, until: 40 * MIN, done: 30 * MIN } },
      studentWorked: {
        u1: [
          { from: 10 * MIN, to: 25 * MIN },
          { from: 50 * MIN, to: 70 * MIN },
        ],
      },
    };
    const spans = (uid: string) =>
      classPauses(session, 'a', { uid, now: 80 * MIN }).pauseSpans;
    expect(spans('u1')).toEqual([{ from: 30 * MIN, to: 50 * MIN }]);
    expect(resolveAttemptDeadline(5 * MIN, 60, undefined, spans('u1'))).toBe(
      85 * MIN
    );
    expect(spans('u2')).toEqual([]);
  });
  it('keeps holding for a Let in with no record or a record for another pass', () => {
    for (const studentLetIn of [
      undefined,
      { u1: { at: 40 * MIN, until: 90 * MIN } },
    ]) {
      const out = classPauses(
        {
          status: 'active',
          periodAccess: closedAt(10 * MIN),
          studentAccess: { u1: 100 * MIN },
          studentLetIn,
        },
        'a',
        { uid: 'u1', now: 45 * MIN }
      );
      expect(out.paused).toBe(true);
      expect(out.pausedAt).toBe(10 * MIN);
      expect(out.pauseSpans).toEqual([]);
    }
  });
  it('does not credit back time worked on a pass that has ended', () => {
    const pass = {
      studentAccess: { u1: 90 * MIN },
      studentLetIn: { u1: { at: 40 * MIN, until: 90 * MIN } },
    };
    const resumed = classPauses(
      {
        status: 'active',
        periodAccess: {
          a: { state: 'open', pauseSpans: [{ from: 10 * MIN, to: 100 * MIN }] },
        },
        ...pass,
      },
      'a',
      { uid: 'u1', now: 110 * MIN }
    );
    expect(resumed.pauseSpans).toEqual([
      { from: 10 * MIN, to: 40 * MIN },
      { from: 90 * MIN, to: 100 * MIN },
    ]);
    expect(resolveAttemptDeadline(0, 30, undefined, resumed.pauseSpans)).toBe(
      70 * MIN
    );
    const held = classPauses(
      { status: 'active', periodAccess: closedAt(10 * MIN), ...pass },
      'a',
      { uid: 'u1', now: 95 * MIN }
    );
    expect(held.paused).toBe(true);
    expect(held.pausedAt).toBe(90 * MIN);
    expect(held.pauseSpans).toEqual([{ from: 10 * MIN, to: 40 * MIN }]);
  });
  it('still holds the clock before a pass starts and for another student', () => {
    const session = {
      status: 'active',
      periodAccess: { a: { state: 'paused', pausedAt: 60 } },
      studentAccess: { u1: 500 },
      studentAccessFrom: { u1: 300 },
    };
    for (const uid of ['u1', 'u3']) {
      const out = classPauses(session, 'a', { uid, now: 200 });
      expect(out.paused).toBe(true);
      expect(out.pausedAt).toBe(60);
    }
  });
  it('keeps a whole-quiz pause holding a student on a pass', () => {
    const out = classPauses(
      {
        status: 'paused',
        pausedAt: 70,
        periodAccess: { a: { state: 'closed', pausedAt: 60 } },
        studentAccess: { u1: 500 },
        studentAccessFrom: { u1: 50 },
      },
      'a',
      { uid: 'u1', now: 200 }
    );
    expect(out.paused).toBe(true);
    expect(out.pausedAt).toBe(70);
  });
  it('leaves a run without passes exactly as before', () => {
    const session = {
      status: 'active',
      pauseSpans: [{ from: 10, to: 20 }],
      periodAccess: {
        a: {
          state: 'paused',
          pausedAt: 60,
          pauseSpans: [{ from: 15, to: 30 }],
        },
      },
    };
    expect(classPauses(session, 'a', { uid: 'u1', now: 200 })).toEqual(
      classPauses(session, 'a')
    );
  });
});
