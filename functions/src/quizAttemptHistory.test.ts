import { describe, it, expect, vi } from 'vitest';

const DELETE = '__delete__';
vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { serverTimestamp: vi.fn(), delete: () => DELETE },
  }),
}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

import {
  applyAttemptGradeWrite,
  applyAttemptWrite,
  attemptActionFor,
  attemptNumberOf,
  COPY_BYTE_BUDGET,
  pickAttemptNumber,
  withinCopyBudget,
  type AttemptWrite,
  attemptCopy,
  restorePatch,
  restoredResponse,
} from './quizAttemptHistory';
import { __resetGradeIndexEnabledCache } from './gradebook/gradeIndex';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

type Db = Parameters<typeof applyAttemptWrite>[0];

const T = 1_700_000_000_000;
const RESPONSE = 'quiz_sessions/qs1/responses/u1';
const SCORES = 'quiz_sessions/qs1/attemptScores/u1';
const GRADE = 'quiz_sessions/qs1/grades/u1';

const session: StubData = {
  teacherUid: 't1',
  assignmentId: 'qs1',
  quizTitle: 'Fractions check',
  classIds: ['c1'],
  publicQuestions: [{ id: 'q1', type: 'MC', text: 'a', choices: ['A', 'B'] }],
};
const key: StubData = {
  questions: [
    {
      id: 'q1',
      type: 'MC',
      text: 'a',
      correctAnswer: 'A',
      incorrectAnswers: ['B'],
      points: 2,
    },
  ],
};

const done = (over: StubData = {}): StubData => ({
  studentUid: 'u1',
  status: 'completed',
  classId: 'c1',
  submittedAt: T,
  completedAttempts: 1,
  score: null,
  answers: [{ questionId: 'q1', answer: 'A' }],
  ...over,
});

const reset = (over: StubData = {}): StubData => ({
  ...done(),
  status: 'joined',
  answers: [],
  submittedAt: null,
  ...over,
});

function seed(extra: Record<string, StubData> = {}) {
  return makeStubFirestore({
    'quiz_sessions/qs1': session,
    'users/t1/quiz_assignments/qs1': { questionSnapshot: [] },
    'users/t1/quiz_assignments/qs1/key/answers': key,
    ...extra,
  });
}

const write = (
  before: StubData | undefined,
  after: StubData | undefined,
  eventAt = T
): AttemptWrite => ({
  sessionId: 'qs1',
  responseKey: 'u1',
  before,
  after,
  eventAt,
});

async function apply(
  stub: ReturnType<typeof seed>,
  w: AttemptWrite
): Promise<void> {
  if (w.after) stub.store.set(RESPONSE, w.after);
  else stub.store.delete(RESPONSE);
  await applyAttemptWrite(stub.db as unknown as Db, w);
}

describe('attemptActionFor', () => {
  it('copies a newly finished attempt under its number', () => {
    const a = attemptActionFor(
      write(done({ status: 'in-progress' }), done({ completedAttempts: 2 }))
    );
    expect(a).toMatchObject({ kind: 'copy', n: 2 });
  });

  it('follows grading on a finished attempt but skips no-op writes', () => {
    expect(
      attemptActionFor(write(done(), done({ grading: { q1: { points: 1 } } })))
        .kind
    ).toBe('copy');
    expect(attemptActionFor(write(done(), done({ lastWriteAt: 5 }))).kind).toBe(
      'none'
    );
  });

  it('ignores answer saves mid-attempt and a teacher reopen', () => {
    expect(
      attemptActionFor(
        write(
          reset({ status: 'in-progress' }),
          reset({ status: 'in-progress' })
        )
      ).kind
    ).toBe('none');
    expect(
      attemptActionFor(
        write(
          done(),
          done({ status: 'in-progress', unlocked: true, completedAttempts: 0 })
        )
      ).kind
    ).toBe('none');
  });

  it('treats a reset to joined as a retake of the attempt before it', () => {
    const before = done({ completedAttempts: 2 });
    expect(attemptActionFor(write(before, reset()))).toEqual({
      kind: 'retake',
      data: before,
      n: 2,
    });
  });

  it('flags a deleted response', () => {
    expect(attemptActionFor(write(done(), undefined)).kind).toBe('removed');
    expect(attemptActionFor(write(undefined, undefined)).kind).toBe('none');
  });

  it('numbers legacy completed docs as attempt 1', () => {
    expect(attemptNumberOf({ status: 'completed' })).toBe(1);
    expect(attemptNumberOf({ completedAttempts: 3 })).toBe(3);
  });
});

describe('the modification level of an attempt', () => {
  it('is saved with the copy', () => {
    for (const modificationLevel of [0, 1, 2])
      expect(attemptCopy({ modificationLevel }, 1, 5)).toMatchObject({
        modificationLevel,
      });
  });

  it('comes back with a restored attempt that has one', () => {
    for (const modificationLevel of [0, 2]) {
      const copy = { answers: [], modificationLevel };
      expect(restorePatch(copy, 1)).toMatchObject({ modificationLevel });
      expect(restoredResponse({ modificationLevel: 1 }, copy, 1)).toMatchObject(
        { modificationLevel }
      );
    }
  });

  it('stays on the response when an attempt without one is restored', () => {
    expect(restorePatch({ answers: [] }, 1)).not.toHaveProperty(
      'modificationLevel'
    );
    expect(
      restoredResponse({ modificationLevel: 1 }, { answers: [] }, 1)
    ).toMatchObject({ modificationLevel: 1 });
  });
});

describe('pickAttemptNumber', () => {
  const c = (n: number, closed: boolean, submittedAt: number) => ({
    n,
    closed,
    submittedAt,
  });

  it('uses the doc count when that copy is free or still open', () => {
    expect(pickAttemptNumber([], 1, T)).toBe(1);
    expect(pickAttemptNumber([c(1, false, T - 5)], 1, T)).toBe(1);
  });

  it('finds an attempt it already copied by turned-in time', () => {
    expect(
      pickAttemptNumber([c(1, true, T), c(2, false, T + 9)], 1, T + 9)
    ).toBe(2);
  });

  it('moves past a closed copy when a legacy count lags', () => {
    expect(pickAttemptNumber([c(1, true, T)], 1, T + 9)).toBe(2);
    expect(
      pickAttemptNumber([c(1, true, T), c(2, false, T + 5)], 1, T + 9)
    ).toBe(2);
  });
});

