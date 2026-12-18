// Unit tests for the hourly `finalizeIdleQuizAttempts` sweep.
//
// Regression coverage for the pagination-cliff bug fixed alongside
// extracting the testable `runFinalizeIdleQuizAttempts` core (mirrors
// `gcPlcOrphans.test.ts` / `expireActivityWallShares.test.ts`):
//
// The stale-response query is ordered oldest-`lastWriteAt`-first. 'paused'
// sessions are skipped indefinitely (no write ever advances their
// `lastWriteAt`), so they permanently occupy the oldest slots in that order.
// Before the fix, a single un-paginated `.limit(MAX_READ_PER_RUN).get()`
// fetched only the SAME oldest N docs every run — once the paused/skip-only
// backlog exceeded that cap, any genuinely-idle ACTIVE response sorting
// after it was pushed out of the query window on every future run and would
// NEVER be auto-finalized. The fix paginates (`startAfter` cursor) up to a
// much larger ceiling so a run can walk past an arbitrarily large skip-only
// prefix and still reach real candidates.
//
// Stub Firestore mirrors the Admin SDK surface the sweep uses:
//   db.collectionGroup('responses').where(...).where(...)
//     .orderBy('lastWriteAt').orderBy(FieldPath.documentId())
//     .limit(n).startAfter(docSnap).get()
//   db.doc('quiz_sessions/{sid}') + db.getAll(...refs)
//   db.runTransaction(tx => { tx.get(ref); tx.update(ref, data); })

import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldPath: { documentId: vi.fn(() => '__name__') },
    Timestamp: {
      fromMillis: (ms: number) => ({
        toMillis: () => ms,
        toDate: () => new Date(ms),
      }),
    },
  }),
}));

vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_opts: unknown, handler: () => Promise<void>) => handler,
}));

import {
  runFinalizeIdleQuizAttempts,
  resolveUnrespondedQuestionIds,
  MAX_READ_PER_RUN,
  RESPONSE_PAGE_SIZE,
  CLOSE_SWEEP_SINCE_MS,
  ENDED_SWEEP_SINCE_MS,
} from './finalizeIdleQuizAttempts';

const NOW = 1_700_000_000_000;
const MIN = 60 * 1000;
const IDLE_MS = 90 * MIN;

function tsVal(ms: number) {
  return { toMillis: () => ms };
}

// ===========================================================================
// Stub Firestore
// ===========================================================================

interface StubResponse {
  id: string;
  sid: string;
  data: Record<string, unknown>;
}

function makeStubDb(seed: {
  responses: StubResponse[];
  sessions: Record<string, Record<string, unknown>>;
}) {
  const responses = seed.responses.map((r) => ({ ...r, data: { ...r.data } }));
  const sessions: Record<string, Record<string, unknown>> = {
    ...seed.sessions,
  };

  type Filter = [string, string, unknown];

  function findResponse(path: string): StubResponse | undefined {
    const segments = path.split('/');
    const sid = segments[1];
    const id = segments[3];
    return responses.find((r) => r.sid === sid && r.id === id);
  }

  function fieldValue(r: StubResponse, field: string): unknown {
    if (field === '__name__') return r.id;
    const v = r.data[field];
    if (v && typeof (v as { toMillis?: unknown }).toMillis === 'function') {
      return (v as { toMillis: () => number }).toMillis();
    }
    return v;
  }

  function matches(r: StubResponse, filters: Filter[]): boolean {
    return filters.every(([field, op, value]) => {
      if (op === 'in') {
        return (
          Array.isArray(value) && (value as unknown[]).includes(r.data[field])
        );
      }
      if (op === '<') {
        const cutoffMs =
          value &&
          typeof (value as { toMillis?: unknown }).toMillis === 'function'
            ? (value as { toMillis: () => number }).toMillis()
            : (value as number);
        const actual = fieldValue(r, field);
        return typeof actual === 'number' && actual < cutoffMs;
      }
      throw new Error(`Unsupported op in stub: ${op}`);
    });
  }

  function compareValues(a: unknown, b: unknown): number {
    if (a === b) return 0;
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    return (a as number | string) < (b as number | string) ? -1 : 1;
  }

  function responseRef(r: StubResponse) {
    return {
      path: `quiz_sessions/${r.sid}/responses/${r.id}`,
      get: () =>
        Promise.resolve({
          exists: true,
          data: () => ({ ...r.data }),
        }),
    };
  }

  function responsesQuery(
    filters: Filter[] = [],
    order: string[] = [],
    lim?: number,
    afterId?: string
  ): {
    where: (
      field: string,
      op: string,
      value: unknown
    ) => ReturnType<typeof responsesQuery>;
    orderBy: (field: unknown) => ReturnType<typeof responsesQuery>;
    limit: (n: number) => ReturnType<typeof responsesQuery>;
    startAfter: (cursor: { id: string }) => ReturnType<typeof responsesQuery>;
    get: () => Promise<{
      size: number;
      empty: boolean;
      docs: {
        id: string;
        ref: ReturnType<typeof responseRef>;
        data: () => Record<string, unknown>;
      }[];
    }>;
  } {
    return {
      where: (field, op, value) =>
        responsesQuery([...filters, [field, op, value]], order, lim, afterId),
      orderBy: (field) =>
        responsesQuery(
          filters,
          [...order, typeof field === 'string' ? field : '__name__'],
          lim,
          afterId
        ),
      limit: (n) => responsesQuery(filters, order, n, afterId),
      startAfter: (cursor) => responsesQuery(filters, order, lim, cursor.id),
      get: () => {
        let rows = responses.filter((r) => matches(r, filters));
        if (order.length > 0) {
          rows = [...rows].sort((a, b) => {
            for (const field of order) {
              const cmp = compareValues(
                fieldValue(a, field),
                fieldValue(b, field)
              );
              if (cmp !== 0) return cmp;
            }
            return 0;
          });
        }
        if (afterId) {
          const afterRow = responses.find((r) => r.id === afterId);
          const afterValues = order.map((f) =>
            afterRow ? fieldValue(afterRow, f) : undefined
          );
          rows = rows.filter((r) => {
            for (let i = 0; i < order.length; i++) {
              const cmp = compareValues(
                fieldValue(r, order[i]),
                afterValues[i]
              );
              if (cmp !== 0) return cmp > 0;
            }
            return false;
          });
        }
        const sliced = lim === undefined ? rows : rows.slice(0, lim);
        return Promise.resolve({
          size: sliced.length,
          empty: sliced.length === 0,
          docs: sliced.map((r) => ({
            id: r.id,
            ref: responseRef(r),
            data: () => ({ ...r.data }),
          })),
        });
      },
    };
  }

  const db = {
    collectionGroup: (name: string) => {
      if (name !== 'responses') {
        throw new Error(`Unexpected collectionGroup in stub: ${name}`);
      }
      return responsesQuery();
    },
    doc: (path: string) => {
      const sid = path.split('/')[1];
      return {
        __sid: sid,
        get: () =>
          Promise.resolve({
            exists: sessions[sid] !== undefined,
            data: () => sessions[sid],
          }),
      };
    },
    getAll: (...refs: Array<{ __sid: string }>) =>
      Promise.resolve(
        refs.map((ref) => {
          const data = sessions[ref.__sid];
          return {
            id: ref.__sid,
            exists: data !== undefined,
            data: () => data,
          };
        })
      ),
    runTransaction: async (
      fn: (tx: {
        get: (ref: { get: () => Promise<unknown> }) => Promise<unknown>;
        update: (ref: { path: string }, data: Record<string, unknown>) => void;
      }) => Promise<unknown>
    ) => {
      const tx = {
        get: (ref: { get: () => Promise<unknown> }) => ref.get(),
        update: (ref: { path: string }, data: Record<string, unknown>) => {
          const r = findResponse(ref.path);
          if (r) Object.assign(r.data, data);
        },
      };
      return fn(tx);
    },
  };

  return {
    db: db as unknown as Parameters<typeof runFinalizeIdleQuizAttempts>[0],
    responses,
    sessions,
  };
}

