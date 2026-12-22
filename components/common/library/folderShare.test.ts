import { describe, expect, it, vi } from 'vitest';
import type { LibraryFolder, Plc } from '@/types';
import {
  copyEntryFolderAdapter,
  folderSharePlan,
  itemsInFolderTree,
  shareEach,
  syncGroupFolderAdapter,
  syncTargets,
  withPlcSync,
} from './folderShare';

const folder = (
  id: string,
  parentId: string | null,
  extra: Partial<LibraryFolder> = {}
): LibraryFolder => ({
  id,
  name: id,
  parentId,
  order: 0,
  createdAt: 0,
  ...extra,
});

const folders = [
  folder('a', null),
  folder('a1', 'a'),
  folder('a1x', 'a1'),
  folder('b', null),
];
const items = [
  { id: 'q1', title: 'One', folderId: 'a' },
  { id: 'q2', title: 'Two', folderId: 'a1x' },
  { id: 'q3', title: 'Three', folderId: 'b' },
  { id: 'q4', title: 'Four', folderId: null },
];
const plc = { id: 'p1', name: 'Team' } as Plc;

describe('itemsInFolderTree', () => {
  it('takes items in the folder and every subfolder only', () => {
    expect(itemsInFolderTree('a', folders, items).map((i) => i.id)).toEqual([
      'q1',
      'q2',
    ]);
    expect(itemsInFolderTree('a1', folders, items).map((i) => i.id)).toEqual([
      'q2',
    ]);
  });
});

describe('folderSharePlan', () => {
  const shared = new Map([['q1', 100]]);
  const list = [
    { id: 'q1', title: '', folderId: 'a', updatedAt: 200 },
    { id: 'q2', title: '', folderId: 'a', updatedAt: 50 },
  ];
  it('shares only unshared items for Copy', () => {
    expect(folderSharePlan(list, shared, false)).toEqual({
      toShare: ['q2'],
      toUpdate: [],
    });
  });
  it('also pushes newer edits for Sync', () => {
    expect(folderSharePlan(list, shared, true)).toEqual({
      toShare: ['q2'],
      toUpdate: ['q1'],
    });
  });
});

describe('withPlcSync', () => {
  it('adds once and removes', () => {
    const on = withPlcSync([{ plcId: 'p1', since: 1 }], 'p1', true, 5);
    expect(on).toEqual([{ plcId: 'p1', since: 5 }]);
    expect(withPlcSync(on, 'p1', false, 6)).toEqual([]);
  });
});

describe('syncTargets', () => {
  it('collects items of synced folders for PLCs the teacher still has', () => {
    const synced = [
      folder('a', null, { plcSync: [{ plcId: 'p1', since: 1 }] }),
      folder('a1', 'a'),
      folder('a1x', 'a1', { plcSync: [{ plcId: 'p1', since: 1 }] }),
      folder('b', null, { plcSync: [{ plcId: 'gone', since: 1 }] }),
    ];
    const targets = syncTargets(synced, items, new Set(['p1']));
    expect([...targets.keys()]).toEqual(['p1']);
    expect(targets.get('p1')?.map((i) => i.id)).toEqual(['q1', 'q2']);
  });

  it('never syncs a pinned source folder', () => {
    const pinned = [
      folder('source:district', null, {
        plcSync: [{ plcId: 'p1', since: 1 }],
      }),
    ];
    const list = [{ id: 'd', title: '', folderId: 'source:district' }];
    expect(syncTargets(pinned, list, new Set(['p1'])).size).toBe(0);
  });
});

describe('shareEach', () => {
  it('keeps going after a failure and reports failed ids', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const run = vi.fn((id: string) =>
      id === 'x' ? Promise.reject(new Error('no')) : Promise.resolve()
    );
    expect(await shareEach(['a', 'x', 'b'], run, 'test')).toEqual(['x']);
    expect(run).toHaveBeenCalledTimes(3);
    warn.mockRestore();
  });
});

describe('syncGroupFolderAdapter', () => {
  it('reads shared items from the PLC entries by sync group', async () => {
    const adapter = syncGroupFolderAdapter({
      plcs: [plc],
      items: [
        { id: 'v1', title: 'V1', folderId: 'a', group: 'g1' },
        { id: 'v2', title: 'V2', folderId: 'a', group: undefined },
        { id: 'v3', title: 'V3', folderId: 'a', group: 'g2' },
      ],
      folderOf: (i) => i.folderId,
      syncGroupOf: (i) => i.group,
      loadEntries: () =>
        Promise.resolve([
          { id: 'e1', data: { syncGroupId: 'g1' } },
          { id: 'e2', data: { syncGroupId: 'g2', deletedAt: 5 } },
        ]),
      shareOne: () => Promise.resolve(),
      logScope: 'test',
    });
    expect([
      ...(
        await adapter.loadShared(plc, false, new Set(['v1', 'v2', 'v3']))
      ).keys(),
    ]).toEqual(['v1']);
    expect([
      ...(
        await adapter.loadShared(plc, true, new Set(['v1', 'v2', 'v3']))
      ).keys(),
    ]).toEqual(['v1', 'v3']);
    expect(adapter.update).toBeUndefined();
  });
});

describe('copyEntryFolderAdapter', () => {
  it('uses entry ids and their updatedAt, and routes updates', async () => {
    const updateOne = vi.fn(() => Promise.resolve());
    const adapter = copyEntryFolderAdapter({
      plcs: [plc],
      items: [{ id: 's1', title: 'S1', updatedAt: 9, folderId: 'a' }],
      folderOf: (i) => i.folderId,
      loadEntries: () =>
        Promise.resolve([
          { id: 's1', data: { updatedAt: 4 } },
          { id: 's2', data: { updatedAt: 4, deletedAt: 6 } },
        ]),
      shareOne: () => Promise.resolve(),
      updateOne,
      logScope: 'test',
    });
    expect(await adapter.loadShared(plc, false, new Set(['s1']))).toEqual(
      new Map([['s1', 4]])
    );
    expect(await adapter.loadShared(plc, true, new Set(['s1']))).toEqual(
      new Map([
        ['s1', 4],
        ['s2', Infinity],
      ])
    );
    expect(await adapter.update?.(['s1'], plc)).toEqual([]);
    expect(updateOne).toHaveBeenCalledTimes(1);
  });
});