describe('applyAttemptWrite', () => {
  it('saves the copy and a scored entry when an attempt is turned in', async () => {
    const stub = seed();
    await apply(stub, write(reset({ status: 'in-progress' }), done()));
    expect(stub.get(`${RESPONSE}/attempts/1`)).toMatchObject({
      n: 1,
      eventAt: T,
      studentUid: 'u1',
      answers: [{ questionId: 'q1', answer: 'A' }],
      submittedAt: T,
    });
    expect(stub.get(SCORES)).toMatchObject({
      studentUid: 'u1',
      attempts: [{ n: 1, at: T, points: 2, max: 2, state: 'scored' }],
    });
  });

  it('keeps every attempt across a retake', async () => {
    const stub = seed();
    const first = done();
    await apply(stub, write(undefined, first));
    await apply(stub, write(first, reset(), T + 1));
    const second = done({
      completedAttempts: 2,
      submittedAt: T + 10,
      answers: [{ questionId: 'q1', answer: 'B' }],
    });
    await apply(stub, write(reset(), second, T + 10));
    expect(stub.get(`${RESPONSE}/attempts/1`)?.answers).toEqual([
      { questionId: 'q1', answer: 'A' },
    ]);
    expect(stub.get(`${RESPONSE}/attempts/2`)?.answers).toEqual([
      { questionId: 'q1', answer: 'B' },
    ]);
    expect(stub.get(SCORES)?.attempts).toEqual([
      { n: 1, at: T, points: 2, max: 2, state: 'scored' },
      { n: 2, at: T + 10, points: 0, max: 2, state: 'scored' },
    ]);
  });

  it('gives a quick retake that reuses the earlier client time its own copy', async () => {
    const stub = seed();
    const first = done({ turnIn: { at: T, claimed: T } });
    await apply(stub, write(undefined, first));
    await apply(stub, write(first, reset(), T + 1));
    const second = done({
      completedAttempts: 2,
      submittedAt: T,
      turnIn: { at: T + 60_000, claimed: T },
      answers: [{ questionId: 'q1', answer: 'B' }],
    });
    await apply(stub, write(reset(), second, T + 60_000));
    expect(stub.get(`${RESPONSE}/attempts/2`)?.answers).toEqual([
      { questionId: 'q1', answer: 'B' },
    ]);
    expect(stub.get(SCORES)?.attempts).toEqual([
      { n: 1, at: T, points: 2, max: 2, state: 'scored' },
      { n: 2, at: T + 60_000, points: 0, max: 2, state: 'scored' },
    ]);
  });

  it('keeps a legacy attempt whose count never advanced', async () => {
    const stub = seed();
    const first = done({ completedAttempts: 0 });
    await apply(stub, write(undefined, first));
    await apply(stub, write(first, reset({ completedAttempts: 0 }), T + 1));
    const second = done({
      completedAttempts: 1,
      submittedAt: T + 10,
      answers: [{ questionId: 'q1', answer: 'B' }],
    });
    await apply(stub, write(reset({ completedAttempts: 0 }), second, T + 10));
    await apply(
      stub,
      write(second, { ...second, grading: { q1: { points: 0 } } }, T + 20)
    );
    expect(stub.get(`${RESPONSE}/attempts/1`)).toMatchObject({
      closed: true,
      answers: [{ questionId: 'q1', answer: 'A' }],
    });
    expect(stub.get(`${RESPONSE}/attempts/2`)).toMatchObject({
      n: 2,
      grading: { q1: { points: 0 } },
    });
    expect(stub.has(`${RESPONSE}/attempts/3`)).toBe(false);
    expect(stub.get(SCORES)?.attempts).toHaveLength(2);
  });

  it('keeps grades on the live doc when no copy could be made', async () => {
    const grading = { q1: { points: 1 } };
    const stub = seed({
      'quiz_sessions/qs1': { ...session, widgetKind: 'review' },
    });
    const graded = done({ grading });
    await apply(stub, write(graded, reset({ grading })));
    expect(stub.get(RESPONSE)?.grading).toEqual(grading);
  });

  it('does not let a late event overwrite a newer copy', async () => {
    const stub = seed({
      [`${RESPONSE}/attempts/1`]: { n: 1, eventAt: T + 50, grading: 'newer' },
    });
    await apply(stub, write(undefined, done(), T));
    expect(stub.get(`${RESPONSE}/attempts/1`)).toEqual({
      n: 1,
      eventAt: T + 50,
      grading: 'newer',
    });
  });

  it('moves the last attempt’s teacher grades onto its copy at a retake', async () => {
    const grading = { q1: { points: 1, comment: 'Close' } };
    const stub = seed();
    const graded = done({ grading });
    await apply(stub, write(undefined, graded));
    await apply(stub, write(graded, reset({ grading })));
    expect(stub.get(`${RESPONSE}/attempts/1`)?.grading).toEqual(grading);
    expect(stub.get(RESPONSE)?.grading).toBe(DELETE);
  });

  it('clears the last attempt’s grade doc at a retake', async () => {
    const stub = seed();
    const graded = done();
    await apply(stub, write(undefined, graded));
    stub.store.set(GRADE, { score: 100, attempt: 1, updatedAt: T });
    await apply(stub, write(graded, reset()));
    expect(stub.has(GRADE)).toBe(false);
  });

  it('keeps the grade doc when the doc moved on before the retake event arrived', async () => {
    const stub = seed({ [GRADE]: { score: 50, attempt: 2, updatedAt: T } });
    stub.store.set(RESPONSE, reset({ completedAttempts: 2 }));
    await applyAttemptWrite(stub.db as unknown as Db, write(done(), reset()));
    expect(stub.get(GRADE)).toEqual({ score: 50, attempt: 2, updatedAt: T });
  });

  it('clears attempt 1 paper edits and held rescans at a retake so the next scan lands', async () => {
    const P = `${RESPONSE}/paperPrivate/q1`;
    const stub = seed({
      [P]: {
        scanId: 's1',
        status: 'done',
        editedAt: 5,
        editedBy: 't1',
        updatedAt: T,
        newerScan: { scanId: 's2' },
      },
    });
    const graded = done();
    await apply(stub, write(undefined, graded));
    await apply(stub, write(graded, reset()));
    const p = stub.get(P);
    expect(p?.editedAt).toBe(DELETE);
    expect(p?.editedBy).toBe(DELETE);
    expect(p?.newerScan).toBe(DELETE);
    expect(p?.scanId).toBe('s1');
  });

  it('keeps paper edits when the doc moved on before the retake event arrived', async () => {
    const P = `${RESPONSE}/paperPrivate/q1`;
    const stub = seed({ [P]: { scanId: 's1', editedAt: 5 } });
    const graded = done();
    stub.store.set(RESPONSE, done({ completedAttempts: 2 }));
    await applyAttemptWrite(stub.db as unknown as Db, write(graded, reset()));
    expect(stub.get(P)?.editedAt).toBe(5);
  });

  it('keeps a paper edit made after the retake event', async () => {
    const P = `${RESPONSE}/paperPrivate/q1`;
    const stub = seed({
      [P]: { scanId: 's1', editedAt: T + 99, updatedAt: T + 99 },
    });
    const graded = done();
    await apply(stub, write(undefined, graded));
    await apply(stub, write(graded, reset()));
    expect(stub.get(P)?.editedAt).toBe(T + 99);
  });

  it('keeps paper edits when an uncompleted doc is on another attempt', async () => {
    const P = `${RESPONSE}/paperPrivate/q1`;
    const stub = seed({ [P]: { scanId: 's1', editedAt: 5, updatedAt: T } });
    stub.store.set(RESPONSE, reset({ completedAttempts: 2 }));
    await applyAttemptWrite(stub.db as unknown as Db, write(done(), reset()));
    expect(stub.get(P)?.editedAt).toBe(5);
  });

  it('leaves grades alone when the doc moved on before the event arrived', async () => {
    const grading = { q1: { points: 1 } };
    const stub = seed();
    const graded = done({ grading });
    const next = done({ completedAttempts: 2, grading });
    stub.store.set(RESPONSE, next);
    await applyAttemptWrite(
      stub.db as unknown as Db,
      write(graded, reset({ grading }))
    );
    expect(stub.get(RESPONSE)?.grading).toEqual(grading);
  });

  it('moves a removed student’s attempts to their archive copy', async () => {
    const stub = seed({
      'quiz_sessions/qs1/archived_responses/u1__2': {
        originalResponseKey: 'u1',
        archivedAt: T - 1000,
      },
      'quiz_sessions/qs1/archived_responses/u1__1': {
        originalResponseKey: 'u1',
        archivedAt: T - 3_600_000,
      },
    });
    await apply(stub, write(undefined, done()));
    await apply(stub, write(done(), undefined));
    expect(stub.has(`${RESPONSE}/attempts/1`)).toBe(false);
    expect(stub.has(SCORES)).toBe(false);
    expect(
      stub.get('quiz_sessions/qs1/archived_responses/u1__2/attempts/1')
    ).toMatchObject({ n: 1, answers: [{ questionId: 'q1', answer: 'A' }] });
    expect(
      stub.get('quiz_sessions/qs1/archived_responses/u1__2')?.attemptScores
    ).toEqual([{ n: 1, at: T, points: 2, max: 2, state: 'scored' }]);
  });

  it('clears a removed student’s grade doc', async () => {
    const stub = seed({ [GRADE]: { score: 100, attempt: 1, updatedAt: T } });
    await apply(stub, write(done(), undefined, T + 5));
    expect(stub.has(GRADE)).toBe(false);
  });

  it('keeps a grade doc written for the re-joined occupant after the removal', async () => {
    const stub = seed({
      [GRADE]: { score: 40, attempt: 1, updatedAt: T + 9 },
    });
    stub.store.set(RESPONSE, done({ studentUid: 'intruder' }));
    await applyAttemptWrite(
      stub.db as unknown as Db,
      write(done(), undefined, T + 5)
    );
    expect(stub.get(GRADE)).toEqual({
      score: 40,
      attempt: 1,
      updatedAt: T + 9,
    });
    stub.store.set(GRADE, { score: 100, attempt: 1, updatedAt: T });
    await applyAttemptWrite(
      stub.db as unknown as Db,
      write(done(), undefined, T + 5)
    );
    expect(stub.has(GRADE)).toBe(false);
  });

  it('judges a re-joined grade doc by when the server wrote it, not its clock', async () => {
    const stub = seed({
      [GRADE]: { score: 40, attempt: 1, updatedAt: T - 60_000 },
    });
    stub.updateTimes.set(GRADE, T + 9);
    stub.store.set(RESPONSE, done({ studentUid: 'intruder' }));
    await applyAttemptWrite(
      stub.db as unknown as Db,
      write(done(), undefined, T + 5)
    );
    expect(stub.has(GRADE)).toBe(true);
    stub.updateTimes.set(GRADE, T + 1);
    stub.store.set(GRADE, { score: 40, attempt: 1, updatedAt: T + 60_000 });
    await applyAttemptWrite(
      stub.db as unknown as Db,
      write(done(), undefined, T + 5)
    );
    expect(stub.has(GRADE)).toBe(false);
  });

  it('finishes a non-rejoined removal retried after the attempts were deleted', async () => {
    const stub = seed({
      'quiz_sessions/qs1/archived_responses/u1__2': {
        originalResponseKey: 'u1',
        archivedAt: T - 1000,
      },
    });
    await apply(stub, write(undefined, done()));
    stub.store.delete(`${RESPONSE}/attempts/1`);
    expect(stub.has(SCORES)).toBe(true);
    await apply(stub, write(done(), undefined));
    expect(stub.has(SCORES)).toBe(false);
    expect(
      stub.get('quiz_sessions/qs1/archived_responses/u1__2')?.attemptScores
    ).toEqual([{ n: 1, at: T, points: 2, max: 2, state: 'scored' }]);
  });

  it('clears attempts with no fresh archive so a reused PIN key starts fresh', async () => {
    const stub = seed({
      'quiz_sessions/qs1/archived_responses/u1__1': {
        originalResponseKey: 'u1',
        archivedAt: T - 3_600_000,
      },
    });
    await apply(stub, write(undefined, done()));
    await apply(stub, write(done(), undefined));
    expect(stub.has(`${RESPONSE}/attempts/1`)).toBe(false);
    expect(stub.has(SCORES)).toBe(false);
    expect(
      stub.has('quiz_sessions/qs1/archived_responses/u1__1/attempts/1')
    ).toBe(false);
  });

  it("moves the removed occupant's attempts even when the key was re-created first, and keeps the new occupant's", async () => {
    const stub = seed();
    const first = done();
    await apply(stub, write(undefined, first));
    await apply(stub, write(first, reset(), T + 1));
    await apply(
      stub,
      write(reset(), done({ completedAttempts: 2, submittedAt: T + 2 }), T + 2)
    );
    expect(stub.has(`${RESPONSE}/attempts/1`)).toBe(true);
    const removedAt = T + 5;
    stub.store.set(RESPONSE, reset({ studentUid: 'intruder' }));
    const removal = write(done({ completedAttempts: 2 }), undefined, removedAt);
    await applyAttemptWrite(stub.db as unknown as Db, removal);
    expect(stub.has(`${RESPONSE}/attempts/1`)).toBe(false);
    expect(stub.has(`${RESPONSE}/attempts/2`)).toBe(false);
    expect(stub.get(SCORES)?.attempts).toEqual([]);
    const mine = done({ studentUid: 'intruder', submittedAt: T + 10 });
    await apply(stub, write(reset({ studentUid: 'intruder' }), mine, T + 10));
    await applyAttemptWrite(stub.db as unknown as Db, removal);
    expect(stub.get(`${RESPONSE}/attempts/1`)).toMatchObject({
      studentUid: 'intruder',
    });
  });

  it('finishes the scores list when a removal is retried after the attempts were deleted', async () => {
    const stub = seed({
      'quiz_sessions/qs1/archived_responses/u1__2': {
        originalResponseKey: 'u1',
        archivedAt: T + 4,
      },
    });
    const first = done();
    await apply(stub, write(undefined, first));
    const copy = stub.get(`${RESPONSE}/attempts/1`);
    stub.store.set(
      'quiz_sessions/qs1/archived_responses/u1__2/attempts/1',
      copy!
    );
    stub.store.delete(`${RESPONSE}/attempts/1`);
    expect(stub.get(SCORES)?.attempts).toHaveLength(1);
    stub.store.set(RESPONSE, reset({ studentUid: 'intruder' }));
    await applyAttemptWrite(
      stub.db as unknown as Db,
      write(done(), undefined, T + 5)
    );
    expect(stub.get(SCORES)?.attempts).toEqual([]);
    expect(
      stub.get('quiz_sessions/qs1/archived_responses/u1__2')?.attemptScores
    ).toEqual([{ n: 1, at: T, points: 2, max: 2, state: 'scored' }]);
  });

  it("keeps a re-joined student's own attempt 1 when a removal retry runs", async () => {
    const stub = seed({
      'quiz_sessions/qs1/archived_responses/u1__2': {
        originalResponseKey: 'u1',
        archivedAt: T + 4,
      },
    });
    await apply(stub, write(undefined, done()));
    const copy = stub.get(`${RESPONSE}/attempts/1`);
    stub.store.set(
      'quiz_sessions/qs1/archived_responses/u1__2/attempts/1',
      copy!
    );
    stub.store.delete(`${RESPONSE}/attempts/1`);
    const list = stub.get(SCORES)!;
    const mine = { n: 1, at: T + 20, points: 1, max: 2, state: 'scored' };
    stub.store.set(SCORES, {
      ...list,
      attempts: [...(list.attempts as unknown[]), mine],
    });
    stub.store.set(RESPONSE, reset({ studentUid: 'intruder' }));
    await applyAttemptWrite(
      stub.db as unknown as Db,
      write(done(), undefined, T + 5)
    );
    expect(stub.get(SCORES)?.attempts).toEqual([mine]);
    expect(
      stub.get('quiz_sessions/qs1/archived_responses/u1__2')?.attemptScores
    ).toEqual([{ n: 1, at: T, points: 2, max: 2, state: 'scored' }]);
  });

  it('writes nothing for a late event about a removed response', async () => {
    const stub = seed();
    await applyAttemptWrite(stub.db as unknown as Db, write(undefined, done()));
    expect(stub.has(`${RESPONSE}/attempts/1`)).toBe(false);
    expect(stub.has(SCORES)).toBe(false);
  });

  it('rethrows a failed write so the trigger retries', async () => {
    const stub = seed();
    stub.store.set(RESPONSE, done());
    const db = stub.db as unknown as { runTransaction: () => Promise<never> };
    db.runTransaction = () => Promise.reject(new Error('contention'));
    await expect(
      applyAttemptWrite(stub.db as unknown as Db, write(undefined, done()))
    ).rejects.toThrow('contention');
  });

  it('is idempotent when the same event is delivered again', async () => {
    const stub = seed();
    const first = done();
    await apply(stub, write(undefined, first));
    await apply(stub, write(first, reset(), T + 1));
    const second = done({ completedAttempts: 2, submittedAt: T + 10 });
    const retake = write(reset(), second, T + 10);
    await apply(stub, retake);
    const snapshot = JSON.stringify([
      stub.get(`${RESPONSE}/attempts/1`),
      stub.get(`${RESPONSE}/attempts/2`),
      stub.get(SCORES),
    ]);
    await apply(stub, retake);
    await apply(stub, write(undefined, first));
    expect(
      JSON.stringify([
        stub.get(`${RESPONSE}/attempts/1`),
        stub.get(`${RESPONSE}/attempts/2`),
        stub.get(SCORES),
      ])
    ).toBe(snapshot);
  });

  it('skips Review game sessions', async () => {
    const stub = seed({
      'quiz_sessions/qs1': { ...session, widgetKind: 'review' },
    });
    await apply(stub, write(undefined, done()));
    expect(stub.has(`${RESPONSE}/attempts/1`)).toBe(false);
    expect(stub.has(SCORES)).toBe(false);
  });
});