// ===========================================================================
// Baseline behavior
// ===========================================================================

describe('runFinalizeIdleQuizAttempts', () => {
  it('finalizes a stale in-progress response on an active session', async () => {
    const { db, responses } = makeStubDb({
      responses: [
        {
          id: 'r1',
          sid: 'sess1',
          data: {
            status: 'in-progress',
            lastWriteAt: tsVal(NOW - IDLE_MS - MIN),
            answers: [{ questionId: 'q1', status: 'draft' }],
          },
        },
      ],
      sessions: { sess1: { status: 'active', createdAt: NOW - 2 * IDLE_MS } },
    });

    const result = await runFinalizeIdleQuizAttempts(db, NOW);

    expect(result.finalized).toBe(1);
    expect(responses[0].data.status).toBe('completed');
    expect(responses[0].data.autoSubmitted).toBe(true);
  });

  it('skips a response whose parent session is paused', async () => {
    const { db, responses } = makeStubDb({
      responses: [
        {
          id: 'r1',
          sid: 'sess1',
          data: {
            status: 'joined',
            lastWriteAt: tsVal(NOW - IDLE_MS - MIN),
          },
        },
      ],
      sessions: { sess1: { status: 'paused', createdAt: NOW - 2 * IDLE_MS } },
    });

    const result = await runFinalizeIdleQuizAttempts(db, NOW);

    expect(result.finalized).toBe(0);
    expect(result.skippedPaused).toBe(1);
    expect(responses[0].data.status).toBe('joined');
  });

  it('skips a response Support staff paused', async () => {
    const { db, responses } = makeStubDb({
      responses: [
        {
          id: 'r1',
          sid: 'sess1',
          data: {
            status: 'in-progress',
            lastWriteAt: tsVal(NOW - IDLE_MS - MIN),
            supportRun: { extraMs: 0, pausedAt: NOW - IDLE_MS - MIN },
          },
        },
      ],
      sessions: { sess1: { status: 'active', createdAt: NOW - 2 * IDLE_MS } },
    });

    const result = await runFinalizeIdleQuizAttempts(db, NOW);

    expect(result.finalized).toBe(0);
    expect(result.skippedPaused).toBe(1);
    expect(responses[0].data.status).toBe('in-progress');
  });

  it('skips a response held at a Stop, and finalizes one that was released', async () => {
    const { db, responses } = makeStubDb({
      responses: [
        {
          id: 'held',
          sid: 'sess1',
          data: {
            status: 'in-progress',
            partsDone: 1,
            partHeld: true,
            lastWriteAt: tsVal(NOW - 3 * 24 * 60 * MIN),
          },
        },
        {
          id: 'released',
          sid: 'sess1',
          data: {
            status: 'in-progress',
            partsDone: 1,
            partHeld: null,
            lastWriteAt: tsVal(NOW - IDLE_MS - MIN),
          },
        },
      ],
      sessions: { sess1: { status: 'active', createdAt: NOW - 2 * IDLE_MS } },
    });

    const result = await runFinalizeIdleQuizAttempts(db, NOW);

    expect(result.finalized).toBe(1);
    expect(result.skippedPaused).toBe(1);
    expect(responses[0].data.status).toBe('in-progress');
    expect(responses[1].data.status).toBe('completed');
  });

  it('skips a response whose period is closed, and finalizes one whose period is open', async () => {
    const period = (state: string) => ({
      state,
      openAt: null,
      closeAt: null,
      bellPeriodId: null,
      verified: true,
      label: state,
    });
    const stale = (classId: string) => ({
      status: 'in-progress',
      classId,
      lastWriteAt: tsVal(NOW - IDLE_MS - MIN),
      answers: [{ questionId: 'q1', status: 'draft' }],
    });
    const { db, responses } = makeStubDb({
      responses: [
        { id: 'closed', sid: 'sess1', data: stale('A') },
        { id: 'open', sid: 'sess1', data: stale('B') },
        { id: 'ended', sid: 'sess1', data: stale('C') },
      ],
      sessions: {
        sess1: {
          status: 'active',
          createdAt: NOW - 2 * IDLE_MS,
          periodAccess: {
            A: period('closed'),
            B: period('open'),
            C: { ...period('open'), closeAt: NOW - 5 * MIN },
          },
        },
      },
    });

    const result = await runFinalizeIdleQuizAttempts(db, NOW);

    expect(result.finalized).toBe(1);
    expect(result.skippedPaused).toBe(2);
    expect(responses.find((r) => r.id === 'open')?.data.status).toBe(
      'completed'
    );
    expect(responses.find((r) => r.id === 'closed')?.data.status).toBe(
      'in-progress'
    );
  });

  it('leaves a fresh (not-yet-idle) response untouched', async () => {
    const { db, responses } = makeStubDb({
      responses: [
        {
          id: 'r1',
          sid: 'sess1',
          data: { status: 'in-progress', lastWriteAt: tsVal(NOW - MIN) },
        },
      ],
      sessions: { sess1: { status: 'active', createdAt: NOW - 2 * IDLE_MS } },
    });

    const result = await runFinalizeIdleQuizAttempts(db, NOW);

    expect(result.staleFound).toBe(0);
    expect(responses[0].data.status).toBe('in-progress');
  });
});

