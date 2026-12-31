import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { serverTimestamp: vi.fn(), delete: vi.fn() },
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
vi.mock('firebase-functions/params', () => ({
  defineSecret: (name: string) => ({ value: () => `secret:${name}` }),
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

import { handleDeleteMiniAppAttempt } from './deleteMiniAppAttempt';
import type { DeleteAttemptCaller } from './attemptDeleteAccess';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

type Db = Parameters<typeof handleDeleteMiniAppAttempt>[0];

const T = 1_700_000_000_000;
const SESSION = 'mini_app_sessions/s1';
const SUMMARY = `${SESSION}/submissions/p1`;
const RECEIPT = `${SESSION}/receipts/p1`;
const PUBLISHED = `${SESSION}/published/p1`;
const OVERRIDE = `${SESSION}/publishedOverride/p1`;
const ATTEMPT = (n: number) => `${SUMMARY}/attempts/${n}`;

const teacher: DeleteAttemptCaller = {
  uid: 't1',
  email: 't1@example.com',
  emailVerified: true,
  anonymous: false,
  studentRole: false,
};

const attemptDoc = (n: number, score: number): StubData => ({
  attemptNo: n,
  submittedAt: T + n,
  studentUid: 'u1',
  kind: 'result',
  payload: { items: [{ id: 'q1', answer: `a${n}` }] },
  items: [
    {
      id: 'q1',
      answer: `a${n}`,
      correct: score > 0,
      points: 4,
      earned: score,
      gradedBy: 'server',
    },
  ],
  score,
  maxScore: 4,
  gradedBy: 'server',
});

const bestDoc = (n: number, score: number) => ({
  attemptNo: n,
  score,
  maxScore: 4,
  gradedBy: 'server',
  items: [{ id: 'q1', correct: score > 0, by: 'server' }],
});

function seed(
  scores: number[],
  best: number,
  extra: Record<string, StubData> = {}
) {
  const last = scores.length;
  return makeStubFirestore({
    [SESSION]: {
      teacherUid: 't1',
      resultsVersion: 2,
      manifest: { questions: [{ id: 'q1', type: 'mc', prompt: 'Pick' }] },
    },
    [SUMMARY]: {
      studentUid: 'u1',
      submittedAt: T + last,
      lastSubmittedAt: T + last,
      payload: { items: [{ id: 'q1', answer: `a${last}` }] },
      attemptCount: last,
      best: bestDoc(best, scores[best - 1]),
      resultsOverride: { mode: 'hidden', publishedAt: T },
    },
    ...Object.fromEntries(
      scores.map((s, i) => [ATTEMPT(i + 1), attemptDoc(i + 1, s)])
    ),
    ...extra,
  });
}

const call = (
  stub: ReturnType<typeof seed>,
  attempt: unknown,
  caller: DeleteAttemptCaller | null = teacher
) =>
  handleDeleteMiniAppAttempt(stub.db as unknown as Db, caller, {
    sessionId: 's1',
    responseKey: 'p1',
    attempt,
  });

const read = async (stub: ReturnType<typeof seed>, path: string) =>
  (await stub.db.doc(path).get()).data();

describe('handleDeleteMiniAppAttempt', () => {
  it('deleting the latest attempt brings back the one before it', async () => {
    const stub = seed([2, 4], 2, {
      [RECEIPT]: { studentUid: 'u1', submittedAt: T + 2, attemptCount: 2 },
    });
    await expect(call(stub, 2)).resolves.toEqual({ current: 1 });
    expect(stub.has(ATTEMPT(2))).toBe(false);
    expect(stub.has(ATTEMPT(1))).toBe(true);
    expect(await read(stub, SUMMARY)).toEqual({
      studentUid: 'u1',
      submittedAt: T + 1,
      lastSubmittedAt: T + 1,
      payload: { items: [{ id: 'q1', answer: 'a1' }] },
      attemptCount: 1,
      best: bestDoc(1, 2),
      resultsOverride: { mode: 'hidden', publishedAt: T },
    });
    expect(await read(stub, RECEIPT)).toEqual({
      studentUid: 'u1',
      submittedAt: T + 1,
      attemptCount: 1,
    });
  });

  it('skips a gap left by an earlier delete and keeps a Done mark', async () => {
    const stub = seed([1, 2, 3], 3);
    await call(stub, 2);
    await stub.db
      .doc(SUMMARY)
      .update({ payload: { items: [], completed: true } });
    await expect(call(stub, 3)).resolves.toEqual({ current: 1 });
    expect(await read(stub, SUMMARY)).toMatchObject({
      attemptCount: 1,
      best: { attemptNo: 1, score: 1 },
      payload: { completed: true, items: [{ id: 'q1', answer: 'a1' }] },
    });
  });

  it('deleting an earlier best attempt picks the next best and keeps the count', async () => {
    const stub = seed([4, 1, 3], 1);
    await expect(call(stub, 1)).resolves.toEqual({ current: 3 });
    expect(await read(stub, SUMMARY)).toMatchObject({
      attemptCount: 3,
      submittedAt: T + 3,
      best: { attemptNo: 3, score: 3 },
    });
  });

  it('leaves the summary alone when the deleted attempt was not the best', async () => {
    const stub = seed([1, 4], 2);
    const before = await read(stub, SUMMARY);
    await call(stub, 1);
    expect(await read(stub, SUMMARY)).toEqual(before);
    expect(stub.has(ATTEMPT(1))).toBe(false);
  });

  it('rebuilds shown results from the attempt that now counts', async () => {
    const copy = {
      studentUid: 'u1',
      publishedAt: T + 50,
      score: 4,
      maxScore: 4,
      items: [{ id: 'q1', prompt: 'Pick', answer: 'a2', correct: true }],
    };
    const stub = seed([2, 4], 2, {
      [PUBLISHED]: { ...copy, visibility: 'score-and-responses' },
      [OVERRIDE]: { ...copy, visibility: 'score-only', expiresAt: T + 99 },
    });
    await call(stub, 2);
    expect(await read(stub, PUBLISHED)).toMatchObject({
      visibility: 'score-and-responses',
      publishedAt: T + 50,
      score: 2,
      items: [{ id: 'q1', answer: 'a1' }],
    });
    const override = await read(stub, OVERRIDE);
    expect(override).toMatchObject({ score: 2, expiresAt: T + 99 });
    expect(override).not.toHaveProperty('items');
  });

  it('does not publish anything that was not shown', async () => {
    const stub = seed([2, 4], 2);
    await call(stub, 2);
    expect(stub.has(PUBLISHED)).toBe(false);
    expect(stub.has(OVERRIDE)).toBe(false);
    expect(stub.has(RECEIPT)).toBe(false);
  });

  it('refuses the only attempt, a missing attempt and bad input', async () => {
    const one = seed([2], 1);
    await expect(call(one, 1)).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    expect(one.has(ATTEMPT(1))).toBe(true);
    await expect(call(one, 5)).rejects.toMatchObject({ code: 'not-found' });
    await expect(call(one, 0)).rejects.toMatchObject({
      code: 'invalid-argument',
    });
  });

  it('is only for the owner or a verified site super admin', async () => {
    const stub = seed([2, 4], 2, {
      'admin_settings/user_roles': { superAdmins: ['boss@example.com'] },
    });
    await expect(call(stub, 1, null)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    for (const caller of [
      { ...teacher, uid: 't2' },
      { ...teacher, studentRole: true },
      { ...teacher, anonymous: true },
      { ...teacher, uid: 'x', email: 'boss@example.com', emailVerified: false },
    ])
      await expect(call(stub, 1, caller)).rejects.toMatchObject({
        code: 'permission-denied',
      });
    expect(stub.has(ATTEMPT(1))).toBe(true);
  });
});
