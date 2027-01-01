import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    Timestamp: { fromMillis: (ms: number) => ms },
    FieldPath: { documentId: () => '__name__' },
  }),
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));
vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_opts: unknown, handler: () => Promise<void>) => handler,
}));

import {
  TIME_LIMIT_GRACE_MS,
  isOverTime,
  isTurnInWrite,
  quizAttemptDeadline,
  stampTurnIn,
} from './quizTurnIn';
import { runFinalizeExpiredQuizAttempts } from './finalizeExpiredQuizAttempts';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';
import { trustedTurnInMs } from './gradebook/gradeRowMath';

type Db = Parameters<typeof stampTurnIn>[0];
const T = 1_700_000_000_000;
const MIN = 60_000;
const SESSION = 'quiz_sessions/qs1';
const RESPONSE = `${SESSION}/responses/u1`;
const timed: StubData = {
  sessionMode: 'student',
  timeLimitMinutes: 10,
  status: 'active',
  assignmentId: 'a1',
  publicQuestions: [{ id: 'q1' }],
};
const inProgress = (over: StubData = {}): StubData => ({
  studentUid: 'u1',
  status: 'in-progress',
  attemptStartedAt: T,
  completedAttempts: 0,
  answers: [{ questionId: 'q1', answer: 'A', status: 'draft' }],
  submittedAt: null,
  ...over,
});
const turnedIn = (over: StubData = {}): StubData =>
  inProgress({
    status: 'completed',
    completedAttempts: 1,
    submittedAt: T + 30 * MIN,
    ...over,
  });

