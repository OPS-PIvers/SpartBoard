import { describe, expect, it, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { delete: () => 'DELETE' },
  }),
}));

import { finalizeEndedHeldQuizzes } from './finalizeEndedHeldQuiz';
import { TURN_IN_OPEN_AT } from './endHeldRuns';

type Doc = Record<string, unknown>;
const NOW = 10_000_000;

function stubDb(docs: Map<string, Doc>) {
  const ref = (path: string) => ({
    path,
    update: (patch: Doc) => {
      const next = { ...(docs.get(path) ?? {}) };
      for (const [k, v] of Object.entries(patch)) {
        if (v === 'DELETE') delete next[k];
        else next[k] = v;
      }
      docs.set(path, next);
      return Promise.resolve();
    },
    collection: (name: string) => coll(`${path}/${name}`),
  });
  const snap = (path: string) => ({
    ref: ref(path),
    data: () => docs.get(path),
  });
  const coll = (base: string) => {
    const rows = (pred: (d: Doc) => boolean) =>
      [...docs.keys()]
        .filter(
          (p) =>
            p.startsWith(`${base}/`) &&
            !p.slice(base.length + 1).includes('/') &&
            pred(docs.get(p) ?? {})
        )
        .map(snap);
    const q = (pred: (d: Doc) => boolean) => ({
      where: (f: string, op: string, v: unknown) =>
        q(
          (d) =>
            pred(d) &&
            (op === 'in'
              ? (v as unknown[]).includes(d[f])
              : typeof d[f] === 'number' && d[f] <= (v as number))
        ),
      limit: () => q(pred),
      startAfter: () => q(pred),
      get: () => {
        const docsOut = rows(pred);
        return Promise.resolve({ docs: docsOut, size: docsOut.length });
      },
    });
    return q(() => true);
  };
  return {
    collection: coll,
    runTransaction: <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        get: (r: { path: string }) =>
          Promise.resolve({ data: () => docs.get(r.path) }),
        update: (r: { path: string }, patch: Doc) => {
          docs.set(r.path, { ...(docs.get(r.path) ?? {}), ...patch });
        },
      }),
  };
}

const session = (over: Doc = {}): Doc => ({
  status: 'ended',
  [TURN_IN_OPEN_AT]: NOW - 1,
  publicQuestions: [{ id: 'q1' }],
  ...over,
});

describe('finalizeEndedHeldQuizzes', () => {
  it('turns in a student who started on a pass and never submitted', async () => {
    const docs = new Map<string, Doc>([
      ['quiz_sessions/s1', session()],
      [
        'quiz_sessions/s1/responses/u1',
        {
          status: 'in-progress',
          answers: [{ questionId: 'q1', answer: 'a', status: 'draft' }],
        },
      ],
      ['quiz_sessions/s1/responses/u2', { status: 'completed' }],
    ]);
    const out = await finalizeEndedHeldQuizzes(stubDb(docs) as never, NOW);
    expect(out).toMatchObject({ sessions: 1, finalized: 1, failed: 0 });
    const r = docs.get('quiz_sessions/s1/responses/u1');
    expect(r?.status).toBe('completed');
    expect(r?.autoSubmitted).toBe(true);
    expect(
      docs.get('quiz_sessions/s1/responses/u2')?.autoSubmitted
    ).toBeUndefined();
    expect(docs.get('quiz_sessions/s1')?.[TURN_IN_OPEN_AT]).toBeUndefined();
  });

  it('waits out the write grace', async () => {
    const docs = new Map<string, Doc>([
      ['quiz_sessions/s1', session({ [TURN_IN_OPEN_AT]: NOW + 5 })],
      ['quiz_sessions/s1/responses/u1', { status: 'in-progress' }],
    ]);
    expect(
      await finalizeEndedHeldQuizzes(stubDb(docs) as never, NOW)
    ).toMatchObject({
      sessions: 0,
    });
    expect(docs.get('quiz_sessions/s1/responses/u1')?.status).toBe(
      'in-progress'
    );
  });

  it('leaves work alone when the teacher reopened the run, and clears the mark', async () => {
    const docs = new Map<string, Doc>([
      ['quiz_sessions/s1', session({ status: 'active' })],
      ['quiz_sessions/s1/responses/u1', { status: 'in-progress' }],
    ]);
    await finalizeEndedHeldQuizzes(stubDb(docs) as never, NOW);
    expect(docs.get('quiz_sessions/s1/responses/u1')?.status).toBe(
      'in-progress'
    );
    expect(docs.get('quiz_sessions/s1')?.[TURN_IN_OPEN_AT]).toBeUndefined();
  });

  it('keeps a scanned written-answers row the student never opened', async () => {
    const docs = new Map<string, Doc>([
      ['quiz_sessions/s1', session()],
      [
        'quiz_sessions/s1/responses/u1',
        { status: 'joined', paperWrittenBatchId: 'b1' },
      ],
    ]);
    await finalizeEndedHeldQuizzes(stubDb(docs) as never, NOW);
    expect(docs.get('quiz_sessions/s1/responses/u1')?.status).toBe('joined');
  });
});
