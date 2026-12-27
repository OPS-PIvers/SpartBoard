import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('./functionsInit', () => ({}));
vi.mock('./firebaseAdmin', () => ({ firestore: () => ({}) }));

import {
  compactPurgedLog,
  planLogPurge,
  purgeCutoff,
  deleteStrayChunks,
  purgeResponse,
  runWritingLogPurge,
} from './writingLogPurge';
import {
  WRITING_LOG,
  WRITING_RESPONSES,
  WRITING_SESSIONS,
} from './writingResponses';

const AUG_1 = Date.UTC(2027, 7, 1, 8);
const CUTOFF = purgeCutoff(AUG_1);
const JUNE = Date.UTC(2027, 5, 10);
const JULY = Date.UTC(2027, 6, 20);

describe('purgeCutoff', () => {
  it('is 1 July, midnight Central, of the run year', () => {
    expect(new Date(CUTOFF).toISOString()).toBe('2027-07-01T05:00:00.000Z');
  });
});

describe('compactPurgedLog', () => {
  it('keeps only pastes and untyped additions with their text', () => {
    const log =
      'Tabc;0:H;5:i;P0,2,,pasted%3B text;S9,,,dictated;R0,0,,old;3,1,1,';
    expect(compactPurgedLog(log)).toBe('P0,2,,pasted%3B text;S9,,,dictated');
    expect(compactPurgedLog(compactPurgedLog(log))).toBe(compactPurgedLog(log));
  });

  it('is empty for a log of typing only', () => {
    expect(compactPurgedLog('Tabc;0:H;5:i')).toBe('');
  });
});

describe('planLogPurge', () => {
  const chunks = [
    { id: '0', log: 'Tabc;0:Hi;P0,2,,pasted' },
    { id: '1', log: '0:more typing' },
  ];

  it('purges a piece with no writing since 1 July: keeps pastes, deletes typing, stops recording', () => {
    const plan = planLogPurge({ summary: {} }, chunks, JUNE, CUTOFF, AUG_1);
    expect(plan).toEqual({
      rewrite: [{ id: '0', log: 'P0,2,,pasted' }],
      remove: ['1'],
      patch: { logPurgedAt: AUG_1, 'summary.logStoppedAt': AUG_1 },
    });
  });

  it('keeps an earlier stop time from a full log', () => {
    const plan = planLogPurge(
      { summary: { logStoppedAt: 5 } },
      chunks,
      JUNE,
      CUTOFF,
      AUG_1
    );
    expect(plan?.patch).toEqual({ logPurgedAt: AUG_1 });
  });

  it('leaves a piece written since 1 July (server time) until next year', () => {
    expect(
      planLogPurge({ summary: {} }, chunks, JULY, CUTOFF, AUG_1)
    ).toBeNull();
    expect(
      planLogPurge({ summary: { savedAt: JUNE } }, chunks, JULY, CUTOFF, AUG_1)
    ).toBeNull();
  });

  it('skips a piece already purged or with no log', () => {
    expect(
      planLogPurge({ summary: {}, logPurgedAt: 1 }, chunks, JUNE, CUTOFF, AUG_1)
    ).toBeNull();
    expect(planLogPurge({ summary: {} }, [], JUNE, CUTOFF, AUG_1)).toBeNull();
  });
});

describe('chunk ids the purge reads (security #6)', () => {
  const fakeRef = (ids: string[]) => {
    const deleted: string[] = [];
    const docRef = (id: string) => ({ id, path: `log/${id}` });
    const ref = {
      firestore: {
        batch: () => {
          const ops: string[] = [];
          return {
            delete: (d: { id: string }) => ops.push(d.id),
            commit: () => {
              deleted.push(...ops);
              return Promise.resolve();
            },
          };
        },
      },
      collection: () => ({
        doc: docRef,
        select: () => ({
          limit: () => ({
            get: () =>
              Promise.resolve({
                docs: ids.map((id) => ({ id, ref: docRef(id) })),
              }),
          }),
        }),
      }),
    };
    return { ref, deleted };
  };

  it('deletes only log docs a save could not have written', async () => {
    const { ref, deleted } = fakeRef(['0', '3', '9', '0.5', '10', 'x']);
    await deleteStrayChunks(ref as never);
    expect(deleted).toEqual(['0.5', '10', 'x']);
  });

  it('reads chunks 0 to 9 by id, never the whole collection', async () => {
    const { ref } = fakeRef([]);
    const getAll = vi.fn((...refs: { id: string }[]) =>
      Promise.resolve(refs.map((r) => ({ id: r.id, exists: false })))
    );
    const db = {
      runTransaction: (fn: (tx: unknown) => Promise<boolean>) =>
        fn({
          get: () =>
            Promise.resolve({
              exists: true,
              data: () => ({}),
              updateTime: undefined,
            }),
          getAll,
        }),
    };
    await expect(purgeResponse(db as never, ref as never, 0, 0)).resolves.toBe(
      false
    );
    expect(getAll.mock.calls[0].map((r) => r.id)).toEqual(
      Array.from({ length: 10 }, (_, i) => String(i))
    );
  });
});

