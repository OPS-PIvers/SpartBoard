import type { LibraryFolder, LibraryFolderPlcSync, Plc } from '@/types';
import { descendantFolderIds } from './folderView';
import { isSourceFolderId } from './sourceFolders';

export type FolderShareMode = 'copy' | 'sync';

export interface FolderShareItem {
  id: string;
  title: string;
  folderId: string | null;
  updatedAt?: number;
}

export interface FolderPlcShareAdapter {
  lockScope: string;
  plcs: Plc[];
  items: FolderShareItem[];
  loadShared: (
    plc: Plc,
    keepRemoved: boolean,
    itemIds: ReadonlySet<string>
  ) => Promise<Map<string, number>>;
  share: (itemIds: string[], plc: Plc) => Promise<string[]>;
  update?: (itemIds: string[], plc: Plc) => Promise<string[]>;
}

export function itemsInFolderTree(
  folderId: string,
  folders: LibraryFolder[],
  items: readonly FolderShareItem[]
): FolderShareItem[] {
  const ids = new Set([folderId, ...descendantFolderIds(folderId, folders)]);
  return items.filter(
    (item) => item.folderId != null && ids.has(item.folderId)
  );
}

export function folderSharePlan(
  items: readonly FolderShareItem[],
  shared: ReadonlyMap<string, number>,
  pushEdits: boolean
): { toShare: string[]; toUpdate: string[] } {
  const toShare: string[] = [];
  const toUpdate: string[] = [];
  for (const item of items) {
    const sharedAt = shared.get(item.id);
    if (sharedAt === undefined) toShare.push(item.id);
    else if (pushEdits && (item.updatedAt ?? 0) > sharedAt)
      toUpdate.push(item.id);
  }
  return { toShare, toUpdate };
}

export function withPlcSync(
  current: readonly LibraryFolderPlcSync[] | undefined,
  plcId: string,
  on: boolean,
  now = Date.now()
): LibraryFolderPlcSync[] {
  const rest = (current ?? []).filter((s) => s.plcId !== plcId);
  return on ? [...rest, { plcId, since: now }] : rest;
}

export const canShareFolder = (folder: LibraryFolder): boolean =>
  !isSourceFolderId(folder.id);

export function syncTargets(
  folders: LibraryFolder[],
  items: readonly FolderShareItem[],
  plcIds: ReadonlySet<string>
): Map<string, FolderShareItem[]> {
  const out = new Map<string, FolderShareItem[]>();
  for (const folder of folders) {
    if (!canShareFolder(folder)) continue;
    for (const sync of folder.plcSync ?? []) {
      if (!plcIds.has(sync.plcId)) continue;
      const list = out.get(sync.plcId) ?? [];
      for (const item of itemsInFolderTree(folder.id, folders, items)) {
        if (!list.some((i) => i.id === item.id)) list.push(item);
      }
      out.set(sync.plcId, list);
    }
  }
  return out;
}

export async function shareEach(
  itemIds: readonly string[],
  run: (id: string) => Promise<unknown>,
  logScope: string
): Promise<string[]> {
  const failed: string[] = [];
  for (const id of itemIds) {
    try {
      await run(id);
    } catch (err) {
      failed.push(id);
      console.warn(`[${logScope}] share failed`, id, err);
    }
  }
  return failed;
}

type PlcEntry = { id: string; data: Record<string, unknown> };

export const presentEntries = (
  entries: readonly PlcEntry[],
  keepRemoved: boolean
): PlcEntry[] => entries.filter((e) => keepRemoved || e.data.deletedAt == null);

export function syncGroupFolderAdapter<
  T extends { id: string; title: string },
>({
  plcs,
  items,
  folderOf,
  syncGroupOf,
  loadEntries,
  shareOne,
  refresh = (current) => Promise.resolve(current),
  logScope,
}: {
  plcs: Plc[];
  items: readonly T[];
  refresh?: (items: readonly T[]) => Promise<readonly T[]>;
  folderOf: (item: T) => string | null;
  syncGroupOf: (item: T) => string | undefined;
  loadEntries: (plc: Plc) => Promise<PlcEntry[]>;
  shareOne: (item: T, plc: Plc) => Promise<void>;
  logScope: string;
}): FolderPlcShareAdapter {
  const byId = new Map(items.map((i) => [i.id, i]));
  const fresh = new Map<string, T>();
  return {
    lockScope: logScope,
    plcs,
    items: items.map((i) => ({
      id: i.id,
      title: i.title,
      folderId: folderOf(i),
    })),
    loadShared: async (plc, keepRemoved, itemIds) => {
      const groups = new Set(
        presentEntries(await loadEntries(plc), keepRemoved).map(
          (e) => e.data.syncGroupId
        )
      );
      const shared = new Map<string, number>();
      for (const item of await refresh(
        items.filter((i) => itemIds.has(i.id))
      )) {
        fresh.set(item.id, item);
        const group = syncGroupOf(item);
        if (group && groups.has(group)) shared.set(item.id, Infinity);
      }
      return shared;
    },
    share: (itemIds, plc) =>
      shareEach(
        itemIds,
        async (id) => {
          const item = fresh.get(id) ?? byId.get(id);
          if (item) await shareOne(item, plc);
        },
        logScope
      ),
  };
}

export interface FolderPlcShareProp<T> {
  plcs: Plc[];
  shareOne: (item: T, plcId: string) => Promise<void>;
}

export function copyEntryFolderAdapter<
  T extends { id: string; title: string; updatedAt?: number },
>({
  plcs,
  items,
  folderOf,
  loadEntries,
  shareOne,
  updateOne,
  logScope,
}: {
  plcs: Plc[];
  items: readonly T[];
  folderOf: (item: T) => string | null;
  loadEntries: (plc: Plc) => Promise<PlcEntry[]>;
  shareOne: (item: T, plc: Plc) => Promise<void>;
  updateOne: (item: T, plc: Plc) => Promise<void>;
  logScope: string;
}): FolderPlcShareAdapter {
  const byId = new Map(items.map((i) => [i.id, i]));
  const each =
    (run: (item: T, plc: Plc) => Promise<void>) =>
    (itemIds: string[], plc: Plc) =>
      shareEach(
        itemIds,
        async (id) => {
          const item = byId.get(id);
          if (item) await run(item, plc);
        },
        logScope
      );
  return {
    lockScope: logScope,
    plcs,
    items: items.map((i) => ({
      id: i.id,
      title: i.title,
      folderId: folderOf(i),
      updatedAt: i.updatedAt,
    })),
    loadShared: async (plc, keepRemoved) =>
      new Map(
        presentEntries(await loadEntries(plc), keepRemoved).map((e) => [
          e.id,
          e.data.deletedAt != null
            ? Infinity
            : typeof e.data.updatedAt === 'number'
              ? e.data.updatedAt
              : 0,
        ])
      ),
    share: each(shareOne),
    update: each(updateOne),
  };
}