describe('reopened attempts', () => {
  const grading = { q1: { points: 2, comment: 'Nice' } };
  const first = done({ grading });
  const reopened = done({
    status: 'in-progress',
    unlocked: true,
    unlockedAt: T + 5,
    unlockKind: 'reopen',
    submittedAt: null,
    completedAttempts: 0,
    grading,
  });
  const resubmitted = done({
    unlocked: false,
    unlockedAt: T + 5,
    unlockKind: 'reopen',
    submittedAt: T + 20,
    answers: [{ questionId: 'q1', answer: 'B' }],
  });

  async function reopenAndResubmit(stub: ReturnType<typeof seed>) {
    await apply(stub, write(undefined, first));
    await apply(stub, write(first, reopened, T + 5));
    await apply(stub, write(reopened, resubmitted, T + 20));
  }

  it('keeps the first submission when a reopened attempt is resubmitted', async () => {
    const stub = seed();
    await reopenAndResubmit(stub);
    const copy = stub.get(`${RESPONSE}/attempts/1`);
    expect(copy).toMatchObject({
      n: 1,
      submittedAt: T + 20,
      answers: [{ questionId: 'q1', answer: 'B' }],
    });
    expect(copy?.earlierSubmissions).toEqual([
      expect.objectContaining({
        n: 1,
        eventAt: T,
        replacedAt: T + 20,
        submittedAt: T,
        answers: [{ questionId: 'q1', answer: 'A' }],
        grading,
        attemptScore: { points: 2, max: 2, state: 'scored' },
      }),
    ]);
  });

  it('counts a resubmitted attempt once', async () => {
    const stub = seed();
    await reopenAndResubmit(stub);
    expect(stub.has(`${RESPONSE}/attempts/2`)).toBe(false);
    expect(stub.get(SCORES)?.attempts).toEqual([
      { n: 1, at: T + 20, points: 0, max: 2, state: 'scored' },
    ]);
  });

  it('keeps earlier submissions through grading, redelivery and a retake', async () => {
    const stub = seed();
    await reopenAndResubmit(stub);
    await apply(stub, write(reopened, resubmitted, T + 20));
    const graded = { ...resubmitted, grading: { q1: { points: 1 } } };
    await apply(stub, write(resubmitted, graded, T + 30));
    await apply(stub, write(graded, reset(), T + 40));
    const copy = stub.get(`${RESPONSE}/attempts/1`);
    expect(copy).toMatchObject({
      closed: true,
      grading: { q1: { points: 1 } },
    });
    expect(copy?.earlierSubmissions).toHaveLength(1);
    expect(copy?.earlierSubmissions).toEqual([
      expect.objectContaining({ submittedAt: T, grading }),
    ]);
  });

  it('keeps every earlier submission across two reopens', async () => {
    const stub = seed();
    await reopenAndResubmit(stub);
    const third = done({
      unlocked: false,
      unlockedAt: T + 40,
      submittedAt: T + 50,
      answers: [{ questionId: 'q1', answer: 'A' }],
    });
    const reopenedAgain = { ...reopened, unlockedAt: T + 40 };
    await apply(stub, write(resubmitted, reopenedAgain, T + 40));
    await apply(stub, write(reopenedAgain, third, T + 50));
    const earlier = stub.get(`${RESPONSE}/attempts/1`)?.earlierSubmissions;
    expect(
      (earlier as { submittedAt: number }[]).map((e) => e.submittedAt)
    ).toEqual([T, T + 20]);
  });
  it('keeps the first submission when a later grading write is handled first', async () => {
    const stub = seed();
    await apply(stub, write(undefined, first));
    await apply(stub, write(first, reopened, T + 5));
    const graded = { ...resubmitted, grading: { q1: { points: 1 } } };
    await apply(stub, write(resubmitted, graded, T + 30));
    expect(stub.get(`${RESPONSE}/attempts/1`)?.earlierSubmissions).toEqual([
      expect.objectContaining({ submittedAt: T, grading }),
    ]);
  });

  it('keeps a first submission stamped with a Firestore Timestamp', async () => {
    const stub = seed();
    const stamp = { seconds: T / 1000, nanoseconds: 0 };
    const stamped = done({ grading, submittedAt: stamp });
    await apply(stub, write(undefined, stamped));
    await apply(stub, write(stamped, reopened, T + 5));
    await apply(stub, write(reopened, resubmitted, T + 20));
    expect(stub.get(`${RESPONSE}/attempts/1`)?.earlierSubmissions).toEqual([
      expect.objectContaining({
        submittedAt: stamp,
        answers: [{ questionId: 'q1', answer: 'A' }],
      }),
    ]);
  });

  it('adds nothing when the replaced copy has no submit time', async () => {
    const stub = seed({
      [`${RESPONSE}/attempts/1`]: {
        n: 1,
        eventAt: T,
        studentUid: 'u1',
        answers: [{ questionId: 'q1', answer: 'A' }],
      },
    });
    stub.store.set(RESPONSE, reopened);
    await apply(stub, write(reopened, resubmitted, T + 20));
    const copy = stub.get(`${RESPONSE}/attempts/1`);
    expect(copy).toMatchObject({ submittedAt: T + 20 });
    expect(copy).not.toHaveProperty('earlierSubmissions');
  });

  it('adds nothing when the resubmitted answers are unchanged', async () => {
    const stub = seed();
    await apply(stub, write(undefined, first));
    await apply(stub, write(first, reopened, T + 5));
    const same = { ...resubmitted, answers: first.answers };
    await apply(stub, write(reopened, same, T + 20));
    expect(stub.get(`${RESPONSE}/attempts/1`)).not.toHaveProperty(
      'earlierSubmissions'
    );
  });
});