describe('runWritingLogPurge', () => {
  let clock = 0;

  beforeEach(() => {
    clock = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const fakeDb = () => {
    const sessionIds = ['s1', 's2'];
    const runs = new Map<string, Record<string, unknown>>();
    const purged = new Set<string>();
    const failing = new Set<string>();
    const sessionsRead: string[] = [];
    let sessionQueries = 0;
    let current = '';

    const responseRef = (id: string) => ({
      firestore: {
        batch: () => ({
          delete: () => undefined,
          commit: () => Promise.resolve(),
        }),
      },
      collection: (name: string) => {
        expect(name).toBe(WRITING_LOG);
        return {
          select: () => ({
            limit: () => ({
              get: () => {
                current = id;
                return Promise.resolve({ docs: [] });
              },
            }),
          }),
        };
      },
    });

    const session = (id: string) => ({
      id,
      ref: {
        collection: (name: string) => {
          expect(name).toBe(WRITING_RESPONSES);
          return {
            select: () => ({
              get: () => {
                sessionsRead.push(id);
                return Promise.resolve({
                  size: 1,
                  docs: [
                    {
                      ref: responseRef(id),
                      get: () => (purged.has(id) ? AUG_1 : undefined),
                    },
                  ],
                });
              },
            }),
          };
        },
      },
    });

    const query = (after: string) => ({
      startAfter: (id: string) => query(id),
      get: () => {
        sessionQueries += 1;
        const docs = sessionIds.filter((id) => id > after).map(session);
        return Promise.resolve({
          docs,
          size: docs.length,
          empty: docs.length === 0,
        });
      },
    });

    const db = {
      collection: (name: string) =>
        name === WRITING_SESSIONS
          ? { orderBy: () => ({ select: () => ({ limit: () => query('') }) }) }
          : {
              doc: (year: string) => ({
                get: () => {
                  const data = runs.get(year);
                  return Promise.resolve({
                    get: (field: string) => data?.[field],
                  });
                },
                set: (data: Record<string, unknown>) => {
                  runs.set(year, data);
                  return Promise.resolve();
                },
              }),
            },
      runTransaction: () => {
        clock += 1;
        if (failing.has(current)) return Promise.reject(new Error('boom'));
        purged.add(current);
        return Promise.resolve(true);
      },
    };

    const night = (deadline = Infinity) =>
      runWritingLogPurge(db as never, AUG_1, deadline);

    return {
      night,
      purged,
      failing,
      sessionsRead,
      sessionQueries: () => sessionQueries,
    };
  };

  it('retries a failure from a night that ran out of time', async () => {
    const { night, purged, failing } = fakeDb();
    failing.add('s1');
    expect(await night(0)).toMatchObject({ done: false });
    failing.clear();
    expect(await night()).toMatchObject({ done: false });
    expect(await night()).toMatchObject({ done: true });
    expect(purged).toContain('s1');
  });

  it('is done after one run with no failures', async () => {
    const { night, purged } = fakeDb();
    expect(await night()).toEqual({ purged: 2, checked: 2, done: true });
    expect([...purged]).toEqual(['s1', 's2']);
  });

  it('retries a failure from a run that finished', async () => {
    const { night, purged, failing } = fakeDb();
    failing.add('s1');
    expect(await night()).toMatchObject({ done: false });
    failing.clear();
    expect(await night()).toEqual({ purged: 1, checked: 2, done: true });
    expect(purged).toContain('s1');
  });

  it('resumes after the saved session when time ran out', async () => {
    const { night, sessionsRead } = fakeDb();
    expect(await night(0)).toMatchObject({ done: false });
    expect(await night()).toMatchObject({ done: true });
    expect(sessionsRead).toEqual(['s1', 's2']);
  });

  it('remembers a failure through two timed-out nights', async () => {
    const { night, failing } = fakeDb();
    failing.add('s1');
    expect(await night(0)).toMatchObject({ done: false });
    failing.clear();
    expect(await night(0)).toMatchObject({ done: false });
    expect(await night()).toMatchObject({ done: false });
    expect(await night()).toMatchObject({ done: true });
  });

  it('reads no session once the year is done', async () => {
    const { night, sessionQueries } = fakeDb();
    await night();
    const queries = sessionQueries();
    expect(await night()).toEqual({ purged: 0, checked: 0, done: true });
    expect(sessionQueries()).toBe(queries);
  });
});