// ===========================================================================
// After End: frozen and held rows are turned in once the run is over
// ===========================================================================

describe('runFinalizeIdleQuizAttempts - ended sessions', () => {
  const T = ENDED_SWEEP_SINCE_MS + 30 * 24 * 60 * MIN;
  const ENDED_AT = T - 10 * MIN;
  const closedPeriod = {
    state: 'closed',
    openAt: null,
    closeAt: null,
    bellPeriodId: null,
    verified: true,
    label: 'A',
  };
  const stale = (extra: Record<string, unknown>) => ({
    status: 'in-progress',
    lastWriteAt: tsVal(T - IDLE_MS - MIN),
    answers: [{ questionId: 'q1', status: 'draft' }],
    ...extra,
  });
  const seed = (session: Record<string, unknown>) =>
    makeStubDb({
      responses: [
        { id: 'frozen', sid: 'sess1', data: stale({ classId: 'A' }) },
        { id: 'held', sid: 'sess1', data: stale({ partHeld: true }) },
      ],
      sessions: {
        sess1: {
          createdAt: T - 2 * IDLE_MS,
          periodAccess: { A: closedPeriod },
          ...session,
        },
      },
    });

  it('still skips frozen and held rows while the run is live', async () => {
    const { db, responses } = seed({ status: 'active' });
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(0);
    expect(result.skippedPaused).toBe(2);
    expect(responses.map((r) => r.data.status)).toEqual([
      'in-progress',
      'in-progress',
    ]);
  });

  it('turns in frozen and held rows once the session has ended', async () => {
    const { db, responses } = seed({ status: 'ended', endedAt: ENDED_AT });
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(2);
    for (const r of responses) {
      expect(r.data.status).toBe('completed');
      expect(r.data.autoSubmitted).toBe(true);
      expect(r.data.answers).toEqual([
        { questionId: 'q1', status: 'submitted' },
      ]);
    }
  });

  it('waits out the 120 s student grace after End', async () => {
    const { db, responses } = seed({ status: 'ended', endedAt: T - 60_000 });
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(0);
    expect(result.skippedPaused).toBe(2);
    expect(responses[0].data.status).toBe('in-progress');
  });

  it('accepts a Timestamp endedAt', async () => {
    const { db } = seed({ status: 'ended', endedAt: tsVal(ENDED_AT) });
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(2);
  });

  it('leaves sessions ended before the fix shipped as they were', async () => {
    const { db, responses } = seed({
      status: 'ended',
      endedAt: ENDED_SWEEP_SINCE_MS - 1,
    });
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(0);
    expect(result.skippedPaused).toBe(2);
    expect(responses[0].data.status).toBe('in-progress');
  });

  it('skips a frozen row when the teacher reopened during the run', async () => {
    const { db, responses, sessions } = seed({
      status: 'ended',
      endedAt: ENDED_AT,
    });
    const realGetAll = db.getAll.bind(db);
    (db as unknown as { getAll: typeof db.getAll }).getAll = async (
      ...refs: Parameters<typeof db.getAll>
    ) => {
      const out = await realGetAll(...refs);
      sessions.sess1 = { ...sessions.sess1, status: 'paused' };
      return out;
    };
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(0);
    expect(result.skippedRaced).toBe(2);
    expect(responses[0].data.status).toBe('in-progress');
  });

  it('waits for a teacher-reopened attempt until the run is over', async () => {
    const seedReopen = (session: Record<string, unknown>) =>
      makeStubDb({
        responses: [
          {
            id: 'reopened',
            sid: 'sess1',
            data: stale({ unlocked: true, unlockKind: 'reopen' }),
          },
          { id: 'unlocked', sid: 'sess1', data: stale({ unlocked: true }) },
        ],
        sessions: { sess1: { createdAt: T - 2 * IDLE_MS, ...session } },
      });
    const live = seedReopen({ status: 'active' });
    const liveResult = await runFinalizeIdleQuizAttempts(live.db, T);
    expect(liveResult.finalized).toBe(1);
    expect(live.responses.map((r) => r.data.status)).toEqual([
      'in-progress',
      'completed',
    ]);

    const ended = seedReopen({ status: 'ended', endedAt: ENDED_AT });
    const endedResult = await runFinalizeIdleQuizAttempts(ended.db, T);
    expect(endedResult.finalized).toBe(2);
  });

  it('waits for an unlocked attempt while the student holds a Let in pass', async () => {
    const seedUnlock = (studentAccess: Record<string, number>) =>
      makeStubDb({
        responses: [
          {
            id: 'unlocked',
            sid: 'sess1',
            data: stale({ unlocked: true, studentUid: 'u1' }),
          },
        ],
        sessions: {
          sess1: {
            createdAt: T - 2 * IDLE_MS,
            status: 'active',
            studentAccess,
          },
        },
      });
    const passing = seedUnlock({ u1: T + IDLE_MS });
    expect((await runFinalizeIdleQuizAttempts(passing.db, T)).finalized).toBe(
      0
    );
    expect(passing.responses[0].data.status).toBe('in-progress');
    const expired = seedUnlock({ u1: T - 1 });
    expect((await runFinalizeIdleQuizAttempts(expired.db, T)).finalized).toBe(
      1
    );
    const classmate = seedUnlock({ u2: T + IDLE_MS });
    expect((await runFinalizeIdleQuizAttempts(classmate.db, T)).finalized).toBe(
      1
    );
  });

  it('waits for an unlocked attempt in a closed class while its pass runs', async () => {
    const seedClosed = (until: number) =>
      makeStubDb({
        responses: [
          {
            id: 'letin',
            sid: 'sess1',
            data: stale({ unlocked: true, studentUid: 'u1', classId: 'c1' }),
          },
        ],
        sessions: {
          sess1: {
            createdAt: T - 2 * IDLE_MS,
            status: 'active',
            periodAccess: { c1: { state: 'closed', closedAt: T - IDLE_MS } },
            studentAccess: { u1: until },
          },
        },
      });
    const passing = seedClosed(T + IDLE_MS);
    expect((await runFinalizeIdleQuizAttempts(passing.db, T)).finalized).toBe(
      0
    );
    expect(passing.responses[0].data.status).toBe('in-progress');
  });

  it('keeps skipping a paused session even after an earlier End', async () => {
    const { db } = seed({ status: 'paused', endedAt: null });
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(0);
    expect(result.skippedPaused).toBe(2);
  });
});

