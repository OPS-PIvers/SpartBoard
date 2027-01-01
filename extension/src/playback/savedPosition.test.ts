import { describe, expect, it } from 'vitest';
import type { TourRun } from '@/components/tours/tourRunLog';
import type { TourListCache } from '../tourList';
import {
  createSavedPositions,
  landingIndex,
  POSITION_KEPT_MS,
  positionAt,
} from './savedPosition';

const PAGE = 'https://app.example/grades';
const run: TourRun = {
  v: 5,
  startedAt: 100,
  furthest: 2,
  done: false,
  misses: [],
  surface: 'web',
  weak: [],
};
const at = { index: 2, steps: 3, page: PAGE, first: 1 };

function setup() {
  const store = new Map<string, unknown>();
  const world = {
    now: 1000,
    list: undefined as TourListCache | undefined,
    running: new Set<string>(),
  };
  const positions = createSavedPositions({
    load: (key) => Promise.resolve(store.get(key)),
    loadAll: () => Promise.resolve(Object.fromEntries(store)),
    save: (entries) => {
      for (const [k, v] of Object.entries(entries))
        store.set(k, JSON.parse(JSON.stringify(v)));
      return Promise.resolve();
    },
    remove: (keys) => {
      keys.forEach((k) => store.delete(k));
      return Promise.resolve();
    },
    list: () => Promise.resolve(world.list),
    isRunning: (setId) => Promise.resolve(world.running.has(setId)),
    now: () => world.now,
  });
  const listed = (version: number, fetchedAt: number, id = 'set1') => {
    world.list = {
      at: fetchedAt,
      admin: false,
      tours: [{ id, title: 'T', host: 'app.example', steps: 3, version }],
    };
  };
  return { store, world, positions, listed };
}

describe('saved positions', () => {
  it('gives back what it kept, with the run to carry on', async () => {
    const { positions, listed } = setup();
    await positions.save('set1', at, run);
    listed(5, 2000);
    expect(await positions.read('set1')).toEqual({
      ...at,
      v: 5,
      at: 1000,
      run,
    });
    expect(await positions.stopped()).toEqual({ set1: at });
  });

  it('drops a position when the tour was published again', async () => {
    const { positions, listed, store } = setup();
    await positions.save('set1', at, run);
    listed(6, 500);
    expect(await positions.read('set1')).toBeNull();
    expect(store.size).toBe(0);
  });

  it('drops a position when the tour left the list', async () => {
    const { positions, listed, store } = setup();
    await positions.save('set1', at, run);
    listed(5, 2000, 'other');
    expect(await positions.stopped()).toEqual({});
    expect(store.size).toBe(0);
  });

  it('keeps a position newer than a list that does not know the tour yet', async () => {
    const { positions, listed } = setup();
    await positions.save('set1', at, run);
    listed(4, 500);
    expect(await positions.read('set1')).not.toBeNull();
    listed(5, 500, 'other');
    expect(await positions.read('set1')).not.toBeNull();
  });

  it('drops a position after 14 days', async () => {
    const { positions, world, store } = setup();
    await positions.save('set1', at, run);
    world.now += POSITION_KEPT_MS;
    expect(await positions.read('set1')).not.toBeNull();
    world.now += 1;
    expect(await positions.read('set1')).toBeNull();
    expect(store.size).toBe(0);
  });

  it('leaves a tour that is still playing off the panel', async () => {
    const { positions, world } = setup();
    await positions.save('set1', at, run);
    world.running.add('set1');
    expect(await positions.stopped()).toEqual({});
    expect(await positions.read('set1')).not.toBeNull();
  });

  it('drops a record it cannot read and leaves other keys alone', async () => {
    const { positions, store } = setup();
    store.set('wt:resume:set1', { ...at, v: 5, at: 1000, run, index: 9 });
    store.set('wt:list', { at: 1 });
    expect(await positions.stopped()).toEqual({});
    expect([...store.keys()]).toEqual(['wt:list']);
  });
});

describe('where Resume lands', () => {
  it("is the exact step on its page, and the first step of that page's run elsewhere", () => {
    const pos = positionAt([PAGE, 'https://x.example/', PAGE, PAGE], 3);
    expect(pos).toEqual({ index: 3, steps: 4, page: PAGE, first: 2 });
    if (!pos) return;
    expect(landingIndex(pos, PAGE)).toBe(3);
    expect(landingIndex(pos, 'https://x.example/')).toBe(2);
    expect(landingIndex(pos, undefined)).toBe(2);
  });
});
