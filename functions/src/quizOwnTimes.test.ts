import { describe, expect, it } from 'vitest';
import { isPeriodFrozen } from './quizSessionContent';
import { quizAttemptDeadline } from './quizTurnIn';
import {
  HANDOVER_LEAD_MS,
  classChangeOwnTimes,
  ownTimesChanges,
  ownTimesMark,
  ownTimesPass,
  savedOwnTimes,
} from './quizOwnTimes';

const HOUR = 3_600_000;
const NOW = 100 * HOUR;
const at = (h: number) => NOW + h * HOUR;
const scheduled = { state: 'open', openAt: at(2), closeAt: at(3) };
const notStarted = { state: 'closed', closedAt: null };
const manualOpen = { state: 'open', openAt: null, closeAt: null };
const closed = (h: number) => ({ state: 'closed', closedAt: at(h) });

type Times = { openAt?: number; closeAt?: number };

describe('ownTimesPass', () => {
  const pass = (
    o: Times,
    row: Record<string, unknown> | null,
    runCloses: (number | null)[] = []
  ) => ownTimesPass(o, row, runCloses, NOW);

  it('uses both of the student times whatever the class does', () => {
    for (const row of [scheduled, notStarted, manualOpen, closed(2)])
      expect(pass({ openAt: at(1), closeAt: at(5) }, row)).toEqual({
        from: at(1),
        until: at(5),
      });
  });

  it('runs a later Closes from the class close, and never sooner', () => {
    const later = { closeAt: at(5) };
    expect(pass(later, scheduled)).toEqual({ from: at(3), until: at(5) });
    expect(pass(later, closed(-1))).toEqual({ from: at(-1), until: at(5) });
    for (const row of [
      notStarted,
      manualOpen,
      { ...scheduled, state: 'paused' },
      { ...scheduled, state: 'closed', closedAt: null },
      { ...scheduled, ...closed(1) },
      { ...scheduled, closeAt: at(5) },
      { ...scheduled, closeAt: at(6) },
      null,
    ])
      expect(pass(later, row)).toBeNull();
  });

  it('adds no time for a Closes at or before the scheduled class close', () => {
    for (const state of ['open', 'closed'])
      for (const h of [2, 3])
        expect(
          pass({ closeAt: at(h) }, { ...scheduled, ...closed(-1), state })
        ).toBeNull();
    const openedNow = { ...scheduled, openAt: at(-3), ...closed(-1) };
    expect(pass({ closeAt: at(2) }, openedNow)).toBeNull();
    expect(pass({ closeAt: at(5) }, openedNow)?.from).toBe(at(-1));
    expect(pass({ closeAt: at(2) }, closed(-1))?.until).toBe(at(2));
  });

  it('adds no time for a Closes before the run close or due lock of a class with none', () => {
    const early = (closes: (number | null)[], h = 5) =>
      pass({ closeAt: at(h) }, closed(-1), closes);
    expect(early([at(6), null])).toBeNull();
    expect(early([at(5), null])).toBeNull();
    expect(early([null, at(6)])).toBeNull();
    expect(early([at(4), at(6)])).toEqual({ from: at(-1), until: at(5) });
    expect(early([null, at(4)])?.until).toBe(at(5));
    expect(early([null, null])?.until).toBe(at(5));
    expect(
      pass({ closeAt: at(5) }, { ...closed(-1), closeAt: at(3) }, [at(6)])
        ?.until
    ).toBe(at(5));
  });

  it('runs from the scheduled class close when the class is closed again later', () => {
    const row = { state: 'closed', openAt: at(-3), closeAt: at(-2) };
    expect(pass({ closeAt: at(5) }, { ...row, closedAt: at(-1) })?.from).toBe(
      at(-2)
    );
  });

  it('gives no time in an assessment the class never started', () => {
    const own = { closeAt: at(5) };
    const shut = { ...closed(-1), openAt: null, closeAt: null };
    const given = (row: Record<string, unknown>, mode: string) =>
      ownTimesPass(own, row, [], NOW, mode);
    expect(given(shut, 'assessment')).toBeNull();
    expect(given({ ...shut, openedAt: null }, 'assessment')).toBeNull();
    expect(given({ ...shut, openedAt: at(-2) }, 'assessment')).toEqual({
      from: at(-1),
      until: at(5),
    });
    expect(given(shut, 'assignment')?.from).toBe(at(-1));
  });

  it('writes nothing for a backwards shift or a class outside the run', () => {
    expect(pass({ openAt: at(5), closeAt: at(1) }, scheduled)).toBeNull();
    expect(pass({ openAt: at(1), closeAt: at(5) }, null)).toBeNull();
    expect(pass({ openAt: at(1) }, null)).toBeNull();
  });

  it('gives an Opens-only student a head start up to the class close', () => {
    for (const h of [1, 2.5])
      expect(pass({ openAt: at(h) }, scheduled)).toEqual({
        from: at(h),
        until: at(3),
      });
    expect(pass({ openAt: at(1) }, notStarted, [at(4)])?.until).toBe(at(4));
  });

  it('leaves an Opens-only student to their class while it can cover them', () => {
    for (const h of [-1, 1])
      for (const row of [
        manualOpen,
        { ...manualOpen, state: 'paused' },
        { ...scheduled, openAt: at(-2) },
        { ...scheduled, openAt: at(-2), state: 'paused' },
      ])
        expect(pass({ openAt: at(h) }, row)).toBeNull();
    expect(pass({ openAt: at(-4) }, closed(-2))).toBeNull();
  });

  it('ignores a due date that passed before the class was reopened', () => {
    for (const state of ['open', 'paused']) {
      const row = { ...manualOpen, state };
      expect(pass({ openAt: at(1) }, row, [at(-1)])).toBeNull();
      expect(pass({ openAt: at(1) }, row, [at(0.5)])).toEqual({
        from: at(1),
        until: at(25),
      });
    }
  });

  it('gives a day when no class close comes after the student opens', () => {
    const day = { from: at(1), until: at(25) };
    const early = { ...scheduled, openAt: at(-3), closeAt: at(0.5) };
    for (const row of [
      notStarted,
      closed(-1),
      early,
      { ...early, state: 'paused' },
      { ...early, closeAt: at(-2) },
      { ...scheduled, ...closed(-1) },
    ])
      expect(pass({ openAt: at(1) }, row)).toEqual(day);
  });
});