describe('runFinalizeIdleQuizAttempts - past a Scheduled close', () => {
  const T = CLOSE_SWEEP_SINCE_MS + 30 * 24 * 60 * MIN;
  const CLOSE_AT = T - 10 * MIN;
  const closedPeriod = {
    state: 'paused',
    openAt: null,
    closeAt: null,
    bellPeriodId: null,
    verified: true,
    label: 'A',
  };
  const stale = (extra: Record<string, unknown>) => ({
    status: 'in-progress',
    lastWriteAt: tsVal(T - IDLE_MS - MIN),
    answers: [{ questionId: 'q1', status: 'draft' }],
    ...extra,
  });
  const seed = (
    session: Record<string, unknown>,
    responses: { id: string; data: Record<string, unknown> }[] = [
      { id: 'frozen', data: stale({ classId: 'A' }) },
      { id: 'held', data: stale({ partHeld: true }) },
    ]
  ) =>
    makeStubDb({
      responses: responses.map((r) => ({ ...r, sid: 'sess1' })),
      sessions: {
        sess1: {
          createdAt: T - 2 * IDLE_MS,
          periodAccess: { A: closedPeriod },
          ...session,
        },
      },
    });

  // A Scheduled close (no `dueLocks`) keeps main's behavior: frozen and held work waits for End.
  it('keeps skipping paused-period and held rows past a Scheduled close', async () => {
    const { db, responses } = seed({ status: 'active', closeAt: CLOSE_AT });
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(0);
    expect(result.skippedPaused).toBe(2);
    expect(responses.map((r) => r.data.status)).toEqual([
      'in-progress',
      'in-progress',
    ]);
  });

  it('keeps skipping a paused session past a Scheduled close', async () => {
    const { db, responses } = seed(
      { status: 'paused', closeAt: tsVal(CLOSE_AT) },
      [{ id: 'live', data: stale({}) }]
    );
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(0);
    expect(result.skippedPaused).toBe(1);
    expect(responses[0].data.status).toBe('in-progress');
  });

  it('ignores a due date without the Manual due marker', async () => {
    const { db, responses } = seed({
      status: 'paused',
      closeAt: CLOSE_AT,
      dueAt: CLOSE_AT,
    });
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(0);
    expect(responses[0].data.status).toBe('in-progress');
  });

  it('turns in frozen and held rows at End, stamped at the sweep time', async () => {
    const { db, responses } = seed({
      status: 'ended',
      endedAt: T - 5 * MIN,
      closeAt: CLOSE_AT,
    });
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(2);
    for (const r of responses) expect(r.data.submittedAt).toBe(T);
  });
});