describe('quizAttemptDeadline', () => {
  it('keeps an earlier class pause when a pass starts now', () => {
    const at = (h: number, m: number) => (h * 60 + m) * 60_000;
    const deadline = (from: number) =>
      quizAttemptDeadline(
        {
          sessionMode: 'student',
          timeLimitMinutes: 30,
          periodAccess: {
            c: {
              state: 'open',
              pauseSpans: [{ from: at(8, 20), to: at(8, 50) }],
            },
          },
          studentAccess: { u: at(11, 0) },
          studentAccessFrom: { u: from },
        },
        { studentUid: 'u', classId: 'c', attemptStartedAt: at(8, 5) },
        undefined,
        at(9, 0)
      );
    expect(deadline(at(9, 0))).toBe(at(9, 5));
    expect(deadline(at(8, 0))).toBe(at(8, 35));
  });

  it("adds Support staff's added time and holds the clock while they pause", () => {
    const added = { attemptStartedAt: T, supportRun: { extraMs: 5 * MIN } };
    expect(quizAttemptDeadline(timed, added, undefined)).toBe(T + 15 * MIN);
    const held = { attemptStartedAt: T, supportRun: { pausedAt: T + 2 * MIN } };
    expect(quizAttemptDeadline(timed, held, undefined)).toBeNull();
    expect(quizAttemptDeadline(timed, held, undefined, T + 6 * MIN)).toBe(
      T + 14 * MIN
    );
  });

  it('scales by extended time and skips pauses', () => {
    const r = { attemptStartedAt: T };
    expect(quizAttemptDeadline(timed, r, undefined)).toBe(T + 10 * MIN);
    expect(quizAttemptDeadline(timed, r, 1.5)).toBe(T + 15 * MIN);
    expect(quizAttemptDeadline(timed, r, 'unlimited')).toBeNull();
    expect(
      quizAttemptDeadline(
        { ...timed, pauseSpans: [{ from: T + MIN, to: T + 4 * MIN }] },
        r,
        undefined
      )
    ).toBe(T + 13 * MIN);
  });

  it("skips the student's class pauses too, and holds while their class is paused", () => {
    const pa = {
      c1: {
        state: 'open',
        pauseSpans: [{ from: T + 2 * MIN, to: T + 5 * MIN }],
      },
      c2: { state: 'paused', pausedAt: T + 6 * MIN },
    };
    const session = {
      ...timed,
      pauseSpans: [{ from: T + MIN, to: T + 3 * MIN }],
      periodAccess: pa,
    };
    expect(
      quizAttemptDeadline(session, { attemptStartedAt: T, classId: 'c1' }, 1)
    ).toBe(T + 14 * MIN);
    expect(
      quizAttemptDeadline(
        session,
        { attemptStartedAt: T, classId: 'c2' },
        1,
        T + 8 * MIN
      )
    ).toBe(T + 14 * MIN);
  });

  it('runs the clock for a student on a pass while their class row stays closed', () => {
    const session = {
      ...timed,
      periodAccess: { c1: { state: 'closed', closedAt: T, pausedAt: T } },
      studentAccess: {
        u1: T + 300 * MIN,
        u2: T + 300 * MIN,
        u4: T + 300 * MIN,
      },
      studentAccessFrom: { u1: T + 5 * MIN },
      studentLetIn: { u4: { at: T + 5 * MIN, until: T + 300 * MIN } },
    };
    const r = { attemptStartedAt: T + 6 * MIN, classId: 'c1' };
    const at = T + 60 * MIN;
    expect(
      quizAttemptDeadline(session, { ...r, studentUid: 'u1' }, 1, at)
    ).toBe(T + 16 * MIN);
    expect(
      quizAttemptDeadline(
        session,
        { ...r, attemptStartedAt: T - MIN, studentUid: 'u1' },
        1,
        at
      )
    ).toBe(T + 14 * MIN);
    expect(
      quizAttemptDeadline(session, { ...r, studentUid: 'u4' }, 1.5, at)
    ).toBe(T + 21 * MIN);
    expect(
      quizAttemptDeadline(session, { ...r, studentUid: 'u2' }, 1, at)
    ).toBe(T + 70 * MIN);
    expect(
      quizAttemptDeadline(session, { ...r, studentUid: 'u3' }, 1, at)
    ).toBe(T + 70 * MIN);
    expect(
      quizAttemptDeadline(session, { ...r, studentUid: 'u1' }, 1, T + 400 * MIN)
    ).toBe(T + 116 * MIN);
  });

  it('charges only the time a class pause held before a Let in, and not the pass after it ends', () => {
    const letIn = {
      ...timed,
      timeLimitMinutes: 30,
      periodAccess: { c1: { state: 'paused', pausedAt: T + 10 * MIN } },
      studentAccess: { u1: T + 90 * MIN },
      studentLetIn: { u1: { at: T + 40 * MIN, until: T + 90 * MIN } },
    };
    const r = { studentUid: 'u1', classId: 'c1', attemptStartedAt: T };
    expect(quizAttemptDeadline(letIn, r, 1, T + 45 * MIN)).toBe(T + 60 * MIN);
    const resumed = {
      ...letIn,
      periodAccess: {
        c1: {
          state: 'open',
          pauseSpans: [{ from: T + 10 * MIN, to: T + 100 * MIN }],
        },
      },
    };
    expect(quizAttemptDeadline(resumed, r, 1, T + 110 * MIN)).toBe(
      T + 70 * MIN
    );
  });

  it('counts a finished Let in as time worked once an own time follows it', () => {
    const deadline = (
      startedAt: number,
      from: number,
      until: number,
      now: number
    ) =>
      quizAttemptDeadline(
        {
          ...timed,
          timeLimitMinutes: 30,
          periodAccess: { c1: { state: 'closed', pausedAt: T } },
          studentAccess: { u1: T + until * MIN },
          studentAccessFrom: { u1: T + from * MIN },
          studentLetIn: {
            u1: { at: T + 60 * MIN, until: T + 110 * MIN, done: T + 110 * MIN },
          },
        },
        {
          studentUid: 'u1',
          classId: 'c1',
          attemptStartedAt: T + startedAt * MIN,
        },
        1,
        T + now * MIN
      );
    expect(deadline(80, 90, 180, 100)).toBe(T + 110 * MIN);
    expect(deadline(90, 300, 360, 305)).toBe(T + 310 * MIN);
  });

  it("runs the clock through Support staff's pass for a held student", () => {
    const held = {
      ...timed,
      periodAccess: { c1: { state: 'closed', pausedAt: T + 2 * MIN } },
      studentAccess: { u1: T + 40 * MIN },
      studentLetIn: { u1: { at: T + 10 * MIN, until: T + 40 * MIN } },
    };
    const r = { studentUid: 'u1', classId: 'c1', attemptStartedAt: T };
    expect(quizAttemptDeadline(held, r, 1, T + 15 * MIN)).toBe(T + 18 * MIN);
  });

  it('has no deadline for teacher-paced, untimed or unstarted attempts', () => {
    const r = { attemptStartedAt: T };
    expect(
      quizAttemptDeadline({ ...timed, sessionMode: 'teacher' }, r, 1)
    ).toBeNull();
    expect(
      quizAttemptDeadline({ ...timed, timeLimitMinutes: null }, r, 1)
    ).toBeNull();
    expect(quizAttemptDeadline(timed, {}, 1)).toBeNull();
  });
});

