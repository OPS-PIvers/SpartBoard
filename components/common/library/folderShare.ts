// Share a whole library folder with a PLC, once (Copy) or kept in sync (Sync).
import type { LibraryFolder, LibraryFolderPlcSync, Plc } from '@/types';
import { descendantFolderIds } from './folderView';
import { isSourceFolderId } from './sourceFolders';

export type FolderShareMode = 'copy' | 'sync';

/** One item a library files in its folders, as folder sharing sees it. */
export interface FolderShareItem {
  id: string;
  title: string;
  folderId: string | null;
  /** Epoch ms of the teacher's last edit; Sync pushes edits newer than the shared copy. */
  updatedAt?: number;
}

/** A library's existing per-item PLC share paths, handed to the shared folder share flow. */
export interface FolderPlcShareAdapter {
  /** PLCs the teacher can share content with. */
  plcs: Plc[];
  /** Every item the teacher owns in this library, with its folder. */
  items: FolderShareItem[];
  /** Item ids already in the PLC, from any member, with the shared copy's last update; `keepRemoved` counts copies the team removed. */
  loadShared: (plc: Plc, keepRemoved: boolean) => Promise<Map<string, number>>;
  /** Shares items with the PLC through the library's own share path; resolves to the ids that failed. */
  share: (itemIds: string[], plc: Plc) => Promise<string[]>;
  /** Pushes newer edits to shared copies; resolves to the ids that failed. Omit when shares already follow edits. */
  update?: (itemIds: string[], plc: Plc) => Promise<string[]>;
}

/** Ids of every item filed in the folder or any of its subfolders. */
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

/** What a share pass must do: items to share and shared items with newer edits. */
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

/** The folder's sync list with this PLC turned on or off. */
export function withPlcSync(
  current: readonly LibraryFolderPlcSync[] | undefined,
  plcId: string,
  on: boolean,
  now = Date.now()
): LibraryFolderPlcSync[] {
  const rest = (current ?? []).filter((s) => s.plcId !== plcId);
  return on ? [...rest, { plcId, since: now }] : rest;
}

/** Folders a teacher can share: their own, not the pinned source folders. */
export const canShareFolder = (folder: LibraryFolder): boolean =>
  !isSourceFolderId(folder.id);

/** Sync work for every synced folder: PLC id to the items it should hold. */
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

/** Runs one share per item in order and collects the ids that failed. */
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

/** Entries a share pass treats as present: live ones, plus removed ones when Sync must not revive them. */
export const presentEntries = (
  entries: readonly PlcEntry[],
  keepRemoved: boolean
): PlcEntry[] => entries.filter((e) => keepRemoved || e.data.deletedAt == null);

/** Adapter for a library whose PLC shares are synced groups (edits already reach the PLC). */
export function syncGroupFolderAdapter<
  T extends { id: string; title: string },
>({
  plcs,
  items,
  folderOf,
  syncGroupOf,
  loadEntries,
  shareOne,
  logScope,
}: {
  plcs: Plc[];
  items: readonly T[];
  folderOf: (item: T) => string | null;
  syncGroupOf: (item: T) => string | undefined;
  /** Every entry in this PLC library, removed ones included. */
  loadEntries: (plc: Plc) => Promise<PlcEntry[]>;
  shareOne: (item: T, plc: Plc) => Promise<void>;
  logScope: string;
}): FolderPlcShareAdapter {
  const byId = new Map(items.map((i) => [i.id, i]));
  return {
    plcs,
    items: items.map((i) => ({
      id: i.id,
      title: i.title,
      folderId: folderOf(i),
    })),
    loadShared: async (plc, keepRemoved) => {
      const groups = new Set(
        presentEntries(await loadEntries(plc), keepRemoved).map(
          (e) => e.data.syncGroupId
        )
      );
      const shared = new Map<string, number>();
      for (const item of items) {
        const group = syncGroupOf(item);
        if (group && groups.has(group)) shared.set(item.id, Infinity);
      }
      return shared;
    },
    share: (itemIds, plc) =>
      shareEach(
        itemIds,
        async (id) => {
          const item = byId.get(id);
          if (item) await shareOne(item, plc);
        },
        logScope
      ),
  };
}

/** What a widget hands its library so folders can be shared with a PLC. */
export interface FolderPlcShareProp<T> {
  plcs: Plc[];
  shareOne: (item: T, plcId: string) => Promise<void>;
}

/** Adapter for a library whose PLC entry is a copy keyed by the item id; Sync pushes newer edits. */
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
  /** Every entry in this PLC library, removed ones included. */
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
          // A removed copy stays removed: Sync pushes no edits to it.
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
