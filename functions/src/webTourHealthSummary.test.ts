import { beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  const docs = new Map<string, Record<string, unknown>>();
  const state = { healthReads: 0, failHealth: false };
  interface Ref {
    path: string;
    set: (data: Record<string, unknown>) => Promise<void>;
  }
  const snap = (path: string) => ({ data: () => docs.get(path) });
  const ref = (path: string): Ref & Record<string, unknown> => ({
    path,
    set: (data: Record<string, unknown>) => {
      docs.set(path, { ...docs.get(path), ...data });
      return Promise.resolve();
    },
    collection: (name: string) => collection(`${path}/${name}`),
  });
  const collection = (path: string) => ({
    doc: (id: string) => ref(`${path}/${id}`),
    where: (field: string, _op: string, value: unknown) => {
      const query = {
        select: () => query,
        run: () => ({
          docs: [...docs]
            .filter(
              ([key, data]) =>
                key.startsWith(`${path}/`) && data[field] === value
            )
            .map(([key]) => snap(key)),
        }),
      };
      return query;
    },
  });
  const masked = (path: string, fieldMask: string[]) => ({
    data: () => {
      const full = docs.get(path);
      if (!full) return undefined;
      const out: Record<string, unknown> = {};
      for (const field of fieldMask) {
        const [key, sub] = field.split('.');
        const value = full[key] as Record<string, unknown> | undefined;
        if (value === undefined) continue;
        out[key] = sub ? { ...(out[key] as object), [sub]: value[sub] } : value;
      }
      return out;
    },
  });
  const tx = {
    getAll: (target: Ref, options: { fieldMask: string[] }) => {
      state.healthReads++;
      return state.failHealth
        ? Promise.reject(new Error('contention'))
        : Promise.resolve([masked(target.path, options.fieldMask)]);
    },
    get: (target: Ref | { run: () => unknown }) =>
      Promise.resolve('run' in target ? target.run() : snap(target.path)),
    set: (target: Ref, data: Record<string, unknown>) => {
      docs.set(target.path, data);
    },
  };
  const db = {
    collection,
    doc: ref,
    runTransaction: (fn: (t: typeof tx) => Promise<void>) => fn(tx),
  };
  return { docs, state, db };
});

vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentWritten: vi.fn((_opts: unknown, handler: unknown) => handler),
}));
vi.mock('firebase-functions/logger', () => ({ warn: vi.fn() }));
vi.mock('./functionsInit', () => ({}));
vi.mock('./firebaseAdmin', () => ({
  firestore: Object.assign(() => fake.db, {
    FieldValue: { increment: (n: number) => ({ inc: n }) },
  }),
}));

import { tourRunCounter } from './tourCounts';

type Run = Record<string, unknown>;
type Handler = (event: unknown) => Promise<void>;
const handler = tourRunCounter as unknown as Handler;

const TOUR = 'building_guided_learning_tours/set-1';
const HEALTH = `${TOUR}/stats/health`;
const COUNTS = `${TOUR}/stats/counts-`;

const published = (publishedAt: number, surface = 'web') => ({
  publishedAt,
  surface,
  set: { surface },
});

const run = (over: Run = {}): Run => ({
  v: 100,
  startedAt: 1,
  furthest: 0,
  done: false,
  misses: [],
  weak: [],
  surface: 'web',
  ...over,
});

const fire = (uid: string, before: Run | undefined, after: Run | undefined) =>
  handler({
    time: '2026-12-31T12:00:00.000Z',
    params: { setId: 'set-1', uid },
    data: { before: { data: () => before }, after: { data: () => after } },
  });

async function write(uid: string, next: Run) {
  const path = `${TOUR}/runs/${uid}`;
  const before = fake.docs.get(path);
  fake.docs.set(path, next);
  await fire(uid, before, next);
}

const countDocs = () =>
  [...fake.docs].filter(([key]) => key.startsWith(COUNTS)).map(([, d]) => d);
const clearCounts = () => {
  for (const key of [...fake.docs.keys()])
    if (key.startsWith(COUNTS)) fake.docs.delete(key);
};

const health = () => fake.docs.get(HEALTH);

beforeEach(() => {
  fake.docs.clear();
  fake.state.healthReads = 0;
  fake.state.failHealth = false;
  fake.docs.set(TOUR, published(100));
});