describe('isOverTime', () => {
  it("counts the student's extended time from their pointer", async () => {
    const stub = makeStubFirestore({
      'student_assignments/u1/items/a1': { override: { timeMultiplier: 2 } },
    });
    const db = stub.db as unknown as Db;
    const r = { studentUid: 'u1', attemptStartedAt: T };
    expect(await isOverTime(db, timed, r, T + 15 * MIN)).toBe(false);
    expect(
      await isOverTime(db, timed, r, T + 21 * MIN + TIME_LIMIT_GRACE_MS)
    ).toBe(true);
  });

  it('ignores extended time on a pointer another teacher wrote', async () => {
    const stub = makeStubFirestore({
      'student_assignments/u1/items/a1': {
        override: { timeMultiplier: 2 },
        sessionId: 'other-session',
      },
    });
    const db = stub.db as unknown as Db;
    const r = { studentUid: 'u1', attemptStartedAt: T };
    expect(await isOverTime(db, timed, r, T + 15 * MIN)).toBe(true);
  });

  it('allows the grace after the deadline', async () => {
    const db = makeStubFirestore().db as unknown as Db;
    const r = { studentUid: 'u1', attemptStartedAt: T };
    expect(await isOverTime(db, timed, r, T + 11 * MIN)).toBe(false);
    expect(await isOverTime(db, timed, r, T + 13 * MIN)).toBe(true);
  });

  it('counts a pause the teacher never resumed as stopped time', async () => {
    const db = makeStubFirestore().db as unknown as Db;
    const r = { studentUid: 'u1', attemptStartedAt: T };
    const paused = { ...timed, status: 'ended', pausedAt: T + 5 * MIN };
    expect(await isOverTime(db, paused, r, T + 90 * MIN)).toBe(false);
    const resumed = {
      ...paused,
      pauseSpans: [{ from: T + 5 * MIN, to: T + 6 * MIN }],
    };
    expect(await isOverTime(db, resumed, r, T + 90 * MIN)).toBe(true);
  });
});

