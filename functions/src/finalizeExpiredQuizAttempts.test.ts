import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    Timestamp: { fromMillis: (ms: number) => ({ toMillis: () => ms }) },
    FieldPath: { documentId: () => '__name__' },
  }),
}));
vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_o: unknown, h: () => Promise<void>) => h,
}));
vi.mock('./quizSessionContent', () => ({
  withQuizSessionContent: (_ref: unknown, s: unknown) => Promise.resolve(s),
  isPeriodFrozen: () => false,
}));
vi.mock('./quizFinalize', () => ({
  sessionQuestionIds: () => [],
  buildQuizFinalizeUpdate: () => ({ status: 'completed' }),
}));

import { runFinalizeExpiredQuizAttempts } from './finalizeExpiredQuizAttempts';

const NOW = 1_700_000_000_000;
const MIN = 60_000;
const ts = (ms: number) => ({ toMillis: () => ms });

function makeDb(
  session: Record<string, unknown>,
  responses: Record<string, Record<string, unknown>>
) {
  const updates: Record<string, Record<string, unknown>> = {};
  const sessionRef = {
    id: 's1',
    get: () => Promise.resolve({ exists: true, data: () => session }),
  };
  const snaps = Object.entries(responses).map(([id, data]) => ({
    id,
    data: () => data,
    ref: {
      id,
      path: `quiz_sessions/s1/responses/${id}`,
      parent: { parent: sessionRef },
    },
  }));
  const wheres: unknown[][] = [];
  const query = {
    where: (...args: unknown[]) => {
      wheres.push(args);
      return query;
    },
    orderBy: () => query,
    limit: () => query,
    startAfter: () => query,
    get: () => Promise.resolve({ docs: snaps, size: snaps.length }),
  };
  const db = {
    collectionGroup: () => query,
    runTransaction: async (
      fn: (tx: unknown) => Promise<boolean>
    ): Promise<boolean> =>
      fn({
        get: (ref: { id: string }) =>
          Promise.resolve({ data: () => responses[ref.id] }),
        update: (ref: { id: string }, d: Record<string, unknown>) => {
          updates[ref.id] = d;
        },
      }),
  };
  return { db, updates, wheres };
}