interface State {
  session: Record<string, unknown>;
  stored: Record<string, unknown>;
}

const start = (row: Record<string, unknown>, more = {}): State => ({
  session: { periodAccess: { c: row }, ...more },
  stored: {},
});

const apply = (
  s: State,
  out: ReturnType<typeof savedOwnTimes>,
  uid = 'u'
): State => {
  const put = (map: unknown, v: unknown) => {
    const next = { ...(map as Record<string, unknown> | undefined) };
    if (v === undefined || v === null) delete next[uid];
    else next[uid] = v;
    return next;
  };
  const session = { ...s.session };
  if (out.passes.has(uid)) {
    const p = out.passes.get(uid);
    session.studentAccess = put(session.studentAccess, p?.until);
    session.studentAccessFrom = put(session.studentAccessFrom, p?.from);
  }
  if (out.opens.has(uid)) {
    const openAt = out.opens.get(uid);
    session.studentOwnTimes = put(
      session.studentOwnTimes,
      openAt == null ? null : ownTimesMark(openAt)
    );
  }
  if (out.worked.has(uid))
    session.studentWorked = put(session.studentWorked, out.worked.get(uid));
  if (out.hold) session.passHold = out.hold;
  if (out.hold === null) delete session.passHold;
  return {
    session,
    stored: out.records.has(uid)
      ? put(s.stored, out.records.get(uid))
      : s.stored,
  };
};

const save = (s: State, override: Times | null, now = NOW, classId = 'c') =>
  apply(
    s,
    savedOwnTimes({
      ...s,
      next: new Map([['u', override]]),
      classIdByUid: new Map([['u', classId]]),
      runCloseAt: null,
      now,
    })
  );