describe('tour health summary', () => {
  it('counts runs, finished runs, misses and weak matches by step', async () => {
    await write('a', run({ misses: ['s1'], weak: ['s2:text'] }));
    await write('b', run({ done: true, misses: ['s1', 's1'] }));
    expect(health()).toMatchObject({
      v: 100,
      runs: 2,
      done: 1,
      steps: { s1: { misses: 2, weak: 0 }, s2: { misses: 0, weak: 1 } },
      alerted: [],
    });
  });

  it('drops a miss that a second run no longer has', async () => {
    await write('a', run({ misses: ['s1'] }));
    await write('a', run({ startedAt: 2 }));
    expect(health()).toMatchObject({ runs: 1, steps: {} });
  });

  it('keeps the alerted steps of the same version', async () => {
    await write('a', run({ misses: ['s1'] }));
    fake.docs.set(HEALTH, { ...health(), alerted: ['s1'] });
    await write('b', run({ misses: ['s1'] }));
    expect(health()).toMatchObject({ runs: 2, alerted: ['s1'] });
  });

  it('starts every count again on a republished version', async () => {
    await write('a', run({ misses: ['s1'] }));
    await write('b', run({ misses: ['s1'] }));
    fake.docs.set(HEALTH, { ...health(), alerted: ['s1'] });
    fake.docs.set(TOUR, published(200));
    await write('a', run({ v: 200, startedAt: 2 }));
    expect(health()).toMatchObject({
      v: 200,
      runs: 1,
      steps: {},
      alerted: [],
    });
  });

  it('never moves back to an older version', async () => {
    fake.docs.set(TOUR, published(200));
    await write('a', run({ v: 200, misses: ['s2'] }));
    await write('b', run({ v: 100, misses: ['s1'] }));
    expect(health()).toMatchObject({
      v: 200,
      runs: 1,
      steps: { s2: { misses: 1, weak: 0 } },
    });
  });

  it('ignores a made-up newer version on a run', async () => {
    await write('a', run({ misses: ['s1'] }));
    await write('b', run({ v: 9999, misses: ['s2'] }));
    expect(health()).toMatchObject({
      v: 100,
      runs: 1,
      steps: { s1: { misses: 1, weak: 0 } },
    });
  });

  it('counts a retried event once', async () => {
    const first = run({ misses: ['s1'] });
    await write('a', first);
    await fire('a', undefined, first);
    expect(health()).toMatchObject({
      runs: 1,
      steps: { s1: { misses: 1, weak: 0 } },
    });
  });

  it('reads nothing for a save that changes no count', async () => {
    await write('a', run({ misses: ['s1', 's2'] }));
    fake.state.healthReads = 0;
    await write('a', run({ furthest: 4, misses: ['s2', 's1'] }));
    expect(fake.state.healthReads).toBe(0);
  });

  it('takes a deleted run out', async () => {
    const only = run({ misses: ['s1'] });
    await write('a', only);
    fake.docs.delete(`${TOUR}/runs/a`);
    await fire('a', only, undefined);
    expect(health()).toMatchObject({ runs: 0, steps: {} });
  });

  it('writes no summary for a Spartboard tour run', async () => {
    await write('a', run({ surface: undefined, misses: ['s1'] }));
    expect(health()).toBeUndefined();
    expect(fake.state.healthReads).toBe(0);
  });

  it('writes no summary for a live tour whose run claims to be web', async () => {
    fake.docs.set(TOUR, published(100, 'spartboard'));
    await write('a', run({ misses: ['s1'] }));
    expect(health()).toBeUndefined();
  });

  it('writes no summary for a tour that is no longer published', async () => {
    fake.docs.delete(TOUR);
    await write('a', run({ misses: ['s1'] }));
    expect(health()).toBeUndefined();
  });

  it('still counts the play when the summary fails', async () => {
    fake.state.failHealth = true;
    await expect(write('a', run({ done: true }))).resolves.toBeUndefined();
    expect(countDocs()).toEqual([{ plays: { inc: 1 }, finished: { inc: 1 } }]);
  });
});

describe('tour play counts', () => {
  it('leaves the old counts doc alone and writes a shard', async () => {
    const old = { plays: 12, finished: 4, linkViews: 3 };
    fake.docs.set(`${TOUR}/stats/counts`, old);
    await write('a', run());
    expect(fake.docs.get(`${TOUR}/stats/counts`)).toEqual(old);
    expect(countDocs()).toEqual([{ plays: { inc: 1 } }]);
  });

  it('counts a retried event once', async () => {
    const first = run();
    await write('a', first);
    clearCounts();
    await fire('a', undefined, first);
    expect(countDocs()).toEqual([]);
  });

  it('counts nothing for a mid-run save', async () => {
    await write('a', run());
    clearCounts();
    await write('a', run({ furthest: 3 }));
    expect(countDocs()).toEqual([]);
  });

  it('stops counting a person who keeps making up new runs', async () => {
    for (let startedAt = 1; startedAt <= 10; startedAt++)
      await write('a', run({ startedAt }));
    clearCounts();
    await write('a', run({ startedAt: 11, done: true }));
    expect(countDocs()).toEqual([]);
    await write('b', run());
    expect(countDocs()).toEqual([{ plays: { inc: 1 } }]);
  });
});