describe('stampTurnIn', () => {
  it('only acts on the write that finishes an attempt', () => {
    expect(isTurnInWrite('quiz', inProgress(), turnedIn())).toBe(true);
    expect(isTurnInWrite('quiz', turnedIn(), turnedIn())).toBe(false);
    expect(
      isTurnInWrite('video-activity', { completedAt: null }, { completedAt: 5 })
    ).toBe(true);
  });

  it('records the server time and flags a late turn-in as time up', async () => {
    const after = turnedIn({ submittedAt: T + 5 * MIN });
    const stub = makeStubFirestore({ [SESSION]: timed, [RESPONSE]: after });
    const stamped = await stampTurnIn(
      stub.db as unknown as Db,
      'quiz',
      'qs1',
      'u1',
      inProgress(),
      after,
      T + 30 * MIN
    );
    expect(stub.get(RESPONSE)).toMatchObject({
      turnIn: { at: T + 30 * MIN, claimed: T + 5 * MIN },
      timeUp: true,
    });
    expect(stamped).toMatchObject({ timeUp: true });
  });

  it('leaves an on-time turn-in unflagged', async () => {
    const after = turnedIn({ submittedAt: T + 5 * MIN });
    const stub = makeStubFirestore({ [SESSION]: timed, [RESPONSE]: after });
    await stampTurnIn(
      stub.db as unknown as Db,
      'quiz',
      'qs1',
      'u1',
      inProgress(),
      after,
      T + 5 * MIN
    );
    expect(stub.get(RESPONSE)?.turnIn).toEqual({
      at: T + 5 * MIN,
      claimed: T + 5 * MIN,
    });
    expect(stub.get(RESPONSE)?.timeUp).toBeUndefined();
  });

  it('rethrows a failed stamp so the trigger retries', async () => {
    const db = {
      collection: () => {
        throw new Error('boom');
      },
    } as unknown as Db;
    await expect(
      stampTurnIn(db, 'quiz', 'qs1', 'u1', inProgress(), turnedIn(), T)
    ).rejects.toThrow('boom');
  });

  it("keeps a server turn-in's own stamp, so a sweep's on-time backdate stays on time", async () => {
    const after = turnedIn({
      submittedAt: T + 5 * MIN,
      turnIn: { at: T + 5 * MIN, claimed: T + 5 * MIN },
    });
    const stub = makeStubFirestore({ [SESSION]: timed, [RESPONSE]: after });
    const out = await stampTurnIn(
      stub.db as unknown as Db,
      'quiz',
      'qs1',
      'u1',
      inProgress(),
      after,
      T + 90 * MIN
    );
    expect(stub.get(RESPONSE)?.turnIn).toEqual({
      at: T + 5 * MIN,
      claimed: T + 5 * MIN,
    });
    expect(stub.get(RESPONSE)?.timeUp).toBeUndefined();
    expect(trustedTurnInMs(out ?? {}, 'submittedAt')).toBe(T + 5 * MIN);
  });

  it("re-stamps a student turn-in that carries an earlier attempt's stamp", async () => {
    const after = turnedIn({
      submittedAt: T + 5 * MIN,
      turnIn: { at: T - 60 * MIN, claimed: T - 60 * MIN },
    });
    const stub = makeStubFirestore({ [SESSION]: timed, [RESPONSE]: after });
    await stampTurnIn(
      stub.db as unknown as Db,
      'quiz',
      'qs1',
      'u1',
      inProgress(),
      after,
      T + 5 * MIN
    );
    expect(stub.get(RESPONSE)?.turnIn).toEqual({
      at: T + 5 * MIN,
      claimed: T + 5 * MIN,
    });
  });

  it("stamps a retake turn-in that reuses the first attempt's submittedAt", async () => {
    const stale = { at: T + 5 * MIN, claimed: T + 5 * MIN };
    const after = turnedIn({ submittedAt: T + 5 * MIN, turnIn: stale });
    const stub = makeStubFirestore({ [SESSION]: timed, [RESPONSE]: after });
    const out = await stampTurnIn(
      stub.db as unknown as Db,
      'quiz',
      'qs1',
      'u1',
      inProgress({ status: 'joined', turnIn: stale }),
      after,
      T + 30 * MIN
    );
    expect(stub.get(RESPONSE)).toMatchObject({
      turnIn: { at: T + 30 * MIN, claimed: null },
      timeUp: true,
    });
    expect(trustedTurnInMs(out ?? {}, 'submittedAt')).toBe(T + 30 * MIN);
  });

  it('gives a fast retake that reuses submittedAt its own server time', async () => {
    const stale = { at: T + 5 * MIN, claimed: T + 5 * MIN };
    const after = turnedIn({ submittedAt: T + 5 * MIN, turnIn: stale });
    const stub = makeStubFirestore({ [SESSION]: timed, [RESPONSE]: after });
    const out = await stampTurnIn(
      stub.db as unknown as Db,
      'quiz',
      'qs1',
      'u1',
      inProgress({ status: 'joined', turnIn: stale }),
      after,
      T + 5 * MIN + 8000
    );
    expect(trustedTurnInMs(out ?? {}, 'submittedAt')).toBe(T + 5 * MIN + 8000);
  });

  it('stamps a Guided Learning turn-in with the server time', async () => {
    const ref = 'guided_learning_sessions/gl1/responses/u1';
    const after = { completedAt: T - 60 * MIN };
    const stub = makeStubFirestore({ [ref]: after });
    const out = await stampTurnIn(
      stub.db as unknown as Db,
      'guided-learning',
      'gl1',
      'u1',
      { completedAt: null },
      after,
      T
    );
    expect(stub.get(ref)?.turnIn).toEqual({ at: T, claimed: T - 60 * MIN });
    expect(trustedTurnInMs(out ?? {}, 'completedAt')).toBe(T);
  });

  it('does not stamp a later attempt on a retried event', async () => {
    const after = turnedIn();
    const stub = makeStubFirestore({
      [SESSION]: timed,
      [RESPONSE]: inProgress({ status: 'joined', submittedAt: null }),
    });
    await stampTurnIn(
      stub.db as unknown as Db,
      'quiz',
      'qs1',
      'u1',
      inProgress(),
      after,
      T + 30 * MIN
    );
    expect(stub.get(RESPONSE)?.turnIn).toBeUndefined();
  });
});

