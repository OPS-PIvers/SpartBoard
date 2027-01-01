import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Firestore } from 'firebase/firestore';
import type { Dashboard, WidgetData } from '@/types';

const { store, failReads, batchSizes } = vi.hoisted(() => {
  const failReads: { with: Error | null } = { with: null };
  return {
    store: new Map<string, Record<string, unknown>>(),
    failReads,
    batchSizes: [] as number[],
  };
});

vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...segments: string[]) => segments.join('/'),
  doc: (col: string, id: string) => `${col}/${id}`,
  where: (field: string, _op: string, value: unknown) => ({ field, value }),
  query: (col: string, filter: { field: string; value: unknown }) => ({
    col,
    filter,
  }),
  getDocsFromServer: ({
    col,
    filter,
  }: {
    col: string;
    filter: { field: string; value: unknown };
  }) =>
    failReads.with
      ? Promise.reject(failReads.with)
      : Promise.resolve({
          docs: [...store]
            .filter(
              ([path, data]) =>
                path.slice(0, path.lastIndexOf('/')) === col &&
                data[filter.field] === filter.value
            )
            .map(([path, data]) => ({
              id: path.slice(path.lastIndexOf('/') + 1),
              data: () => data,
            })),
        }),
  writeBatch: () => {
    const writes: Array<[string, Record<string, unknown>]> = [];
    return {
      set: (path: string, data: Record<string, unknown>) =>
        writes.push([path, data]),
      commit: () => {
        batchSizes.push(writes.length);
        writes.forEach(([path, data]) => store.set(path, data));
        return Promise.resolve();
      },
    };
  },
}));

import { keepOwnDrawings } from './keepOwnDrawings';

const db = {} as Firestore;
const drawing = (config: Record<string, unknown> = {}) =>
  ({
    id: 'w1',
    type: 'drawing',
    config: {
      subcollectionMigrated: true,
      pages: [{ id: 'p1' }, { id: 'p2' }],
      ...config,
    },
  }) as unknown as WidgetData;
const board = (overrides: Partial<Dashboard> = {}): Dashboard => ({
  id: 'mine',
  name: 'B',
  background: '',
  createdAt: 1,
  widgets: [drawing(), { id: 'c', type: 'clock' } as WidgetData],
  linkedShareRole: 'collaborator',
  linkedShareHostUid: 'host',
  linkedShareHostDashboardId: 'hb',
  ...overrides,
});
const HOST = 'users/host/dashboards/hb/drawings/w1/pages';
const OWN = 'users/me/dashboards/mine/drawings/w1/pages';
const onOwnBoard = () => [...store.keys()].filter((p) => p.startsWith(OWN));

beforeEach(() => {
  store.clear();
  batchSizes.length = 0;
  failReads.with = null;
});

describe('keepOwnDrawings', () => {
  it('copies only this teacher’s objects from every page and leaves the host’s', async () => {
    store.set(`${HOST}/p1/objects/a`, { id: 'a', z: 1, authorUid: 'me' });
    store.set(`${HOST}/p1/objects/b`, { id: 'b', z: 2, authorUid: 'other' });
    store.set(`${HOST}/p1/objects/c`, { id: 'c', z: 3 });
    store.set(`${HOST}/p2/objects/d`, { id: 'd', z: 1, authorUid: 'me' });
    await keepOwnDrawings(db, 'me', board());
    expect(onOwnBoard()).toEqual([
      `${OWN}/p1/objects/a`,
      `${OWN}/p2/objects/d`,
    ]);
    expect(store.get(`${OWN}/p1/objects/a`)).toEqual({ id: 'a', z: 1 });
    expect(store.size).toBe(6);
  });

  it('splits a large page into batches', async () => {
    for (let i = 0; i < 451; i += 1) {
      store.set(`${HOST}/p1/objects/o${i}`, { z: i, authorUid: 'me' });
    }
    await keepOwnDrawings(db, 'me', board());
    expect(batchSizes).toEqual([450, 1]);
  });

  it('splits a heavy page so no batch nears the 10 MiB request limit', async () => {
    const src = 'é'.repeat(450_000);
    for (let i = 0; i < 12; i += 1) {
      store.set(`${HOST}/p1/objects/o${i}`, { z: i, src, authorUid: 'me' });
    }
    await keepOwnDrawings(db, 'me', board());
    expect(batchSizes).toEqual([4, 4, 4]);
    expect(onOwnBoard()).toHaveLength(12);
  });

  it.each([
    ['a viewer', { linkedShareRole: 'viewer' as const }],
    ['the host', { linkedShareRole: 'owner' as const }],
    ['an ended share', { linkedShareEnded: true }],
    ['an older share', { linkedShareHostDashboardId: null }],
    [
      'a drawing still in the widget',
      { widgets: [drawing({ subcollectionMigrated: undefined })] },
    ],
  ])('reads nothing for %s', async (_who, overrides) => {
    failReads.with = new Error('read');
    await expect(
      keepOwnDrawings(db, 'me', board(overrides))
    ).resolves.toBeUndefined();
  });

  it('lets a teacher leave when the pages can no longer be read', async () => {
    failReads.with = Object.assign(new Error('no'), {
      code: 'permission-denied',
    });
    await expect(keepOwnDrawings(db, 'me', board())).resolves.toBeUndefined();
    expect(store.size).toBe(0);
  });

  it('fails on any other error', async () => {
    failReads.with = Object.assign(new Error('offline'), {
      code: 'unavailable',
    });
    await expect(keepOwnDrawings(db, 'me', board())).rejects.toThrow('offline');
  });
});