const classTo = (
  s: State,
  row: Record<string, unknown>,
  now: number,
  more: Record<string, unknown> = {}
) => {
  const next = {
    ...s,
    session: { ...s.session, ...more, periodAccess: { c: row } },
  };
  return apply(next, classChangeOwnTimes({ ...next, runCloseAt: null, now }));
};

const letIn = (s: State, until: number): State => ({
  ...s,
  session: {
    ...s.session,
    studentAccess: { u: until },
    studentAccessFrom: {},
  },
});

const passOf = ({ session }: State) => {
  const until = (session.studentAccess as Record<string, number> | undefined)
    ?.u;
  const from = (session.studentAccessFrom as Record<string, number> | undefined)
    ?.u;
  return until === undefined ? null : { from, until };
};

describe('own times through a run', () => {
  const later = { openAt: at(1) };
  const day = { from: at(1), until: at(25) };

  it('gives a later Opens its time whichever came first, the save or the close', () => {
    const savedFirst = classTo(
      save(start(manualOpen), later),
      closed(0.5),
      at(0.5)
    );
    const closedFirst = save(start(closed(0.5)), later, at(0.5));
    expect(passOf(savedFirst)).toEqual(day);
    expect(passOf(closedFirst)).toEqual(day);
    const early = classTo(
      save(start(scheduled), { openAt: at(2.5) }),
      { ...scheduled, ...closed(2.2) },
      at(2.2)
    );
    expect(passOf(early)).toEqual({ from: at(2.5), until: at(26.5) });
  });

  const paused = { ...manualOpen, state: 'paused' };
  const frozen = (s: State, now: number) =>
    isPeriodFrozen(s.session, { classId: 'c', studentUid: 'u' }, now);

  it('follows the class from its start through pause, resume and close', () => {
    let s = save(start(notStarted), later);
    expect(passOf(s)).toEqual(day);
    expect(frozen(s, at(1.5))).toBe(false);
    s = classTo(s, manualOpen, at(2));
    expect(passOf(s)).toBeNull();
    expect(frozen(s, at(2))).toBe(false);
    s = classTo(s, paused, at(3));
    expect(frozen(s, at(3))).toBe(true);
    s = classTo(s, manualOpen, at(4));
    expect(frozen(s, at(4))).toBe(false);
    s = classTo(s, closed(5), at(5));
    expect(passOf(s)).toBeNull();
    expect(frozen(s, at(5))).toBe(true);
    expect(frozen(classTo(s, manualOpen, at(6)), at(6))).toBe(false);
  });

  it('pauses with a class that opened on its schedule', () => {
    let s = save(start(scheduled), later);
    expect(passOf(s)).toEqual({ from: at(1), until: at(3) });
    expect(frozen(s, at(2.1))).toBe(false);
    s = classTo(s, { ...scheduled, state: 'paused' }, at(2.2));
    expect(passOf(s)).toBeNull();
    expect(frozen(s, at(2.2))).toBe(true);
    s = classTo(s, scheduled, at(2.3));
    expect(passOf(s)).toBeNull();
    expect(frozen(s, at(2.3))).toBe(false);
  });

  it('keeps a student with both times working through a pause', () => {
    const both = { openAt: at(1), closeAt: at(5) };
    const s = classTo(save(start(manualOpen), both), paused, at(2));
    expect(passOf(s)).toEqual({ from: at(1), until: at(5) });
    expect(frozen(s, at(2))).toBe(false);
    expect(frozen(s, at(5))).toBe(true);
  });

  it('gives a later Opens its time after a class closes from a pause', () => {
    let s = classTo(save(start(manualOpen), later), paused, at(0.3));
    expect(passOf(s)).toBeNull();
    s = classTo(s, closed(0.5), at(0.5), {
      passHold: { until: day.until, students: { u: day } },
    });
    expect(passOf(s)).toEqual(day);
    expect(s.session.passHold).toEqual({
      until: day.until,
      students: { u: day },
    });
    expect(frozen(s, at(0.9))).toBe(true);
    expect(frozen(s, at(1))).toBe(false);
  });

  it('drops a student whose class closed from a hold an old tab wrote', () => {
    const s = save(start(notStarted), later);
    const out = classTo(s, closed(3), at(3), {
      passHold: { until: day.until, students: { u: { ...day, from: null } } },
    });
    expect(passOf(out)).toBeNull();
    expect(out.session.passHold).toEqual({ until: at(3), students: {} });
    const again = classChangeOwnTimes({ ...out, runCloseAt: null, now: at(3) });
    expect(again.hold).toBeUndefined();
    expect(again.passes.size + again.records.size).toBe(0);
  });

  it('removes an emptied hold once a class is open again', () => {
    const passHold = { until: day.until, students: { u: day } };
    const held = classTo(save(start(closed(-1)), later), manualOpen, at(0.5));
    expect(passOf(held)).toBeNull();
    expect(held.session).not.toHaveProperty('passHold');
    const leftover = classTo(
      save(start(manualOpen), later),
      manualOpen,
      at(2),
      {
        passHold: { until: at(1), students: {} },
      }
    );
    expect(leftover.session).not.toHaveProperty('passHold');
    const other = { ...day, from: null };
    const kept = classTo(save(start(closed(-1)), later), manualOpen, at(0.5), {
      passHold: { ...passHold, students: { u: day, v: other } },
    });
    expect(kept.session.passHold).toEqual({
      until: day.until,
      students: { v: other },
    });
  });

  it('follows a moved scheduled close', () => {
    const s = save(start(scheduled), later);
    const move = (h: number) =>
      passOf(classTo(s, { ...scheduled, closeAt: at(h) }, at(0.5)));
    expect(move(4)?.until).toBe(at(4));
    expect(move(2.5)?.until).toBe(at(2.5));
    const ahead = save(start({ ...scheduled, openAt: at(-1) }), later);
    expect(passOf(ahead)).toBeNull();
    expect(
      passOf(
        classTo(
          ahead,
          { ...scheduled, openAt: at(-1), closeAt: at(0.8) },
          at(0.5)
        )
      )
    ).toEqual(day);
  });

  it('keeps exact times and passes the teacher set when the class closes', () => {
    const both = save(start(manualOpen), { openAt: at(1), closeAt: at(5) });
    expect(passOf(classTo(both, closed(2), at(2)))).toEqual({
      from: at(1),
      until: at(5),
    });
    const teacher = letIn(save(start(manualOpen), later), at(4));
    expect(passOf(classTo(teacher, closed(2), at(2)))?.until).toBe(at(4));
    const removed = save(start(notStarted), later);
    removed.session.studentAccess = {};
    removed.session.studentAccessFrom = {};
    expect(passOf(classTo(removed, closed(0.5), at(0.5)))).toBeNull();
  });

  it('writes the same times again once Let in is over', () => {
    const own = { openAt: at(1), closeAt: at(5) };
    const s = letIn(save(start(manualOpen), own), at(0.5));
    expect(passOf(save(s, own, at(0.2)))?.until).toBe(at(0.5));
    expect(passOf(save(s, own, at(0.6)))).toEqual({
      from: at(1),
      until: at(5),
    });
    expect(passOf(save(s, own, at(6)))?.until).toBe(at(0.5));
    expect(passOf(classTo(s, closed(0.6), at(0.6)))).toEqual({
      from: at(1),
      until: at(5),
    });
    expect(
      passOf(
        classTo(
          letIn(save(start(manualOpen), later), at(0.2)),
          closed(0.5),
          at(0.5)
        )
      )
    ).toEqual(day);
  });

  it('shows students only the Opens', () => {
    const s = save(start(manualOpen), { openAt: at(1), closeAt: at(5) });
    expect(s.session.studentOwnTimes).toEqual({ u: { openAt: at(1) } });
    expect(s.stored).toEqual({
      u: {
        openAt: at(1),
        closeAt: at(5),
        classId: 'c',
        from: at(1),
        until: at(5),
      },
    });
  });

  it('clears only what it wrote', () => {
    const s = save(start(notStarted), later);
    for (const gone of [save(s, null), save(s, {})]) {
      expect(passOf(gone)).toBeNull();
      expect(gone.session.studentOwnTimes).toEqual({});
      expect(gone.stored).toEqual({});
    }
    const teacher = save(letIn(s, at(4)), null);
    expect(passOf(teacher)?.until).toBe(at(4));
    expect(teacher.session.studentOwnTimes).toEqual({});
  });

  it('does nothing for a class outside the run or a student with no shift', () => {
    for (const s of [
      save(start(manualOpen), later, NOW, 'other'),
      save(start(manualOpen), null),
    ])
      expect(s).toEqual(start(manualOpen));
  });

  describe('own Opens and Closes saved after a timed student started', () => {
    const t = (h: number, m: number) => NOW + ((h - 9) * 60 + m) * 60_000;
    const paused = {
      ...manualOpen,
      pauseSpans: [{ from: t(8, 20), to: t(8, 50) }],
    };
    const deadline = (
      row: Record<string, unknown>,
      more: Record<string, unknown> = {},
      openAt = t(8, 0)
    ) => {
      const { session } = save(
        start(row, {
          sessionMode: 'student',
          timeLimitMinutes: 30,
          ...more,
        }),
        { openAt, closeAt: t(11, 0) }
      );
      return quizAttemptDeadline(
        session,
        { studentUid: 'u', classId: 'c', attemptStartedAt: t(8, 5) },
        undefined,
        NOW
      );
    };

    it('keeps the time the class was paused or closed', () => {
      expect(deadline(paused)).toBe(t(9, 5));
      expect(deadline(paused, {}, t(9, 0))).toBe(t(9, 5));
      expect(
        deadline({
          state: 'closed',
          closedAt: t(8, 20),
          pausedAt: t(8, 20),
        })
      ).toBe(t(9, 15));
      expect(
        deadline({ ...manualOpen, state: 'paused', pausedAt: t(8, 20) })
      ).toBe(t(9, 15));
    });

    describe('and saved again', () => {
      const timed = { sessionMode: 'student', timeLimitMinutes: 60 };
      const due = ({ session }: State, now: number) =>
        quizAttemptDeadline(
          session,
          { studentUid: 'u', classId: 'c', attemptStartedAt: t(9, 5) },
          undefined,
          now
        );
      const own = { openAt: t(9, 0), closeAt: t(10, 0) };
      const working = (first: Times, row: Record<string, unknown>) =>
        classTo(
          save(start(manualOpen, timed), first, t(8, 30)),
          { ...row, pausedAt: t(9, 20) },
          t(9, 20)
        );
      const pausedRow = { ...manualOpen, state: 'paused' };
      const shutRow = { state: 'closed', closedAt: t(9, 20) };

      it('does not hand back time worked when the Closes is extended', () => {
        for (const [first, row] of [
          [own, pausedRow],
          [{ closeAt: own.closeAt }, shutRow],
        ] as const) {
          let s = working(first, row);
          expect(due(s, t(9, 50))).toBe(t(10, 5));
          s = save(s, { ...first, closeAt: t(10, 30) }, t(10, 1));
          expect(due(s, t(10, 1))).toBe(t(10, 6));
          s = save(s, { ...first, closeAt: t(11, 0) }, t(10, 31));
          expect(due(s, t(10, 31))).toBe(t(10, 7));
        }
      });

      it('does not hand it back when the Opens moves while they work', () => {
        for (const openAt of [t(8, 0), t(9, 10)]) {
          const s = save(working(own, pausedRow), { ...own, openAt }, t(9, 30));
          expect(due(s, t(9, 30))).toBe(t(10, 5));
        }
      });

      it('does not count hours they were shut out after the Closes', () => {
        for (const [first, row] of [
          [own, pausedRow],
          [{ closeAt: own.closeAt }, shutRow],
        ] as const) {
          const late = { ...first, closeAt: t(14, 0) };
          const s = save(working(first, row), late, t(13, 0));
          expect(due(s, t(13, 0))).toBeGreaterThan(t(13, 0));
        }
      });
    });

    it('keeps it when the times replace or follow another pass', () => {
      const pass = (from: number, until: number) => ({
        studentAccess: { u: until },
        studentAccessFrom: { u: from },
      });
      const letInAt = (from: number, until: number) => ({
        studentAccess: { u: until },
        studentLetIn: { u: { at: from, until } },
      });
      expect(deadline(paused, pass(t(14, 0), t(15, 0)))).toBe(t(9, 5));
      expect(deadline(paused, pass(t(8, 55), t(9, 5)))).toBe(t(9, 5));
      expect(deadline(paused, letInAt(t(8, 55), t(9, 5)))).toBe(t(9, 5));
      expect(deadline(paused, letInAt(t(8, 10), t(8, 15)))).toBe(t(9, 5));
    });
  });

  describe('with a later Closes alone', () => {
    const own = { closeAt: at(5) };
    const running = { ...scheduled, openAt: at(-1) };
    const kept = { from: at(3), until: at(5) };

    it('keeps the student working past the class close, and no classmate', () => {
      const s = save(start(running), own);
      expect(passOf(s)).toEqual(kept);
      expect(s.session.studentOwnTimes).toEqual({ u: { withClass: true } });
      expect(s.stored).toEqual({
        u: { closeAt: at(5), classId: 'c', from: at(3), until: at(5) },
      });
      const who = (studentUid: string, now: number) =>
        isPeriodFrozen(s.session, { classId: 'c', studentUid }, now);
      expect(who('u', at(2.9))).toBe(false);
      expect(who('u', at(3))).toBe(false);
      expect(who('u', at(4.9))).toBe(false);
      expect(who('u', at(5))).toBe(true);
      expect(who('v', at(3.5))).toBe(true);
    });

    it('stays out when Close all ends an assessment that never started', () => {
      const mode = { accessMode: 'assessment' };
      const s = save(start(notStarted, mode), own);
      expect(passOf(classTo(s, closed(1), at(1)))).toBeNull();
    });

    it('waits for the class to open', () => {
      expect(frozen(save(start(scheduled), own), at(1))).toBe(true);
      expect(frozen(save(start(notStarted), own), at(1))).toBe(true);
    });

    it('follows a class close that moves, comes early or goes away', () => {
      const s = save(start(running), own);
      const move = (row: Record<string, unknown>, h = 1) =>
        passOf(classTo(s, row, at(h)));
      expect(move({ ...running, closeAt: at(4) })?.from).toBe(at(4));
      expect(move({ ...running, closeAt: at(6) })).toBeNull();
      expect(move(closed(1))).toEqual({ from: at(1), until: at(5) });
      expect(move(manualOpen)).toBeNull();
    });

    it('stops for a class pause and starts again when the class closes', () => {
      let s = save(start(running), own);
      s = classTo(s, { ...running, state: 'paused' }, at(2));
      expect(frozen(s, at(3.5))).toBe(true);
      s = classTo(s, closed(3.6), at(3.6));
      expect(passOf(s)).toEqual({ from: at(3.6), until: at(5) });
    });

    it('starts no earlier than now, and stays put once under way', () => {
      const late = save(start(closed(-2)), own);
      expect(passOf(late)).toEqual({ from: NOW, until: at(5) });
      const again = classTo(late, closed(-2), at(1));
      expect(passOf(again)).toEqual({ from: NOW, until: at(5) });
      const over = save(again, { closeAt: at(7) }, at(6));
      expect(passOf(over)).toEqual({ from: at(6), until: at(7) });
      const longer = save(again, { closeAt: at(7) }, at(2));
      expect(passOf(longer)).toEqual({ from: NOW, until: at(7) });
      const reopened = classTo(late, closed(1.5), at(1.6));
      expect(passOf(reopened)).toEqual({ from: at(1.6), until: at(5) });
    });

    it('does not count the time a timed student was shut out', () => {
      const shut = { ...closed(-2), pausedAt: at(-2) };
      const { session } = save(
        start(shut, { sessionMode: 'student', timeLimitMinutes: 30 }),
        own
      );
      const response = {
        studentUid: 'u',
        classId: 'c',
        attemptStartedAt: at(-2) - 25 * 60_000,
      };
      expect(quizAttemptDeadline(session, response, undefined, NOW)).toBe(
        NOW + 5 * 60_000
      );
    });

    it('comes back after a shorter Let in', () => {
      const s = letIn(save(start(running), own), at(3.5));
      const out = classChangeOwnTimes({ ...s, runCloseAt: null, now: at(1) });
      expect(out.checkAt).toBe(at(3.5) - HANDOVER_LEAD_MS);
      const now = at(3.5) - HANDOVER_LEAD_MS;
      expect(passOf(classTo(s, running, now))).toEqual({ ...kept, from: now });
    });

    it('keeps the time worked on a monitor time it takes over from', () => {
      const t = (h: number, m: number) => NOW + (h * 60 + m) * 60_000;
      const shut = { state: 'closed', closedAt: t(8, 0), pausedAt: t(8, 0) };
      const set = start(shut, {
        sessionMode: 'student',
        timeLimitMinutes: 60,
        studentAccess: { u: t(9, 0) },
        studentAccessFrom: { u: t(8, 10) },
      });
      const saved = save(set, { closeAt: t(11, 0) }, t(8, 20));
      expect(passOf(saved)).toEqual({ from: t(8, 10), until: t(9, 0) });
      const { session } = classTo(saved, shut, t(8, 54));
      expect(session.studentAccess).toEqual({ u: t(11, 0) });
      const response = {
        studentUid: 'u',
        classId: 'c',
        attemptStartedAt: t(8, 15),
      };
      expect(quizAttemptDeadline(session, response, undefined, t(8, 54))).toBe(
        t(9, 15)
      );
    });

    it('leaves a monitor time alone until the Closes is changed', () => {
      const s = start(running, {
        studentAccess: { u: at(9) },
        studentAccessFrom: { u: at(8) },
      });
      const first = save(s, own);
      expect(passOf(first)).toEqual({ from: at(8), until: at(9) });
      expect(passOf(save(first, { closeAt: at(6) }))).toEqual({
        from: at(3),
        until: at(6),
      });
    });

    it('stays gone when it is removed in the monitor before any pass', () => {
      const s = save(start(manualOpen), own);
      expect(passOf(s)).toBeNull();
      s.session.studentOwnTimes = {};
      const shut = classTo(s, closed(1), at(1));
      expect(passOf(shut)).toBeNull();
      expect(shut.session.studentOwnTimes).toEqual({});
    });

    it('goes when the Closes is removed, and holds a closed run open', () => {
      const s = save(start(closed(-1)), own);
      expect(s.session.passHold).toEqual({
        until: at(5),
        students: { u: { from: null, until: at(5) } },
      });
      const gone = save(s, null);
      expect(passOf(gone)).toBeNull();
      expect(gone.stored).toEqual({});
    });
  });

  it('holds only a run whose classes are all closed', () => {
    expect(save(start(manualOpen), later).session.passHold).toBeUndefined();
    expect(save(start(closed(-1)), later).session.passHold).toEqual({
      until: at(25),
      students: { u: day },
    });
  });
});

describe('a pass that moved with no stored own times left', () => {
  const had = { from: at(-2), to: at(-1) };
  const change = (ownOpenBefore: number | null) =>
    ownTimesChanges(
      start(manualOpen).session,
      { status: 'active' },
      NOW,
      new Map([
        [
          'u',
          {
            before: { from: had.from, until: had.to },
            after: { from: null, until: null },
            had,
            changedAt: NOW,
            ownOpenBefore,
            ownOpenAt: null,
          },
        ],
      ])
    );

  it('still records the time a student with own times had', () => {
    expect(change(had.from)?.worked.get('u')).toEqual([had]);
  });

  it('records nothing for a student who had no own times', () => {
    expect(change(null)).toBeNull();
  });
});