describe('earlier submissions outside a reopen', () => {
  it('adds nothing when deleting a retake puts attempt 1 back', async () => {
    const stub = seed();
    const first = done({ grading: { q1: { points: 2 } } });
    await apply(stub, write(undefined, first));
    const retake = reset({ status: 'in-progress', unlockedAt: T + 300 });
    await apply(stub, write(first, retake, T + 100));
    const open: Record<string, unknown> = {
      ...stub.get(`${RESPONSE}/attempts/1`),
      eventAt: T + 500,
    };
    delete open.closed;
    stub.store.set(`${RESPONSE}/attempts/1`, open);
    const restored = {
      ...first,
      unlocked: false,
      unlockedAt: T + 300,
      turnIn: { at: T + 500, claimed: null },
    };
    await apply(stub, write(retake, restored, T + 500));
    expect(stub.get(`${RESPONSE}/attempts/1`)).not.toHaveProperty(
      'earlierSubmissions'
    );
  });

  it('adds nothing when a paper sheet is scanned again', async () => {
    const stub = seed();
    const scan = done({ paperBatchId: 'b1' });
    await apply(stub, write(undefined, scan));
    const rescan = done({
      paperBatchId: 'b2',
      submittedAt: T + 100,
      answers: [{ questionId: 'q1', answer: 'B' }],
    });
    await apply(stub, write(scan, rescan, T + 100));
    const copy = stub.get(`${RESPONSE}/attempts/1`);
    expect(copy).toMatchObject({ submittedAt: T + 100, paperBatchId: 'b2' });
    expect(copy).not.toHaveProperty('earlierSubmissions');
  });
});

