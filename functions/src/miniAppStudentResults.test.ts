// Unit tests for setMiniAppStudentResultsV1.
import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { delete: () => '__delete__' },
  }),
}));
vi.mock('firebase-functions/v2/https', () => {
  class FakeHttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  }
  return {
    onCall: (_opts: unknown, handler: unknown) => handler,
    HttpsError: FakeHttpsError,
  };
});
vi.mock('./functionsInit', () => ({}));
vi.mock('./classlinkShared', () => ({ ALLOWED_ORIGINS: [] }));

import { handleSetMiniAppStudentResults } from './miniAppStudentResults';
import { handlePublishMiniAppScores } from './miniAppPublish';

type Doc = Record<string, unknown>;
type Db = Parameters<typeof handleSetMiniAppStudentResults>[0];

function makeDb(docs: Record<string, Doc>) {
  const docRef = (path: string): unknown => ({
    id: path.split('/').pop(),
    path,
    get: () =>
      Promise.resolve({
        exists: docs[path] !== undefined,
        data: () => docs[path],
        ref: docRef(path),
      }),
    set: (d: Doc) => {
      docs[path] = d;
      return Promise.resolve();
    },
    delete: () => {
      delete docs[path];
      return Promise.resolve();
    },
    update: (d: Doc) => {
      const next = { ...(docs[path] ?? {}), ...d };
      for (const [k, v] of Object.entries(d))
        if (v === '__delete__') delete next[k];
      docs[path] = next;
      return Promise.resolve();
    },
    collection: (sub: string) => colRef(`${path}/${sub}`),
  });
  const colRef = (path: string) => ({
    doc: (id: string) => docRef(`${path}/${id}`),
    get: () => {
      const depth = path.split('/').length + 1;
      const hits = Object.keys(docs).filter(
        (p) => p.startsWith(`${path}/`) && p.split('/').length === depth
      );
      return Promise.resolve({
        docs: hits.map((p) => ({
          id: p.split('/').pop(),
          ref: docRef(p),
          data: () => docs[p],
        })),
      });
    },
  });
  return {
    collection: (c: string) => colRef(c),
    batch: () => {
      const ops: (() => void)[] = [];
      return {
        set: (ref: { path: string }, d: Doc) =>
          ops.push(() => (docs[ref.path] = d)),
        delete: (ref: { path: string }) =>
          ops.push(() => delete docs[ref.path]),
        commit: () => {
          ops.forEach((op) => op());
          return Promise.resolve();
        },
      };
    },
  } as unknown as Db;
}

const S = 'mini_app_sessions/s1';
const NOW = 1_000;
const teacher = { uid: 't1', studentRole: false };

const session = (extra: Doc = {}): Doc => ({
  teacherUid: 't1',
  status: 'ended',
  mode: 'submissions',
  resultsVersion: 2,
  assignmentId: 'a1',
  manifest: {
    questions: [
      { id: 'q1', type: 'mc', prompt: 'Which is larger?' },
      { id: 'q2', type: 'numeric', prompt: '3/4 of 20' },
    ],
  },
  ...extra,
});

const graded = (): Record<string, Doc> => ({
  [S]: session(),
  'users/t1/miniapp_assignments/a1': { id: 'a1' },
  [`${S}/private/key`]: {
    questions: { q1: { correct: '3/4' }, q2: { correct: 15, tolerance: 0 } },
  },
  [`${S}/submissions/p1`]: {
    studentUid: 'u1',
    attemptCount: 2,
    best: {
      score: 1,
      maxScore: 2,
      attemptNo: 1,
      gradedBy: 'server',
      items: [
        { id: 'q1', correct: true, by: 'server' },
        { id: 'q2', correct: false, by: 'server' },
      ],
    },
  },
  [`${S}/submissions/p1/attempts/1`]: {
    items: [
      { id: 'q1', answer: '3/4', correct: true },
      { id: 'q2', answer: 12, correct: false },
    ],
    payload: { items: [] },
  },
  [`${S}/submissions/p2`]: { studentUid: 'u2', payload: { completed: true } },
});

describe('setMiniAppStudentResultsV1', () => {
  const run = (docs: Record<string, Doc>, input: Doc, caller = teacher) =>
    handleSetMiniAppStudentResults(
      makeDb(docs),
      caller,
      { sessionId: 's1', ...input },
      NOW
    );

  it('shows one student their own copy at the picked level with an end date', async () => {
    const docs = graded();
    const out = await run(docs, {
      keys: ['p1', 'missing'],
      action: 'show',
      visibility: 'score-only',
      expiresAt: 5_000,
    });
    expect(out).toEqual({ responsesUpdated: 1, skipped: 1 });
    expect(docs[`${S}/publishedOverride/p1`]).toEqual({
      studentUid: 'u1',
      visibility: 'score-only',
      publishedAt: NOW,
      score: 1,
      maxScore: 2,
      gradedBy: 'server',
      correctCount: 1,
      gradedCount: 2,
      expiresAt: 5_000,
    });
    expect(docs[`${S}/submissions/p1`].resultsOverride).toEqual({
      mode: 'shown',
      visibility: 'score-only',
      publishedAt: NOW,
      expiresAt: 5_000,
    });
    expect(docs[`${S}/published/p1`]).toBeUndefined();
    expect(docs[S].studentResultsShown).toBe(true);
  });

  it('hides a student from the class copy, and a class publish keeps them hidden', async () => {
    const docs = graded();
    docs[S] = session({ scoreVisibility: 'score-only' });
    docs[`${S}/published/p1`] = { studentUid: 'u1' };
    docs[`${S}/publishedOverride/p1`] = { studentUid: 'u1' };
    await run(docs, { keys: ['p1'], action: 'hide' });
    expect(docs[`${S}/published/p1`]).toBeUndefined();
    expect(docs[`${S}/publishedOverride/p1`]).toBeUndefined();
    expect(docs[`${S}/submissions/p1`].resultsOverride).toEqual({
      mode: 'hidden',
      publishedAt: NOW,
    });
    await handlePublishMiniAppScores(
      makeDb(docs),
      teacher,
      { sessionId: 's1', visibility: 'score-and-responses' },
      NOW
    );
    expect(docs[`${S}/published/p1`]).toBeUndefined();
  });

  it('returns a student to the class level', async () => {
    const docs = graded();
    docs[S] = session({ scoreVisibility: 'score-only' });
    docs[`${S}/submissions/p1`] = {
      ...docs[`${S}/submissions/p1`],
      resultsOverride: { mode: 'hidden', publishedAt: 1 },
    };
    await run(docs, { keys: ['p1'], action: 'clear' });
    expect(docs[`${S}/submissions/p1`].resultsOverride).toBeUndefined();
    expect(docs[`${S}/published/p1`]).toMatchObject({
      studentUid: 'u1',
      visibility: 'score-only',
    });
  });

  it('refuses other teachers, students, live assignments and bad input', async () => {
    await expect(
      run(
        graded(),
        { keys: ['p1'], action: 'hide' },
        {
          uid: 'other',
          studentRole: false,
        }
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      run(
        graded(),
        { keys: ['p1'], action: 'hide' },
        {
          uid: 't1',
          studentRole: true,
        }
      )
    ).rejects.toMatchObject({ code: 'unauthenticated' });
    const live = graded();
    live[S] = session({ status: 'active' });
    await expect(
      run(live, { keys: ['p1'], action: 'hide' })
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    await expect(
      run(graded(), { keys: ['a/b'], action: 'hide' })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(
      run(graded(), { keys: ['p1'], action: 'show', visibility: 'none' })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});