describe('stampTurnIn pending takes', () => {
  const take = (uploadState: string) => ({
    questionId: 'q1',
    artifacts: [{ id: 'a1', kind: 'audio', uploadState }],
  });
  const run = async (after: StubData) => {
    const stub = makeStubFirestore({ [SESSION]: timed, [RESPONSE]: after });
    await stampTurnIn(
      stub.db as unknown as Db,
      'quiz',
      'qs1',
      'u1',
      inProgress(),
      after,
      T + 5 * MIN
    );
    return stub.get(RESPONSE);
  };

  it('flags a turn-in holding a pending take that has no archive entry', async () => {
    const out = await run(turnedIn({ answers: [take('pending')] }));
    expect(out?.hasStuckArchive).toBe(true);
  });

  it('flags a server turn-in that already carries its own stamp', async () => {
    const out = await run(
      turnedIn({
        answers: [take('pending')],
        turnIn: { at: T + 5 * MIN, claimed: T + 30 * MIN },
      })
    );
    expect(out?.hasStuckArchive).toBe(true);
  });

  it('ignores a take the student replaced with a later one', async () => {
    const out = await run(
      turnedIn({
        answers: [
          { ...take('pending'), takeIndex: 1 },
          {
            questionId: 'q1',
            takeIndex: 2,
            artifacts: [{ id: 'a2', kind: 'audio', uploadState: 'uploaded' }],
          },
        ],
      })
    );
    expect(out?.hasStuckArchive).toBeUndefined();
  });

  it('leaves a settled take and an archived take alone', async () => {
    expect(
      (await run(turnedIn({ answers: [take('uploaded')] })))?.hasStuckArchive
    ).toBeUndefined();
    expect(
      (
        await run(
          turnedIn({
            answers: [take('pending')],
            artifactArchive: { a1: { archiveStatus: 'syncing' } },
          })
        )
      )?.hasStuckArchive
    ).toBeUndefined();
  });
});