describe('withinCopyBudget', () => {
  it('counts multibyte text in UTF-8 bytes', () => {
    const wide = (chars: number) => '漢'.repeat(chars);
    const copy = { n: 1, answers: [{ answer: wide(200_000) }] };
    const earlier = [
      { n: 1, answers: [{ answer: wide(50_000) }] },
      { n: 1, answers: [{ answer: wide(50_000) }] },
    ];
    expect(JSON.stringify([copy, earlier]).length).toBeLessThan(
      COPY_BYTE_BUDGET
    );
    expect(withinCopyBudget(copy, earlier)).toEqual([earlier[1]]);
  });

  it('keeps everything under the budget', () => {
    const earlier = [{ n: 1, answers: [{ answer: 'é' }] }];
    expect(withinCopyBudget({ n: 1 }, earlier)).toEqual(earlier);
  });
});

describe('a copy that lands after the live response moved on', () => {
  const COPY = `${RESPONSE}/attempts/1`;
  const late = async (live: StubData, submitted = done()) => {
    const stub = seed({ [RESPONSE]: live });
    await applyAttemptWrite(
      stub.db as unknown as Db,
      write(reset(), submitted, T + 1)
    );
    return stub;
  };

  it('saves the submission of a response without an attempt count', async () => {
    const submitted = done({ completedAttempts: undefined });
    expect((await late(submitted, submitted)).get(COPY)?.answers).toEqual(
      done().answers
    );
    const retaking = reset({ completedAttempts: undefined });
    const stub = await late(retaking, submitted);
    await applyAttemptWrite(
      stub.db as unknown as Db,
      write(submitted, retaking, T + 2)
    );
    expect(stub.get(COPY)).toMatchObject({
      closed: true,
      answers: done().answers,
    });
  });

  it('saves a submission that was unlocked or reopened', async () => {
    const reopened = done({
      status: 'in-progress',
      completedAttempts: 0,
      submittedAt: null,
      unlocked: true,
      unlockedAt: T + 50,
    });
    expect((await late(reopened)).has(COPY)).toBe(true);
    expect((await late({ ...reopened, unlocked: false })).has(COPY)).toBe(true);
  });

  it('saves a submission while the next attempt is open', async () => {
    expect((await late(reset())).has(COPY)).toBe(true);
  });
});