describe('runFinalizeIdleQuizAttempts - a class the teacher closed (ASSIGNED_TAB D6)', () => {
  const row = (extra: Record<string, unknown>) => ({
    state: 'closed',
    openAt: null,
    closeAt: null,
    bellPeriodId: null,
    verified: true,
    label: 'x',
    ...extra,
  });
  const stale = (id: string, extra: Record<string, unknown>) => ({
    id,
    sid: 'sess1',
    data: {
      status: 'in-progress',
      classId: 'A',
      studentUid: id,
      lastWriteAt: tsVal(NOW - IDLE_MS - MIN),
      answers: [{ questionId: 'q1', status: 'draft' }],
      ...extra,
    },
  });

  // A let-in student is not frozen, so the plain idle rule turns them in like any idle row.
  it('turns in a closed class past the grace, but not a reopened or handed-back student', async () => {
    const { db, responses } = makeStubDb({
      responses: [
        stale('plain', {}),
        stale('pass', {}),
        stale('picked', {}),
        stale('unlocked', { unlocked: true }),
        stale('reopen', { unlocked: true, unlockKind: 'reopen' }),
        stale('ready', { classId: 'R' }),
        stale('recent', { classId: 'J' }),
      ],
      sessions: {
        sess1: {
          status: 'active',
          createdAt: NOW - 2 * IDLE_MS,
          studentAccess: { pass: NOW + MIN },
          reopenedFor: ['picked'],
          periodAccess: {
            A: row({ closedAt: NOW - 5 * MIN }),
            R: row({}),
            J: row({ closedAt: NOW - 30_000 }),
          },
        },
      },
    });
    const result = await runFinalizeIdleQuizAttempts(db, NOW);
    expect(result.finalized).toBe(3);
    expect(
      Object.fromEntries(responses.map((r) => [r.id, r.data.status]))
    ).toEqual({
      plain: 'completed',
      pass: 'completed',
      picked: 'in-progress',
      unlocked: 'completed',
      reopen: 'in-progress',
      ready: 'in-progress',
      recent: 'in-progress',
    });
  });
});

