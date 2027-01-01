import { describe, it, expect, vi, beforeEach } from 'vitest';

const DELETE = '__delete__';
vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { serverTimestamp: vi.fn(), delete: () => DELETE },
  }),
}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/v2/https', () => ({
  onCall: (_opts: unknown, handler: unknown) => handler,
  HttpsError: class extends Error {
    constructor(
      public code: string,
      message: string
    ) {
      super(message);
    }
  },
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

import {
  handleDeleteQuizAttempt,
  liveAttemptNumber,
  type DeleteAttemptCaller,
} from './deleteQuizAttempt';
import { applyAttemptWrite } from './quizAttemptHistory';
import { __resetGradeIndexEnabledCache } from './gradebook/gradeIndex';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

type Db = Parameters<typeof handleDeleteQuizAttempt>[0];

const T = 1_700_000_000_000;
const SESSION = 'quiz_sessions/qs1';
const RESPONSE = `${SESSION}/responses/u1`;
const COPY = (n: number) => `${RESPONSE}/attempts/${n}`;
const SCORES = `${SESSION}/attemptScores/u1`;

const teacher: DeleteAttemptCaller = {
  uid: 't1',
  email: 't1@orono.k12.mn.us',
  emailVerified: true,
  anonymous: false,
  studentRole: false,
};

const first: StubData = {
  n: 1,
  closed: true,
  eventAt: T,
  studentUid: 'u1',
  classId: 'c1',
  answers: [{ questionId: 'q1', answer: 'A' }],
  submittedAt: T,
  grading: { q1: { points: 2 } },
};

const second: StubData = {
  n: 2,
  eventAt: T + 10,
  studentUid: 'u1',
  classId: 'c1',
  answers: [{ questionId: 'q1', answer: 'B' }],
  submittedAt: T + 10,
};

const scores: StubData = {
  sessionId: 'qs1',
  studentUid: 'u1',
  attempts: [
    { n: 1, at: T, points: 2, max: 2, state: 'graded' },
    { n: 2, at: T + 10, points: 0, max: 2, state: 'graded' },
  ],
};

function seed(live: StubData, extra: Record<string, StubData> = {}) {
  return makeStubFirestore({
    [SESSION]: { teacherUid: 't1' },
    [RESPONSE]: live,
    [COPY(1)]: first,
    [SCORES]: scores,
    ...extra,
  });
}

const call = (
  stub: ReturnType<typeof seed>,
  attempt: number,
  caller: DeleteAttemptCaller | null = teacher
) =>
  handleDeleteQuizAttempt(stub.db as unknown as Db, caller, {
    sessionId: 'qs1',
    responseKey: 'u1',
    attempt,
  });

beforeEach(() => __resetGradeIndexEnabledCache());

describe('liveAttemptNumber', () => {
  it('counts a retake in progress as the next attempt', () => {
    expect(liveAttemptNumber({ status: 'joined', completedAttempts: 1 })).toBe(
      2
    );
    expect(
      liveAttemptNumber({ status: 'completed', completedAttempts: 2 })
    ).toBe(2);
    expect(liveAttemptNumber({ status: 'completed' })).toBe(1);
    expect(liveAttemptNumber({ status: 'joined' })).toBe(1);
  });
});