describe('blank retakes', () => {
  const graded = { q1: { pointsAwarded: 2 } };
  const abandoned = [
    {
      questionId: 'q1',
      answer: '',
      status: 'submitted',
      unresponded: 'abandoned',
    },
  ];
  async function retaken() {
    const stub = seed();
    const first = done({ grading: graded });
    await apply(stub, write(undefined, first));
    await apply(stub, write(first, reset(), T + 1));
    return stub;
  }

  it('puts attempt 1 back when the end of class submits an empty retake', async () => {
    const stub = await retaken();
    const blank = done({
      submittedAt: T + 100,
      answers: abandoned,
      autoSubmitted: true,
    });
    await apply(stub, write(reset(), blank, T + 100));
    expect(stub.get(RESPONSE)).toMatchObject({
      status: 'completed',
      completedAttempts: 1,
      submittedAt: T,
      answers: [{ questionId: 'q1', answer: 'A' }],
      grading: graded,
      score: null,
      autoSubmitted: DELETE,
      unlocked: false,
      supportRun: DELETE,
    });
    expect(stub.get(RESPONSE)?.discardedAttempts ?? 0).toBe(0);
    expect(stub.get(`${RESPONSE}/attempts/1`)).toMatchObject({
      closed: DELETE,
      eventAt: T + 101,
    });
    expect(stub.has(`${RESPONSE}/attempts/2`)).toBe(false);
    expect(stub.get(SCORES)?.attempts).toEqual([
      { n: 1, at: T, points: 2, max: 2, state: 'scored' },
    ]);
  });

  it('writes the restored attempt’s grade doc', async () => {
    const stub = await retaken();
    expect(stub.has(GRADE)).toBe(false);
    stub.store.set('quiz_sessions/qs1', {
      ...session,
      scoreVisibility: 'score-and-responses',
    });
    const blank = done({ submittedAt: T + 100, answers: abandoned });
    await apply(stub, write(reset(), blank, T + 100));
    expect(stub.get(GRADE)).toMatchObject({ grading: graded, attempt: 1 });
    expect(stub.get(GRADE)).not.toHaveProperty('score');
  });

  it('puts attempt 1 back when a student submits a retake with nothing answered', async () => {
    const stub = await retaken();
    const blank = done({
      completedAttempts: 2,
      submittedAt: T + 100,
      answers: [],
    });
    await apply(stub, write(reset(), blank, T + 100));
    expect(stub.get(RESPONSE)).toMatchObject({
      completedAttempts: 1,
      submittedAt: T,
      answers: [{ questionId: 'q1', answer: 'A' }],
    });
    expect(stub.has(`${RESPONSE}/attempts/2`)).toBe(false);
  });

  it('counts the dropped retake and keeps its tab exits', async () => {
    const stub = await retaken();
    const exits = [{ leftAt: T + 50, returnedAt: T + 60 }];
    const blank = done({
      completedAttempts: 2,
      submittedAt: T + 100,
      answers: [],
      tabSwitchWarnings: 3,
      tabExits: exits,
    });
    await apply(stub, write(reset(), blank, T + 100));
    expect(stub.get(RESPONSE)).toMatchObject({
      completedAttempts: 1,
      discardedAttempts: 1,
      tabSwitchWarnings: 3,
      tabExits: exits,
    });
    const restored = stub.get(RESPONSE) ?? {};
    const restart = reset({ ...restored, status: 'joined', answers: [] });
    await apply(stub, write(restored, restart, T + 200));
    const again = { ...restart, ...done({ completedAttempts: 2 }) };
    await apply(
      stub,
      write(restart, { ...again, submittedAt: T + 300, answers: [] }, T + 300)
    );
    expect(stub.get(RESPONSE)).toMatchObject({
      completedAttempts: 1,
      discardedAttempts: 2,
    });
  });

  it('keeps only the deleted attempts older than the one it puts back', async () => {
    const stub = await retaken();
    const blank = done({
      completedAttempts: 2,
      submittedAt: T + 100,
      answers: [],
      deletedAttempts: [1, 2],
    });
    await apply(stub, write(reset(), blank, T + 100));
    expect(stub.get(RESPONSE)).toMatchObject({
      completedAttempts: 1,
      deletedAttempts: [],
    });
  });

  it('writes nothing when the same blank event is delivered again after the restore', async () => {
    const stub = await retaken();
    const blank = done({ submittedAt: T + 100, answers: abandoned });
    const w = write(reset(), blank, T + 100);
    await apply(stub, w);
    const copy = stub.get(`${RESPONSE}/attempts/1`);
    const live = stub.get(RESPONSE);
    await applyAttemptWrite(stub.db as unknown as Db, w);
    expect(stub.get(`${RESPONSE}/attempts/1`)).toEqual(copy);
    expect(stub.get(RESPONSE)).toEqual(live);
    expect(stub.has(`${RESPONSE}/attempts/2`)).toBe(false);
  });

  it('ignores a late write on the blank attempt that lands after the restore', async () => {
    const stub = await retaken();
    const blank = done({ submittedAt: T + 100, answers: abandoned });
    await apply(stub, write(reset(), blank, T + 100));
    const copy = stub.get(`${RESPONSE}/attempts/1`);
    await applyAttemptWrite(
      stub.db as unknown as Db,
      write(
        blank,
        { ...blank, turnIn: { at: T + 100, claimed: T + 100 } },
        T + 200
      )
    );
    expect(stub.get(`${RESPONSE}/attempts/1`)).toEqual(copy);
    expect(stub.has(`${RESPONSE}/attempts/2`)).toBe(false);
  });

  it('leaves a blank attempt alone when a later write lands on it, not its Submit', async () => {
    const stub = await retaken();
    const blank = done({ submittedAt: T + 100, answers: abandoned });
    stub.store.set(RESPONSE, blank);
    await applyAttemptWrite(
      stub.db as unknown as Db,
      write(blank, { ...blank, grading: { q1: { pointsAwarded: 0 } } }, T + 200)
    );
    expect(stub.get(RESPONSE)?.submittedAt).toBe(T + 100);
  });

  it('keeps a paper retake whose written boxes still wait on their scan', async () => {
    const stub = await retaken();
    const paper = done({
      completedAttempts: 2,
      submittedAt: T + 100,
      answers: [
        {
          questionId: 'q1',
          answer: '',
          paperTranscript: { status: 'pending' },
        },
      ],
    });
    await apply(stub, write(reset(), paper, T + 100));
    expect(stub.get(RESPONSE)?.submittedAt).toBe(T + 100);
    expect(stub.has(`${RESPONSE}/attempts/2`)).toBe(true);
  });

  it('keeps a blank first attempt as attempt 1', async () => {
    const stub = seed();
    const blank = done({ answers: abandoned });
    await apply(stub, write(reset({ status: 'in-progress' }), blank));
    expect(stub.get(`${RESPONSE}/attempts/1`)).toMatchObject({
      n: 1,
      answers: abandoned,
    });
    expect(stub.get(RESPONSE)?.answers).toEqual(abandoned);
  });

  it('keeps a retake that answered something', async () => {
    const stub = await retaken();
    const second = done({
      completedAttempts: 2,
      submittedAt: T + 100,
      answers: [{ questionId: 'q1', answer: 'B' }],
    });
    await apply(stub, write(reset(), second, T + 100));
    expect(stub.get(RESPONSE)?.answers).toEqual([
      { questionId: 'q1', answer: 'B' },
    ]);
    expect(stub.get(`${RESPONSE}/attempts/2`)).toMatchObject({ n: 2 });
  });
});