describe('runFinalizeIdleQuizAttempts - Manual due date', () => {
  const T = CLOSE_SWEEP_SINCE_MS + 30 * 24 * 60 * MIN;
  const DUE = T - 10 * MIN;
  const LAST = T - IDLE_MS - MIN;
  const row = (state: string, closeAt: number | null) => ({
    state,
    openAt: null,
    closeAt,
    bellPeriodId: null,
    verified: true,
    label: 'x',
  });
  const stale = (extra: Record<string, unknown>) => ({
    status: 'in-progress',
    lastWriteAt: tsVal(LAST),
    answers: [{ questionId: 'q1', status: 'draft' }],
    ...extra,
  });
  const seed = (
    session: Record<string, unknown>,
    responses: { id: string; data: Record<string, unknown> }[]
  ) =>
    makeStubDb({
      responses: responses.map((r) => ({ ...r, sid: 'sess1' })),
      sessions: {
        sess1: {
          status: 'active',
          createdAt: T - 2 * IDLE_MS,
          dueLocks: true,
          dueAt: DUE,
          periodAccess: {
            A: row('open', DUE),
            B: row('paused', DUE),
            L: row('open', T + 60 * MIN),
          },
          ...session,
        },
      },
    });

  it('turns in locked periods at the due, stamped at the last write', async () => {
    const { db, responses } = seed({}, [
      { id: 'a', data: stale({ classId: 'A' }) },
      { id: 'b', data: stale({ classId: 'B' }) },
    ]);
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(2);
    for (const r of responses) {
      expect(r.data.status).toBe('completed');
      expect(r.data.submittedAt).toBe(LAST);
      // The sweep vouches for its own backdated time, so the turn-in trigger keeps it on time.
      expect(r.data.turnIn).toEqual({ at: LAST, claimed: LAST });
    }
  });

  it('leaves a late-started period and a let-in student to keep working', async () => {
    const { db, responses } = seed(
      { status: 'paused', studentAccess: { s1: T + 30 * MIN } },
      [
        { id: 'late', data: stale({ classId: 'L' }) },
        { id: 'letin', data: stale({ classId: 'A', studentUid: 's1' }) },
      ]
    );
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(0);
    expect(responses.map((r) => r.data.status)).toEqual([
      'in-progress',
      'in-progress',
    ]);
  });

  it('keeps work for a student with a time set after the due', async () => {
    const { db, responses } = seed(
      {
        status: 'paused',
        studentAccess: { s1: T + 2 * 24 * 60 * MIN },
        studentAccessFrom: { s1: T + 24 * 60 * MIN },
      },
      [
        { id: 'later', data: stale({ classId: 'B', studentUid: 's1' }) },
        { id: 'other', data: stale({ classId: 'B', studentUid: 's2' }) },
      ]
    );
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(1);
    expect(responses.map((r) => r.data.status)).toEqual([
      'in-progress',
      'completed',
    ]);
  });

  it('gives a set time that just started the idle threshold before turning in', async () => {
    const { db, responses } = seed(
      {
        studentAccess: { s1: T + 60 * MIN },
        studentAccessFrom: { s1: T - 5 * MIN },
      },
      [{ id: 'late', data: stale({ classId: 'B', studentUid: 's1' }) }]
    );
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(0);
    expect(responses[0].data.status).toBe('in-progress');
  });

  it('turns in a paused session past the due', async () => {
    const { db, responses } = seed({ status: 'paused' }, [
      { id: 'b', data: stale({ classId: 'B' }) },
    ]);
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(1);
    expect(responses[0].data.status).toBe('completed');
  });

  it('waits before the due and for handed-back attempts only', async () => {
    const early = seed({ dueAt: T + MIN }, [
      { id: 'b', data: stale({ classId: 'B' }) },
    ]);
    expect((await runFinalizeIdleQuizAttempts(early.db, T)).finalized).toBe(0);
    const reopened = seed({}, [
      {
        id: 'b',
        data: stale({ classId: 'B', unlocked: true, unlockKind: 'reopen' }),
      },
    ]);
    expect((await runFinalizeIdleQuizAttempts(reopened.db, T)).finalized).toBe(
      0
    );
    const unlocked = seed({}, [
      { id: 'b', data: stale({ classId: 'B', unlocked: true }) },
    ]);
    expect((await runFinalizeIdleQuizAttempts(unlocked.db, T)).finalized).toBe(
      1
    );
  });

  it('keeps a late class paused before its own close, and stamps ended work at the last write', async () => {
    const paused = seed({}, [{ id: 'p', data: stale({ classId: 'P' }) }]);
    paused.sessions.sess1 = {
      ...paused.sessions.sess1,
      periodAccess: { P: row('paused', T + 60 * MIN) },
    };
    expect((await runFinalizeIdleQuizAttempts(paused.db, T)).finalized).toBe(0);
    const ended = seed({ status: 'ended', endedAt: T - 5 * MIN }, [
      { id: 'a', data: stale({ classId: 'A' }) },
    ]);
    expect((await runFinalizeIdleQuizAttempts(ended.db, T)).finalized).toBe(1);
    expect(ended.responses[0].data.submittedAt).toBe(LAST);
  });

  it('skips a row when the teacher started its period late during the run', async () => {
    const { db, responses, sessions } = seed({}, [
      { id: 'b', data: stale({ classId: 'B' }) },
    ]);
    const realGetAll = db.getAll.bind(db);
    (db as unknown as { getAll: typeof db.getAll }).getAll = async (
      ...refs: Parameters<typeof db.getAll>
    ) => {
      const out = await realGetAll(...refs);
      sessions.sess1 = {
        ...sessions.sess1,
        periodAccess: { B: row('open', T + 60 * MIN) },
      };
      return out;
    };
    const result = await runFinalizeIdleQuizAttempts(db, T);
    expect(result.finalized).toBe(0);
    expect(result.skippedRaced).toBe(1);
    expect(responses[0].data.status).toBe('in-progress');
  });
});

// ===========================================================================
// Unresponded sweep-write (brief 2.2 / RR-08 sub-decisions 1 + 5)
// ===========================================================================