describe('handleDeleteQuizAttempt', () => {
  it('deleting a retake in progress brings back the first attempt as submitted', async () => {
    const stub = seed({
      studentUid: 'u1',
      classId: 'c1',
      status: 'in-progress',
      completedAttempts: 1,
      answers: [{ questionId: 'q1', answer: 'C' }],
      submittedAt: null,
      tabSwitchWarnings: 2,
      supportRun: { extraMs: 300_000 },
    });
    await expect(call(stub, 2)).resolves.toEqual({ current: 1 });
    const live = stub.store.get(RESPONSE);
    expect(live).toMatchObject({
      status: 'completed',
      completedAttempts: 1,
      unlocked: false,
      answers: [{ questionId: 'q1', answer: 'A' }],
      submittedAt: T,
      grading: { q1: { points: 2 } },
      tabSwitchWarnings: 2,
      supportRun: DELETE,
    });
    expect(stub.store.get(COPY(1))?.closed).toBe(DELETE);
    expect(
      (stub.store.get(SCORES)?.attempts as { n: number }[]).map((a) => a.n)
    ).toEqual([1]);
  });

  it('deleting a submitted second attempt gives its slot back and drops its copy', async () => {
    const stub = seed(
      {
        studentUid: 'u1',
        classId: 'c1',
        status: 'completed',
        completedAttempts: 2,
        answers: second.answers,
        submittedAt: T + 10,
        unlocked: true,
        unlockKind: 'reopen',
        discardedAttempts: 1,
      },
      { [COPY(2)]: second }
    );
    await expect(call(stub, 2)).resolves.toEqual({ current: 1 });
    const live = stub.store.get(RESPONSE);
    expect(live).toMatchObject({
      status: 'completed',
      completedAttempts: 1,
      unlocked: false,
      unlockKind: DELETE,
      submittedAt: T,
      discardedAttempts: 1,
    });
    expect(stub.store.has(COPY(2))).toBe(false);
  });

  it('lets the redo of a deleted latest attempt be scored on submit again', async () => {
    const stub = seed(
      {
        studentUid: 'u1',
        classId: 'c1',
        status: 'completed',
        completedAttempts: 2,
        answers: second.answers,
        submittedAt: T + 10,
        scoredOnSubmitAttempt: 2,
      },
      { [COPY(2)]: second }
    );
    await expect(call(stub, 2)).resolves.toEqual({ current: 1 });
    expect(stub.store.get(RESPONSE)?.scoredOnSubmitAttempt).toBe(1);
  });

  it('deleting an earlier attempt keeps the latest and its number', async () => {
    const live: StubData = {
      studentUid: 'u1',
      classId: 'c1',
      status: 'completed',
      completedAttempts: 2,
      answers: second.answers,
      submittedAt: T + 10,
    };
    const stub = seed(live, { [COPY(2)]: second });
    await expect(call(stub, 1)).resolves.toEqual({ current: 2 });
    expect(stub.store.get(RESPONSE)).toEqual({
      ...live,
      deletedAttempts: [1],
    });
    expect(stub.store.has(COPY(1))).toBe(false);
    expect(stub.store.get(COPY(2))).toEqual(second);
    expect(
      (stub.store.get(SCORES)?.attempts as { n: number }[]).map((a) => a.n)
    ).toEqual([2]);
  });

  describe('with an earlier attempt already deleted', () => {
    const LEDGER = 'quiz_attempt_ledger/qs1__u1';
    const live: StubData = {
      studentUid: 'u1',
      classId: 'c1',
      status: 'completed',
      completedAttempts: 3,
      answers: [{ questionId: 'q1', answer: 'C' }],
      submittedAt: T + 20,
    };
    const justNow = Date.now();
    const closedSecond: StubData = { ...second, closed: true };
    const savingSecond: StubData = { ...second, eventAt: justNow };
    const third: StubData = { ...second, n: 3, submittedAt: T + 20 };

    it('gives back only the latest slot', async () => {
      const stub = seed(live, {
        [COPY(2)]: closedSecond,
        [COPY(3)]: third,
        [LEDGER]: { studentUid: 'u1', completedAttempts: 3 },
      });
      await expect(call(stub, 2)).resolves.toEqual({ current: 3 });
      expect(stub.store.get(RESPONSE)).toEqual({
        ...live,
        deletedAttempts: [2],
      });
      expect(stub.store.get(LEDGER)?.completedAttempts).toBe(3);
      await expect(call(stub, 3)).resolves.toEqual({ current: 1 });
      expect(stub.store.get(RESPONSE)).toMatchObject({
        completedAttempts: 1,
        discardedAttempts: 1,
        deletedAttempts: [],
        submittedAt: T,
      });
      expect(stub.store.get(LEDGER)?.completedAttempts).toBe(2);
    });

    it('keeps the used slots when the latest was still in progress', async () => {
      const stub = seed(
        {
          ...live,
          status: 'in-progress',
          completedAttempts: 2,
          submittedAt: null,
          discardedAttempts: 1,
          deletedAttempts: [2],
        },
        { [LEDGER]: { studentUid: 'u1', completedAttempts: 3 } }
      );
      await expect(call(stub, 3)).resolves.toEqual({ current: 1 });
      expect(stub.store.get(RESPONSE)).toMatchObject({
        completedAttempts: 1,
        discardedAttempts: 2,
        deletedAttempts: [],
      });
      expect(stub.store.get(LEDGER)?.completedAttempts).toBe(3);
    });

    it('keeps listing a deleted attempt older than the one that comes back', async () => {
      const stub = seed(
        { ...live, deletedAttempts: [1] },
        { [COPY(2)]: closedSecond, [COPY(3)]: third }
      );
      stub.store.delete(COPY(1));
      await expect(call(stub, 3)).resolves.toEqual({ current: 2 });
      expect(stub.store.get(RESPONSE)).toMatchObject({
        completedAttempts: 2,
        deletedAttempts: [1],
      });
      expect(stub.store.get(RESPONSE)).not.toHaveProperty('discardedAttempts');
    });

    it('never drops an earlier attempt that is still being saved', async () => {
      const stub = seed(live, {
        [COPY(2)]: savingSecond,
        [COPY(3)]: third,
      });
      await expect(call(stub, 3)).rejects.toMatchObject({ code: 'aborted' });
      expect(stub.store.get(RESPONSE)).toEqual(live);
      expect(stub.store.get(COPY(2))).toEqual(savingSecond);
      stub.store.delete(COPY(1));
      await expect(call(stub, 3)).rejects.toMatchObject({ code: 'aborted' });
    });

    it('brings back a copy whose closing write never came', async () => {
      const stub = seed(live, { [COPY(2)]: second, [COPY(3)]: third });
      await expect(call(stub, 3)).resolves.toEqual({ current: 2 });
      expect(stub.store.get(RESPONSE)).toMatchObject({
        completedAttempts: 2,
        submittedAt: T + 10,
      });
      expect(stub.store.get(COPY(1))).toEqual(first);
    });

    it('refuses when another attempt than the dialog named would come back', async () => {
      const input = {
        sessionId: 'qs1',
        responseKey: 'u1',
        attempt: 3,
        latest: 3,
        submittedAt: T + 20,
      };
      const send = (stub: ReturnType<typeof seed>, backTo?: number) =>
        handleDeleteQuizAttempt(stub.db as unknown as Db, teacher, {
          ...input,
          ...(backTo === undefined ? {} : { backTo }),
        });
      const missing = seed(live, { [COPY(3)]: third });
      await expect(send(missing, 2)).rejects.toMatchObject({ code: 'aborted' });
      expect(missing.store.get(RESPONSE)).toEqual(live);
      const landed = seed(live, {
        [COPY(2)]: closedSecond,
        [COPY(3)]: third,
      });
      await expect(send(landed, 1)).rejects.toMatchObject({ code: 'aborted' });
      expect(landed.store.get(RESPONSE)).toEqual(live);
      await expect(send(landed, 2)).resolves.toEqual({ current: 2 });
      await expect(send(missing)).resolves.toEqual({ current: 1 });
    });

    it('never lists an attempt whose copy is still pending', async () => {
      const stub = seed(live, { [COPY(3)]: third });
      await expect(call(stub, 1)).resolves.toEqual({ current: 3 });
      expect(stub.store.get(RESPONSE)?.deletedAttempts).toEqual([1]);
    });

    it('takes no second slot off the ledger after a reopen', async () => {
      const stub = seed(
        {
          ...live,
          status: 'in-progress',
          completedAttempts: 1,
          submittedAt: null,
          unlocked: true,
          unlockKind: 'reopen',
        },
        {
          [COPY(2)]: savingSecond,
          [LEDGER]: { studentUid: 'u1', completedAttempts: 1 },
        }
      );
      await expect(call(stub, 2)).resolves.toEqual({ current: 1 });
      expect(stub.store.get(RESPONSE)).toMatchObject({
        status: 'completed',
        completedAttempts: 1,
        unlocked: false,
      });
      expect(stub.store.get(LEDGER)?.completedAttempts).toBe(1);
    });

    it('refuses a dialog opened before the attempts changed', async () => {
      const files = { [COPY(2)]: closedSecond, [COPY(3)]: third };
      const send = (
        stub: ReturnType<typeof seed>,
        input: Record<string, unknown>
      ) =>
        handleDeleteQuizAttempt(stub.db as unknown as Db, teacher, {
          sessionId: 'qs1',
          responseKey: 'u1',
          ...input,
        });
      for (const stale of [
        { attempt: 3, latest: 3, submittedAt: null },
        { attempt: 3, latest: 3, submittedAt: T + 10 },
        { attempt: 2, latest: 2, submittedAt: T + 10 },
        { attempt: 2, latest: 3, submittedAt: T + 1 },
      ]) {
        const stub = seed(live, files);
        await expect(send(stub, stale)).rejects.toMatchObject({
          code: 'aborted',
        });
        expect(stub.store.get(RESPONSE)).toEqual(live);
      }
      await expect(
        send(seed(live, files), {
          attempt: 2,
          latest: 3,
          submittedAt: T + 10,
        })
      ).resolves.toEqual({ current: 3 });
      await expect(
        send(seed(live, files), {
          attempt: 3,
          latest: 3,
          submittedAt: T + 20,
        })
      ).resolves.toEqual({ current: 2 });
      await expect(
        send(seed(live, files), { attempt: 3, latest: 3 })
      ).rejects.toMatchObject({ code: 'invalid-argument' });
    });
  });

  describe('a copy that saves after its attempt was passed over', () => {
    const ANSWERS = (answer: string) => [{ questionId: 'q1', answer }];

    async function start() {
      const stub = makeStubFirestore({
        [SESSION]: {
          teacherUid: 't1',
          assignmentId: 'qs1',
          classIds: ['c1'],
          publicQuestions: [],
        },
        'users/t1/quiz_assignments/qs1': { questionSnapshot: [] },
      });
      let at = Date.now() + 60_000;
      const put = (patch: StubData) => {
        const before = stub.store.get(RESPONSE);
        const after = { ...before, ...patch };
        stub.store.set(RESPONSE, after);
        at += 1000;
        const eventAt = at;
        return () =>
          applyAttemptWrite(stub.db as unknown as Db, {
            sessionId: 'qs1',
            responseKey: 'u1',
            before,
            after,
            eventAt,
          });
      };
      const submit = (n: number, answer: string, extra: StubData = {}) =>
        put({
          studentUid: 'u1',
          classId: 'c1',
          status: 'completed',
          completedAttempts: n,
          answers: ANSWERS(answer),
          submittedAt: at,
          ...extra,
        });
      const retake = (extra: StubData = {}) =>
        put({ status: 'joined', answers: [], submittedAt: null, ...extra });

      await submit(1, 'first')();
      await retake()();
      return { stub, submit, retake };
    }

    async function replay() {
      const { stub, submit, retake } = await start();
      const lateSubmit = submit(2, 'second');
      const lateClose = retake();
      await expect(call(stub, 3)).resolves.toEqual({ current: 1 });
      await lateSubmit();
      await lateClose();
      await retake()();
      await submit(2, 'newest')();
      return { stub, submit, retake };
    }

    const savedAnswers = (stub: ReturnType<typeof seed>) =>
      [1, 2, 3, 4].map(
        (n) =>
          (
            stub.store.get(COPY(n))?.answers as { answer: string }[] | undefined
          )?.[0].answer
      );

    it('never saves a submission deleted before its copy landed', async () => {
      const { stub, submit, retake } = await start();
      const late = submit(2, 'deleted');
      await expect(call(stub, 2)).resolves.toEqual({ current: 1 });
      await late();
      expect(savedAnswers(stub)).toEqual([
        'first',
        undefined,
        undefined,
        undefined,
      ]);
      await retake()();
      await expect(call(stub, 2)).resolves.toEqual({ current: 1 });
      expect(stub.store.get(RESPONSE)?.answers).toEqual(ANSWERS('first'));
    });

    it.each(['before', 'after'])(
      'brings back newer work when the deleted copy lands %s it',
      async (order) => {
        const { stub, submit, retake } = await start();
        await submit(2, 'second')();
        await retake()();
        const late = submit(3, 'deleted');
        await expect(call(stub, 2)).resolves.toEqual({ current: 3 });
        await expect(call(stub, 3)).resolves.toEqual({ current: 1 });
        if (order === 'before') await late();
        await retake()();
        await submit(2, 'newest')();
        if (order === 'after') await late();
        await retake()();
        await expect(call(stub, 3)).resolves.toEqual({ current: 2 });
        expect(stub.store.get(RESPONSE)).toMatchObject({
          answers: ANSWERS('newest'),
          completedAttempts: 2,
          discardedAttempts: 1,
        });
        expect(savedAnswers(stub)).toEqual([
          'first',
          'newest',
          undefined,
          undefined,
        ]);
      }
    );

    it.each([
      ['just now', 60_000],
      ['yesterday', 24 * 60 * 60_000],
    ])(
      'waits for answers resubmitted after an unlock %s',
      async (_when, unlockedAgo) => {
        const { stub, submit, retake } = await start();
        const now = Date.now();
        const old = now - 48 * 60 * 60_000;
        stub.store.set(COPY(1), {
          n: 1,
          eventAt: old,
          studentUid: 'u1',
          answers: ANSWERS('first'),
          submittedAt: old,
        });
        stub.store.set(RESPONSE, {
          studentUid: 'u1',
          classId: 'c1',
          status: 'in-progress',
          completedAttempts: 0,
          answers: ANSWERS('first'),
          submittedAt: null,
          unlocked: true,
          unlockedAt: now - unlockedAgo,
        });
        const lateSubmit = submit(1, 'resubmitted', { unlocked: false });
        const lateClose = retake({ lastWriteAt: now });
        await expect(call(stub, 2)).rejects.toMatchObject({ code: 'aborted' });
        await lateSubmit();
        await lateClose();
        await expect(call(stub, 2)).resolves.toEqual({ current: 1 });
        expect(stub.store.get(RESPONSE)?.answers).toEqual(
          ANSWERS('resubmitted')
        );
      }
    );

    it('stops waiting two hours after the last write', async () => {
      const { stub } = await start();
      const old = Date.now() - 3 * 60 * 60_000;
      stub.store.set(COPY(1), {
        n: 1,
        eventAt: old,
        answers: ANSWERS('first'),
        submittedAt: old,
      });
      stub.store.set(RESPONSE, {
        ...stub.store.get(RESPONSE),
        unlockedAt: old + 1,
        lastWriteAt: old + 2,
      });
      await expect(call(stub, 2)).resolves.toEqual({ current: 1 });
    });

    it('brings back the newest submission and never traps the teacher', async () => {
      const { stub, submit, retake } = await replay();
      expect(savedAnswers(stub)).toEqual([
        'first',
        'second',
        'newest',
        undefined,
      ]);
      await retake()();
      await expect(call(stub, 3)).resolves.toEqual({ current: 3 });
      expect(stub.store.get(RESPONSE)).toMatchObject({
        status: 'completed',
        completedAttempts: 3,
        discardedAttempts: 0,
        answers: ANSWERS('newest'),
      });
      expect(savedAnswers(stub)).toEqual([
        'first',
        'second',
        'newest',
        undefined,
      ]);
      await retake()();
      await submit(4, 'fourth')();
      await expect(call(stub, 4)).resolves.toEqual({ current: 3 });
      await expect(call(stub, 3)).resolves.toEqual({ current: 2 });
      expect(stub.store.get(RESPONSE)?.answers).toEqual(ANSWERS('second'));
      expect(savedAnswers(stub)).toEqual([
        'first',
        'second',
        undefined,
        undefined,
      ]);
    });

    it('deletes only the submitted newest attempt when it is the live one', async () => {
      const { stub } = await replay();
      await expect(call(stub, 2)).resolves.toEqual({ current: 2 });
      expect(stub.store.get(RESPONSE)).toMatchObject({
        answers: ANSWERS('second'),
        completedAttempts: 2,
        discardedAttempts: 0,
      });
      expect(savedAnswers(stub)).toEqual([
        'first',
        'second',
        undefined,
        undefined,
      ]);
    });
  });

  it('refuses when no earlier attempt is saved', async () => {
    const stub = makeStubFirestore({
      [SESSION]: { teacherUid: 't1' },
      [RESPONSE]: { studentUid: 'u1', status: 'joined', completedAttempts: 1 },
    });
    await expect(call(stub, 2)).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    expect(stub.store.get(RESPONSE)?.status).toBe('joined');
  });

  it('refuses an attempt that does not exist', async () => {
    const stub = seed({
      studentUid: 'u1',
      status: 'completed',
      completedAttempts: 1,
      submittedAt: T,
    });
    await expect(call(stub, 3)).rejects.toMatchObject({ code: 'not-found' });
    await expect(call(stub, 1)).rejects.toMatchObject({
      code: 'failed-precondition',
    });
  });

  it('refuses other teachers, students and anonymous callers', async () => {
    const live = {
      studentUid: 'u1',
      status: 'in-progress',
      completedAttempts: 1,
    };
    for (const caller of [
      { ...teacher, uid: 't2', email: 't2@orono.k12.mn.us' },
      { ...teacher, uid: 'u1', studentRole: true },
      { ...teacher, uid: 'anon', email: '', anonymous: true },
    ]) {
      const stub = seed(live);
      await expect(call(stub, 2, caller)).rejects.toMatchObject({
        code: 'permission-denied',
      });
      expect(stub.store.get(RESPONSE)).toEqual(live);
    }
    await expect(call(seed(live), 2, null)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
  });

  it('lets a site admin delete on any quiz', async () => {
    const stub = seed(
      { studentUid: 'u1', status: 'in-progress', completedAttempts: 1 },
      { 'admins/boss@orono.k12.mn.us': { roleId: 'super_admin' } }
    );
    await expect(
      call(stub, 2, { ...teacher, uid: 'boss', email: 'Boss@orono.k12.mn.us' })
    ).resolves.toEqual({ current: 1 });
  });

  it('refuses the admin override on an unverified email', async () => {
    const live = {
      studentUid: 'u1',
      status: 'in-progress',
      completedAttempts: 1,
    };
    for (const caller of [
      {
        ...teacher,
        uid: 'x',
        email: 'boss@orono.k12.mn.us',
        emailVerified: false,
      },
      {
        ...teacher,
        uid: 'x',
        email: 'Boss@orono.k12.mn.us',
        emailVerified: false,
      },
    ]) {
      const stub = seed(live, {
        'admins/boss@orono.k12.mn.us': { roleId: 'super_admin' },
      });
      await expect(call(stub, 2, caller)).rejects.toMatchObject({
        code: 'permission-denied',
      });
      expect(stub.store.get(RESPONSE)).toEqual(live);
    }
  });

  it('still lets the owner delete with an unverified token flag', async () => {
    const stub = seed({
      studentUid: 'u1',
      status: 'in-progress',
      completedAttempts: 1,
    });
    await expect(
      call(stub, 2, { ...teacher, emailVerified: false })
    ).resolves.toEqual({ current: 1 });
  });

  it('rejects bad input', async () => {
    const stub = seed({ studentUid: 'u1', status: 'completed' });
    for (const bad of [
      { sessionId: 'qs1', responseKey: 'u1', attempt: 0 },
      { sessionId: 'qs1', responseKey: 'u1', attempt: 1.5 },
      { sessionId: 'qs1', responseKey: 'a/b', attempt: 1 },
      { sessionId: '', responseKey: 'u1', attempt: 1 },
    ])
      await expect(
        handleDeleteQuizAttempt(stub.db as unknown as Db, teacher, bad)
      ).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});