describe('applyAttemptGradeWrite', () => {
  const COPY = `${RESPONSE}/attempts/1`;

  it('rescores an earlier attempt when the teacher grades its copy', async () => {
    const stub = seed();
    const first = done({ answers: [{ questionId: 'q1', answer: 'B' }] });
    await apply(stub, write(undefined, first));
    await apply(stub, write(first, reset(), T + 1));
    const before = stub.get(COPY);
    expect(before?.closed).toBe(true);
    const after = { ...before, grading: { q1: { points: 2 } } };
    stub.store.set(COPY, after);
    await applyAttemptGradeWrite(stub.db as unknown as Db, {
      sessionId: 'qs1',
      responseKey: 'u1',
      n: 1,
      before,
      after,
    });
    expect(stub.get(SCORES)?.attempts).toHaveLength(1);
  });

  it("keeps the teacher's choose-N pick when grading an earlier attempt", async () => {
    const mc = (id: string) => ({
      id,
      type: 'MC',
      text: id,
      correctAnswer: 'A',
      incorrectAnswers: ['B'],
      points: 2,
    });
    const stub = makeStubFirestore({
      'quiz_sessions/qs1': {
        ...session,
        publicQuestions: ['q1', 'q2', 'q3'].map((id) => ({
          id,
          type: 'MC',
          text: id,
          choices: ['A', 'B'],
        })),
        sections: [
          { id: 's1', chooseCount: 2, questionIds: ['q1', 'q2', 'q3'] },
        ],
      },
      'users/t1/quiz_assignments/qs1': { questionSnapshot: [] },
      'users/t1/quiz_assignments/qs1/key/answers': {
        questions: ['q1', 'q2', 'q3'].map(mc),
      },
    });
    const first = done({
      answers: [
        { questionId: 'q1', answer: 'B' },
        { questionId: 'q2', answer: 'A' },
        { questionId: 'q3', answer: 'A' },
      ],
      countedChoices: { attempt: 1, bySection: { s1: ['q2', 'q3'] } },
    });
    await apply(stub, write(undefined, first));
    await apply(stub, write(first, reset(), T + 1));
    const before = stub.get(COPY);
    const after = { ...before, grading: { q2: { points: 2 } } };
    stub.store.set(COPY, after);
    await applyAttemptGradeWrite(stub.db as unknown as Db, {
      sessionId: 'qs1',
      responseKey: 'u1',
      n: 1,
      before,
      after,
    });
    const attempts = stub.get(SCORES)?.attempts as {
      points: number;
      max: number;
    }[];
    expect(attempts[0]).toMatchObject({ points: 4, max: 4 });
  });

  it.each([
    ['the same questions', {}, 'teacher', 70],
    [
      'an added question',
      { w2: { from: [5], to: 5, added: true } },
      'teacher',
      80,
    ],
    ['a removed question', { gone: { from: [1], to: 1 } }, 'teacher', 80],
    [
      'an added question, graded by hand since',
      { w2: { from: [5], to: 5, added: true } },
      'later',
      47,
    ],
  ])(
    'scores a copy whose grade a points sync scaled, with %s',
    async (name, changed, gradedBy, expected) => {
      const written = (id: string, points: number) => ({
        id,
        type: 'free-response',
        text: id,
        points,
      });
      const added = 'w2' in changed;
      const before = {
        n: 1,
        closed: true,
        studentUid: 'u1',
        submittedAt: T,
        score: 80,
        answers: [{ questionId: 'w1', answer: 'Because' }],
        grading: {
          w1: {
            pointsAwarded: 3.2,
            pointsMax: 4,
            gradedBy: 'teacher',
            gradedAt: 1,
          },
        },
      };
      const after = {
        ...before,
        grading: {
          w1: { pointsAwarded: 7, pointsMax: 10, gradedBy, gradedAt: 1 },
        },
      };
      const stub = makeStubFirestore({
        'quiz_sessions/qs1': {
          ...session,
          publicQuestions: [
            written('w1', 10),
            ...(added ? [written('w2', 5)] : []),
          ],
        },
        'users/t1/quiz_assignments/qs1': {
          questionSnapshot: [],
          syncedPoints: { w1: { from: [4, 10], to: 10 }, ...changed },
        },
        [RESPONSE]: reset(),
        [COPY]: after,
      });
      await applyAttemptGradeWrite(stub.db as unknown as Db, {
        sessionId: 'qs1',
        responseKey: 'u1',
        n: 1,
        before,
        after,
      });
      expect([name, stub.get(COPY)?.score]).toEqual([name, expected]);
    }
  );

  const ROW = 'grade_index/quiz__qs1__u1';
  const ROW_ATTEMPTS = [
    { n: 1, at: T, points: 0, max: 2, state: 'awaiting-grade' },
  ];
  const rescoreEarlierAttempt = async (
    indexOn: boolean,
    kind?: string,
    rowPath = ROW
  ) => {
    __resetGradeIndexEnabledCache();
    const stub = seed({
      'admin_settings/gradebook_index': { enabled: indexOn },
      [rowPath]: { attempts: ROW_ATTEMPTS, ...(kind ? { kind } : {}) },
    });
    const first = done({ answers: [{ questionId: 'q1', answer: 'B' }] });
    await apply(stub, write(undefined, first));
    await apply(stub, write(first, reset(), T + 1));
    const before = stub.get(COPY);
    const after = { ...before, grading: { q1: { points: 2 } } };
    stub.store.set(COPY, after);
    await applyAttemptGradeWrite(stub.db as unknown as Db, {
      sessionId: 'qs1',
      responseKey: 'u1',
      n: 1,
      before,
      after,
    });
    return stub;
  };

  it('rescores the Gradebook row’s copy of an earlier attempt too', async () => {
    const stub = await rescoreEarlierAttempt(true);
    expect(stub.get(ROW)?.attempts).toEqual(stub.get(SCORES)?.attempts);
    expect(stub.get('grade_index_sessions/quiz__qs1')).toMatchObject({
      kind: 'quiz',
    });
  });

  it('rescores a row still at its pre-kind id', async () => {
    const legacy = 'grade_index/qs1__u1';
    const stub = await rescoreEarlierAttempt(true, undefined, legacy);
    expect(stub.get(legacy)?.attempts).toEqual(stub.get(SCORES)?.attempts);
  });

  it("never writes quiz scores into another kind's row at the same id", async () => {
    const stub = await rescoreEarlierAttempt(true, 'projects');
    expect(stub.get(ROW)?.attempts).toEqual(ROW_ATTEMPTS);
    expect(stub.get('grade_index_sessions/quiz__qs1')).toMatchObject({
      kind: 'quiz',
    });
  });

  it('leaves the Gradebook row alone while the index is off', async () => {
    const stub = await rescoreEarlierAttempt(false);
    expect(stub.get(ROW)?.attempts).toEqual(ROW_ATTEMPTS);
    expect(stub.get('grade_index_sessions/quiz__qs1')).toBeUndefined();
  });

  it('ignores open copies and writes that leave grading alone', async () => {
    const stub = seed({
      [SCORES]: { studentUid: 'u1', attempts: [] },
    });
    const open = { n: 1, studentUid: 'u1', answers: [], grading: {} };
    await applyAttemptGradeWrite(stub.db as unknown as Db, {
      sessionId: 'qs1',
      responseKey: 'u1',
      n: 1,
      before: open,
      after: { ...open, grading: { q1: { points: 1 } } },
    });
    const closed = { ...open, closed: true };
    await applyAttemptGradeWrite(stub.db as unknown as Db, {
      sessionId: 'qs1',
      responseKey: 'u1',
      n: 1,
      before: closed,
      after: { ...closed },
    });
    expect(stub.get(SCORES)?.attempts).toEqual([]);
  });

  it('never lets a late live event overwrite a closed copy', async () => {
    const stub = seed();
    const first = done();
    await apply(stub, write(undefined, first));
    await apply(stub, write(first, reset(), T + 1));
    const graded = { ...stub.get(COPY), grading: { q1: { points: 1 } } };
    stub.store.set(COPY, graded);
    stub.store.set(RESPONSE, first);
    await applyAttemptWrite(
      stub.db as unknown as Db,
      write(done({ status: 'in-progress' }), first, T + 5)
    );
    expect(stub.get(COPY)?.grading).toEqual({ q1: { points: 1 } });
  });
});