describe('runFinalizeIdleQuizAttempts — unresponded markers', () => {
  it('appends an abandoned marker for every publicQuestion with no answer', async () => {
    const { db, responses } = makeStubDb({
      responses: [
        {
          id: 'r1',
          sid: 'sess1',
          data: {
            status: 'in-progress',
            lastWriteAt: tsVal(NOW - IDLE_MS - MIN),
            answers: [{ questionId: 'q1', answer: 'a', status: 'draft' }],
          },
        },
      ],
      sessions: {
        sess1: {
          status: 'active',
          createdAt: NOW - 2 * IDLE_MS,
          completenessModel: 1,
          publicQuestions: [{ id: 'q1' }, { id: 'q2' }, { id: 'q3' }],
        },
      },
    });

    const result = await runFinalizeIdleQuizAttempts(db, NOW);

    expect(result.finalized).toBe(1);
    const answers = responses[0].data.answers as Record<string, unknown>[];
    expect(answers).toHaveLength(3);
    // The real answer is untouched apart from the draft promotion.
    const real = answers.find((a) => a.questionId === 'q1')!;
    expect(real.unresponded).toBeUndefined();
    expect(real.status).toBe('submitted');
    for (const qid of ['q2', 'q3']) {
      const marker = answers.find((a) => a.questionId === qid)!;
      expect(marker).toEqual({
        questionId: qid,
        answer: '',
        answeredAt: NOW,
        status: 'submitted',
        unresponded: 'abandoned',
      });
    }
    // The student answered one real question, so the attempt slot is used.
    expect(responses[0].data.completedAttempts).toBe(1);
  });

  it('marks every question abandoned for a zero-answer student without consuming an attempt slot', async () => {
    const { db, responses } = makeStubDb({
      responses: [
        {
          id: 'r1',
          sid: 'sess1',
          data: {
            status: 'joined',
            lastWriteAt: tsVal(NOW - IDLE_MS - MIN),
            answers: [],
          },
        },
      ],
      sessions: {
        sess1: {
          status: 'active',
          createdAt: NOW - 2 * IDLE_MS,
          completenessModel: 1,
          publicQuestions: [{ id: 'q1' }, { id: 'q2' }],
        },
      },
    });

    const result = await runFinalizeIdleQuizAttempts(db, NOW);

    expect(result.finalized).toBe(1);
    const answers = responses[0].data.answers as Record<string, unknown>[];
    expect(answers).toHaveLength(2);
    expect(answers.every((a) => a.unresponded === 'abandoned')).toBe(true);
    // Critical regression: synthetic markers must NOT flip the
    // "don't consume an attempt slot" rule for a student who never engaged.
    expect(responses[0].data.completedAttempts).toBeUndefined();
  });

  it('writes no unresponded field when the session has no publicQuestions', async () => {
    const { db, responses } = makeStubDb({
      responses: [
        {
          id: 'r1',
          sid: 'sess1',
          data: {
            status: 'in-progress',
            lastWriteAt: tsVal(NOW - IDLE_MS - MIN),
            answers: [{ questionId: 'q1', answer: 'a' }],
          },
        },
      ],
      // Opted-in session, but no publicQuestions field at all.
      sessions: {
        sess1: {
          status: 'active',
          createdAt: NOW - 2 * IDLE_MS,
          completenessModel: 1,
        },
      },
    });

    await runFinalizeIdleQuizAttempts(db, NOW);

    const answers = responses[0].data.answers as Record<string, unknown>[];
    expect(answers).toEqual([{ questionId: 'q1', answer: 'a' }]);
  });

  it('does not duplicate a question that already carries an unresponded entry', async () => {
    const { db, responses } = makeStubDb({
      responses: [
        {
          id: 'r1',
          sid: 'sess1',
          data: {
            status: 'in-progress',
            lastWriteAt: tsVal(NOW - IDLE_MS - MIN),
            answers: [
              { questionId: 'q1', answer: '', unresponded: 'passed' },
              { questionId: 'q2', answer: 'b' },
            ],
          },
        },
      ],
      sessions: {
        sess1: {
          status: 'active',
          createdAt: NOW - 2 * IDLE_MS,
          completenessModel: 1,
          publicQuestions: [{ id: 'q1' }, { id: 'q2' }],
        },
      },
    });

    await runFinalizeIdleQuizAttempts(db, NOW);

    const answers = responses[0].data.answers as Record<string, unknown>[];
    expect(answers).toHaveLength(2);
    expect(answers.find((a) => a.questionId === 'q1')!.unresponded).toBe(
      'passed'
    );
  });

  // Deploy gate: functions/ ships to the shared production project on every
  // dev-paul push, so a session created by the OLD client (no marker) must be
  // finalized exactly as it was before this feature landed.
  it('writes no synthetic entries for a legacy session with no completenessModel marker', async () => {
    const { db, responses } = makeStubDb({
      responses: [
        {
          id: 'r1',
          sid: 'sess1',
          data: {
            status: 'in-progress',
            lastWriteAt: tsVal(NOW - IDLE_MS - MIN),
            answers: [{ questionId: 'q1', answer: 'a', status: 'draft' }],
          },
        },
      ],
      sessions: {
        sess1: {
          status: 'active',
          createdAt: NOW - 2 * IDLE_MS,
          // No `completenessModel` — an old-client session with skipped questions.
          publicQuestions: [{ id: 'q1' }, { id: 'q2' }, { id: 'q3' }],
        },
      },
    });

    const result = await runFinalizeIdleQuizAttempts(db, NOW);

    expect(result.finalized).toBe(1);
    const answers = responses[0].data.answers as Record<string, unknown>[];
    // Pre-PR behaviour exactly: the draft is promoted, nothing is appended.
    expect(answers).toEqual([
      { questionId: 'q1', answer: 'a', status: 'submitted' },
    ]);
    expect(responses[0].data.completedAttempts).toBe(1);
    expect(responses[0].data.status).toBe('completed');
    expect(responses[0].data.autoSubmitted).toBe(true);
  });

  it('writes no synthetic entries for a legacy zero-answer session', async () => {
    const { db, responses } = makeStubDb({
      responses: [
        {
          id: 'r1',
          sid: 'sess1',
          data: {
            status: 'joined',
            lastWriteAt: tsVal(NOW - IDLE_MS - MIN),
            answers: [],
          },
        },
      ],
      sessions: {
        sess1: {
          status: 'active',
          createdAt: NOW - 2 * IDLE_MS,
          publicQuestions: [{ id: 'q1' }, { id: 'q2' }],
        },
      },
    });

    await runFinalizeIdleQuizAttempts(db, NOW);

    expect(responses[0].data.answers).toEqual([]);
    expect(responses[0].data.completedAttempts).toBeUndefined();
  });
});