describe('runFinalizeExpiredQuizAttempts', () => {
  it('turns in an attempt whose limit ran out, marked time up', async () => {
    const stub = makeStubFirestore({
      [SESSION]: timed,
      [RESPONSE]: inProgress(),
    });
    const res = await runFinalizeExpiredQuizAttempts(
      stub.db as unknown as Db,
      T + 20 * MIN
    );
    expect(res.finalized).toBe(1);
    expect(stub.get(RESPONSE)).toMatchObject({
      status: 'completed',
      autoSubmitted: true,
      timeUp: true,
      completedAttempts: 1,
    });
  });

  it('dates the turn-in at the deadline, or the last write before it, and the stamp keeps that time', async () => {
    const stub = makeStubFirestore({
      [SESSION]: timed,
      [RESPONSE]: inProgress({ lastWriteAt: T + 30 * MIN }),
      'quiz_sessions/qs1/responses/u2': inProgress({
        studentUid: 'u2',
        lastWriteAt: T + 4 * MIN,
      }),
    });
    await runFinalizeExpiredQuizAttempts(
      stub.db as unknown as Db,
      T + 60 * MIN
    );
    const late = stub.get(RESPONSE) ?? {};
    expect(late.submittedAt).toBe(T + 10 * MIN);
    expect(late.turnIn).toEqual({ at: T + 10 * MIN, claimed: T + 10 * MIN });
    const quiet = stub.get('quiz_sessions/qs1/responses/u2') ?? {};
    expect(quiet.submittedAt).toBe(T + 4 * MIN);
    await stampTurnIn(
      stub.db as unknown as Db,
      'quiz',
      'qs1',
      'u1',
      inProgress(),
      late,
      T + 61 * MIN
    );
    expect(trustedTurnInMs(stub.get(RESPONSE) ?? {}, 'submittedAt')).toBe(
      T + 10 * MIN
    );
  });

  it('turns in a pass attempt on a different-time-per-student run, and leaves a closed class without a pass alone', async () => {
    const perStudent: StubData = {
      ...timed,
      studentTimes: true,
      periodAccess: { c1: { state: 'closed', closedAt: T, pausedAt: T } },
      studentAccess: { u1: T + 300 * MIN },
      studentAccessFrom: { u1: T },
    };
    const stub = makeStubFirestore({
      [SESSION]: perStudent,
      [RESPONSE]: inProgress({ classId: 'c1' }),
      'quiz_sessions/qs1/responses/u2': inProgress({
        studentUid: 'u2',
        classId: 'c1',
      }),
    });
    const res = await runFinalizeExpiredQuizAttempts(
      stub.db as unknown as Db,
      T + 20 * MIN
    );
    expect(res.finalized).toBe(1);
    expect(stub.get(RESPONSE)).toMatchObject({
      status: 'completed',
      timeUp: true,
      submittedAt: T + 10 * MIN,
    });
    expect(stub.get('quiz_sessions/qs1/responses/u2')?.status).toBe(
      'in-progress'
    );
  });

  it('stamps a late pass turn-in on a different-time-per-student run as time up', async () => {
    const db = makeStubFirestore().db as unknown as Db;
    const session = {
      ...timed,
      studentTimes: true,
      periodAccess: { c1: { state: 'closed', pausedAt: T } },
      studentAccess: { u1: T + 300 * MIN },
      studentLetIn: { u1: { at: T, until: T + 300 * MIN } },
    };
    const r = { studentUid: 'u1', classId: 'c1', attemptStartedAt: T };
    expect(await isOverTime(db, session, r, T + 11 * MIN)).toBe(false);
    expect(await isOverTime(db, session, r, T + 30 * MIN)).toBe(true);
  });

  it('leaves running clocks, paused sessions and untimed sessions alone', async () => {
    const stub = makeStubFirestore({
      [SESSION]: timed,
      [RESPONSE]: inProgress(),
      'quiz_sessions/qs2': { ...timed, status: 'paused' },
      'quiz_sessions/qs2/responses/u1': inProgress(),
      'quiz_sessions/qs3': { ...timed, sessionMode: 'teacher' },
      'quiz_sessions/qs3/responses/u1': inProgress(),
    });
    const res = await runFinalizeExpiredQuizAttempts(
      stub.db as unknown as Db,
      T + 11 * MIN
    );
    expect(res.finalized).toBe(0);
    const later = await runFinalizeExpiredQuizAttempts(
      stub.db as unknown as Db,
      T + 60 * MIN
    );
    expect(later.finalized).toBe(1);
    expect(stub.get('quiz_sessions/qs2/responses/u1')?.status).toBe(
      'in-progress'
    );
    expect(stub.get('quiz_sessions/qs3/responses/u1')?.status).toBe(
      'in-progress'
    );
  });
});