describe('runFinalizeExpiredQuizAttempts', () => {
  const session = {
    sessionMode: 'student',
    timeLimitMinutes: 10,
    status: 'active',
  };

  it('bounds the scan below so skipped old attempts cannot fill the read window', async () => {
    const { db, wheres } = makeDb(session, {});
    await runFinalizeExpiredQuizAttempts(db as never, NOW);
    const floor = wheres.find(
      ([f, op]) => f === 'attemptStartedAt' && op === '>'
    );
    const at = (floor?.[2] as { toMillis: () => number }).toMillis();
    expect(at).toBeGreaterThan(NOW - 3 * 24 * 60 * MIN);
    expect(at).toBeLessThan(NOW - 8 * 60 * MIN);
  });

  it('turns in an attempt past its limit as time up, and leaves a running one', async () => {
    const { db, updates } = makeDb(session, {
      late: { status: 'in-progress', attemptStartedAt: ts(NOW - 20 * MIN) },
      running: { status: 'in-progress', attemptStartedAt: ts(NOW - 5 * MIN) },
    });
    const res = await runFinalizeExpiredQuizAttempts(db as never, NOW);
    expect(res.finalized).toBe(1);
    expect(updates.late).toMatchObject({
      status: 'completed',
      timeUp: true,
      autoSubmitted: true,
    });
    expect(updates.running).toBeUndefined();
  });

  it('turns in an expired attempt even when the student set partHeld', async () => {
    const { db, updates } = makeDb(session, {
      held: {
        status: 'in-progress',
        partHeld: true,
        attemptStartedAt: ts(NOW - 20 * MIN),
      },
    });
    const res = await runFinalizeExpiredQuizAttempts(db as never, NOW);
    expect(res.finalized).toBe(1);
    expect(updates.held).toMatchObject({ status: 'completed', timeUp: true });
  });

  it('pages past a full page of skipped attempts to reach a new expiry, and keeps the floor in the query', async () => {
    const pausedRef = {
      id: 'paused',
      get: () =>
        Promise.resolve({
          exists: true,
          data: () => ({ ...session, status: 'paused' }),
        }),
    };
    const liveRef = {
      id: 's1',
      get: () => Promise.resolve({ exists: true, data: () => session }),
    };
    const snap = (id: string, startedAt: number, parent: unknown) => ({
      id,
      data: () => ({
        status: 'in-progress',
        attemptStartedAt: ts(startedAt),
      }),
      ref: {
        id,
        path: `quiz_sessions/${(parent as { id: string }).id}/responses/${id}`,
        parent: { parent },
      },
    });
    // 600 attempts in a paused session sort ahead of the one that just expired.
    const all = [
      ...Array.from({ length: 600 }, (_, i) =>
        snap(`p${i}`, NOW - 300 * MIN + i, pausedRef)
      ),
      snap('late', NOW - 20 * MIN, liveRef),
    ];
    const updates: Record<string, Record<string, unknown>> = {};
    const floors: number[] = [];
    const query = (from: number) => {
      const q = {
        where: (f: string, op: string, v: { toMillis: () => number }) => {
          if (f === 'attemptStartedAt' && op === '>') floors.push(v.toMillis());
          return q;
        },
        orderBy: () => q,
        limit: () => q,
        startAfter: (d: { id: string }) =>
          query(all.findIndex((s) => s.id === d.id) + 1),
        get: () => {
          const docs = all.slice(from, from + 500);
          return Promise.resolve({ docs, size: docs.length });
        },
      };
      return q;
    };
    const db = {
      collectionGroup: () => query(0),
      runTransaction: async (fn: (tx: unknown) => Promise<boolean>) =>
        fn({
          get: (ref: { id: string }) =>
            Promise.resolve({
              data: () => all.find((s) => s.id === ref.id)?.data(),
            }),
          update: (ref: { id: string }, d: Record<string, unknown>) => {
            updates[ref.id] = d;
          },
        }),
    };
    const res = await runFinalizeExpiredQuizAttempts(db as never, NOW);
    expect(res.candidates).toBe(601);
    expect(Object.keys(updates)).toEqual(['late']);
    expect(floors.length).toBeGreaterThan(0);
    for (const f of floors) expect(f).toBeGreaterThan(NOW - 3 * 24 * 60 * MIN);
  });

  it('reaches a quiz attempt behind more than one read budget of other kinds', async () => {
    const quizRef = {
      id: 's1',
      get: () => Promise.resolve({ exists: true, data: () => session }),
    };
    const snap = (
      id: string,
      startedAt: number,
      path: string,
      parent: unknown
    ) => ({
      id,
      data: () => ({ status: 'in-progress', attemptStartedAt: ts(startedAt) }),
      ref: { id, path, parent: { parent } },
    });
    // 5,100 flashcard attempts sort ahead of the one quiz attempt that expired.
    const all = [
      ...Array.from({ length: 5100 }, (_, i) =>
        snap(
          `f${i}`,
          NOW - 300 * MIN + i,
          `flashcard_sessions/x/responses/f${i}`,
          null
        )
      ),
      snap('late', NOW - 20 * MIN, 'quiz_sessions/s1/responses/late', quizRef),
    ];
    const updates: Record<string, Record<string, unknown>> = {};
    const query = (from: number) => {
      const q = {
        where: () => q,
        orderBy: () => q,
        limit: () => q,
        startAfter: (d: { id: string }) =>
          query(all.findIndex((s) => s.id === d.id) + 1),
        get: () => {
          const docs = all.slice(from, from + 500);
          return Promise.resolve({ docs, size: docs.length });
        },
      };
      return q;
    };
    const db = {
      collectionGroup: () => query(0),
      runTransaction: async (fn: (tx: unknown) => Promise<boolean>) =>
        fn({
          get: (ref: { id: string }) =>
            Promise.resolve({
              data: () => all.find((s) => s.id === ref.id)?.data(),
            }),
          update: (ref: { id: string }, d: Record<string, unknown>) => {
            updates[ref.id] = d;
          },
        }),
    };
    const res = await runFinalizeExpiredQuizAttempts(db as never, NOW);
    expect(res.candidates).toBe(1);
    expect(Object.keys(updates)).toEqual(['late']);
  });

  describe('scan cursor', () => {
    const quizRef = {
      id: 's1',
      get: () => Promise.resolve({ exists: true, data: () => session }),
    };
    const snap = (
      id: string,
      startedAt: number,
      path: string,
      parent: unknown
    ) => ({
      id,
      data: () => ({ status: 'in-progress', attemptStartedAt: ts(startedAt) }),
      ref: { id, path, parent: { parent } },
    });
    // 10,100 other-kind attempts sort ahead of the one quiz attempt that expired.
    const build = () => [
      ...Array.from({ length: 10_100 }, (_, i) =>
        snap(
          `f${i}`,
          NOW - 300 * MIN + i,
          `flashcard_sessions/x/responses/f${i}`,
          null
        )
      ),
      snap('late', NOW - 20 * MIN, 'quiz_sessions/s1/responses/late', quizRef),
    ];
    function makeStateDb(
      all: ReturnType<typeof build>,
      initial?: Record<string, unknown>,
      badCursor = false
    ) {
      let state: Record<string, unknown> | undefined = initial;
      const updates: string[] = [];
      const starts: number[] = [];
      const query = (from: number) => {
        const q = {
          where: () => q,
          orderBy: () => q,
          limit: () => q,
          startAfter: (d: unknown, ref?: { path: string }) => {
            if (badCursor && ref) throw new Error('Too many cursor values');
            const path = ref
              ? ref.path
              : (d as { ref: { path: string } }).ref.path;
            return query(all.findIndex((s) => s.ref.path === path) + 1);
          },
          get: () => {
            if (from === 0 || starts.length === 0) starts.push(from);
            const docs = all.slice(from, from + 500);
            return Promise.resolve({ docs, size: docs.length });
          },
        };
        return q;
      };
      const db = {
        collectionGroup: () => query(0),
        doc: (path: string) => ({ path }),
        collection: () => ({
          doc: () => ({
            get: () => Promise.resolve({ exists: !!state, data: () => state }),
            set: (v: Record<string, unknown>) => {
              state = v;
              return Promise.resolve();
            },
            delete: () => {
              state = undefined;
              return Promise.resolve();
            },
          }),
        }),
        runTransaction: async (fn: (tx: unknown) => Promise<boolean>) =>
          fn({
            get: (ref: { id: string }) =>
              Promise.resolve({
                data: () => all.find((s) => s.id === ref.id)?.data(),
              }),
            update: (ref: { id: string }) => {
              updates.push(ref.id);
            },
          }),
      };
      return { db, updates, starts, getState: () => state };
    }

    it('saves where a budget-bound scan stopped and resumes there to reach the quiz attempt', async () => {
      const all = build();
      const { db, updates, getState } = makeStateDb(all);
      const first = await runFinalizeExpiredQuizAttempts(db as never, NOW);
      expect(first.candidates).toBe(0);
      expect(getState()).toEqual({
        atMs: NOW - 300 * MIN + 9_999,
        path: 'flashcard_sessions/x/responses/f9999',
      });
      const second = await runFinalizeExpiredQuizAttempts(db as never, NOW);
      expect(second.candidates).toBe(1);
      expect(updates).toEqual(['late']);
    });

    it('clears the cursor once the scan reaches the end, so the next run starts over', async () => {
      const all = build();
      const { db, starts, getState } = makeStateDb(all);
      await runFinalizeExpiredQuizAttempts(db as never, NOW);
      await runFinalizeExpiredQuizAttempts(db as never, NOW);
      expect(getState()).toBeUndefined();
      await runFinalizeExpiredQuizAttempts(db as never, NOW);
      expect(starts.at(-1)).toBe(0);
    });

    it('scans fresh and clears the cursor when the cursor query throws', async () => {
      const all = build();
      const { db, getState } = makeStateDb(
        all,
        {
          atMs: NOW - 300 * MIN + 5,
          path: 'flashcard_sessions/x/responses/f5',
        },
        true
      );
      const res = await runFinalizeExpiredQuizAttempts(db as never, NOW);
      expect(res.candidates).toBe(0);
      // The fresh scan stopped at its budget, so the cursor is replaced with a good one.
      expect(getState()).toMatchObject({
        path: 'flashcard_sessions/x/responses/f9999',
      });
    });

    it('keeps the cursor at the last doc handled when the finalize cap stops the run', async () => {
      const quiz = Array.from({ length: 450 }, (_, i) =>
        snap(
          `q${i}`,
          NOW - 300 * MIN + i,
          `quiz_sessions/s1/responses/q${i}`,
          quizRef
        )
      );
      const { db, updates, getState } = makeStateDb(quiz);
      const res = await runFinalizeExpiredQuizAttempts(db as never, NOW);
      expect(res.finalized).toBe(400);
      expect(updates).toHaveLength(400);
      expect(getState()).toEqual({
        atMs: NOW - 300 * MIN + 399,
        path: 'quiz_sessions/s1/responses/q399',
      });
    });

    it('ignores a cursor that has passed the scan window', async () => {
      const all = build();
      const { db, starts } = makeStateDb(all, {
        atMs: NOW - 1000,
        path: 'flashcard_sessions/x/responses/f5',
      });
      await runFinalizeExpiredQuizAttempts(db as never, NOW);
      expect(starts[0]).toBe(0);
    });

    it('ignores a cursor older than the lookback window', async () => {
      const all = build();
      const { db, starts } = makeStateDb(all, {
        atMs: NOW - 30 * 24 * 60 * MIN,
        path: 'flashcard_sessions/x/responses/f5',
      });
      await runFinalizeExpiredQuizAttempts(db as never, NOW);
      expect(starts[0]).toBe(0);
    });
  });

  it('skips a paused session', async () => {
    const { db, updates } = makeDb(
      { ...session, status: 'paused' },
      { late: { status: 'in-progress', attemptStartedAt: ts(NOW - 20 * MIN) } }
    );
    await runFinalizeExpiredQuizAttempts(db as never, NOW);
    expect(updates).toEqual({});
  });
});