// ===========================================================================
// Pagination regression — a genuinely-idle ACTIVE response that sorts past a
// large permanently-paused backlog (by lastWriteAt ascending) must still be
// read and finalized in the same run. Before the fix, a single un-paginated
// `.limit(MAX_READ_PER_RUN).get()` silently dropped it from every run's
// query window forever.
// ===========================================================================

describe('runFinalizeIdleQuizAttempts — pagination past the first page', () => {
  it('still finalizes an active-session response sorting past RESPONSE_PAGE_SIZE paused fillers', async () => {
    // A backlog of permanently-paused responses, all older (smaller
    // lastWriteAt) than the target — exceeds a single page size so the
    // target is guaranteed to sort past the first `.get()` round trip.
    const fillerCount = RESPONSE_PAGE_SIZE + 5;
    const sessions: Record<string, Record<string, unknown>> = {};
    const responses: StubResponse[] = [];
    for (let i = 0; i < fillerCount; i++) {
      const sid = `paused-${String(i).padStart(6, '0')}`;
      sessions[sid] = { status: 'paused', createdAt: NOW - 5 * IDLE_MS };
      responses.push({
        // Doc ids must be globally unique across sids — the stub's
        // startAfter cursor (mirroring the production
        // orderBy(FieldPath.documentId()) tiebreaker) resolves the cursor
        // doc by id alone, same as a real Firestore document reference.
        id: sid,
        sid,
        data: {
          status: 'joined',
          // Oldest-first: every filler predates the target so it always
          // sorts ahead of it in the orderBy('lastWriteAt') query.
          lastWriteAt: tsVal(NOW - IDLE_MS - 10 * MIN - i),
        },
      });
    }
    // The target: an ACTIVE session, genuinely idle past the threshold,
    // whose lastWriteAt sorts AFTER every filler above.
    sessions['active-target'] = {
      status: 'active',
      createdAt: NOW - 5 * IDLE_MS,
    };
    responses.push({
      id: 'active-target',
      sid: 'active-target',
      data: {
        status: 'in-progress',
        lastWriteAt: tsVal(NOW - IDLE_MS - MIN),
        answers: [{ questionId: 'q1', status: 'draft' }],
      },
    });

    const { db, responses: liveResponses } = makeStubDb({
      responses,
      sessions,
    });

    const result = await runFinalizeIdleQuizAttempts(db, NOW);

    const target = liveResponses.find((r) => r.sid === 'active-target')!;
    expect(target.data.status).toBe('completed');
    expect(target.data.autoSubmitted).toBe(true);
    expect(result.finalized).toBeGreaterThanOrEqual(1);
    expect(result.staleFound).toBeGreaterThan(fillerCount);
  }, 20000);

  it('sanity: RESPONSE_PAGE_SIZE is smaller than MAX_READ_PER_RUN (pagination is actually exercised)', () => {
    expect(RESPONSE_PAGE_SIZE).toBeLessThan(MAX_READ_PER_RUN);
  });
});

describe('finalizeIdleQuizAttempts — scheduled wrapper', () => {
  it('imports and exposes the onSchedule handler', async () => {
    const mod = await import('./finalizeIdleQuizAttempts');
    expect(typeof mod.finalizeIdleQuizAttempts).toBe('function');
  });
});

// ===========================================================================
// M17 served-subset override (INT-A)
// ===========================================================================

describe('runFinalizeIdleQuizAttempts - served-subset abandoned markers', () => {
  it('falls back to the whole session list when no subset was recorded', () => {
    expect(resolveUnrespondedQuestionIds(['q1', 'q2'], undefined)).toEqual([
      'q1',
      'q2',
    ]);
    expect(resolveUnrespondedQuestionIds(['q1', 'q2'], 'q1')).toEqual([
      'q1',
      'q2',
    ]);
  });

  it('intersects with the served subset, ignoring ids the session dropped', () => {
    expect(
      resolveUnrespondedQuestionIds(['q1', 'q2', 'q3'], ['q3', 'q1', 'gone'])
    ).toEqual(['q1', 'q3']);
    expect(resolveUnrespondedQuestionIds(['q1'], [])).toEqual([]);
  });

  it('only marks the questions this student was actually served', async () => {
    const { db, responses } = makeStubDb({
      responses: [
        {
          id: 'r1',
          sid: 'sess1',
          data: {
            status: 'in-progress',
            lastWriteAt: tsVal(NOW - IDLE_MS - MIN),
            servedQuestionIds: ['q1', 'q2'],
            answers: [{ questionId: 'q1', answer: 'a', status: 'submitted' }],
          },
        },
      ],
      sessions: {
        sess1: {
          status: 'active',
          createdAt: NOW - 2 * IDLE_MS,
          completenessModel: 1,
          publicQuestions: [{ id: 'q1' }, { id: 'q2' }, { id: 'q3' }],
        },
      },
    });

    const result = await runFinalizeIdleQuizAttempts(db, NOW);

    expect(result.finalized).toBe(1);
    const answers = responses[0].data.answers as Record<string, unknown>[];
    expect(answers.map((a) => a.questionId)).toEqual(['q1', 'q2']);
    expect(answers[1].unresponded).toBe('abandoned');
  });
});
