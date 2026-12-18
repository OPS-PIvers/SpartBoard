import type { LibraryFolder } from '@/types';
import type { LibrarySortDir } from './types';
import { isSourceFolderId } from './sourceFolders';

export type LibraryLocation =
  | { kind: 'folder'; folderId: string | null }
  | { kind: 'all' }
  | { kind: 'recent' };

export const ROOT_LOCATION: LibraryLocation = {
  kind: 'folder',
  folderId: null,
};

export const RECENT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
export const RECENT_LIMIT = 25;

export const NEW_FOLDER_NAME = 'New folder';
export const BREADCRUMB_MAX_LEVELS = 3;

export type ItemNoun = readonly [one: string, other: string];

export interface FolderIndex {
  byId: Map<string, LibraryFolder>;
  childrenOf: Map<string | null, LibraryFolder[]>;
}

export function buildFolderIndex(folders: LibraryFolder[]): FolderIndex {
  const byId = new Map<string, LibraryFolder>();
  for (const f of folders) byId.set(f.id, f);
  const childrenOf = new Map<string | null, LibraryFolder[]>();
  for (const f of folders) {
    const parent =
      f.parentId != null && byId.has(f.parentId) ? f.parentId : null;
    const bucket = childrenOf.get(parent);
    if (bucket) bucket.push(f);
    else childrenOf.set(parent, [f]);
  }
  const reached = new Set<string>();
  const markFrom = (parent: string | null) => {
    for (const k of childrenOf.get(parent) ?? []) {
      if (reached.has(k.id)) continue;
      reached.add(k.id);
      markFrom(k.id);
    }
  };
  markFrom(null);
  for (const start of [...folders].sort((a, b) => a.order - b.order)) {
    if (reached.has(start.id)) continue;
    const seen = new Set<string>();
    let f = start;
    while (!seen.has(f.id)) {
      seen.add(f.id);
      const up = f.parentId != null ? byId.get(f.parentId) : undefined;
      if (!up) break;
      f = up;
    }
    const bucket = childrenOf.get(f.parentId);
    const at = bucket ? bucket.indexOf(f) : -1;
    if (at !== -1) bucket?.splice(at, 1);
    const top = childrenOf.get(null);
    if (top) top.push(f);
    else childrenOf.set(null, [f]);
    reached.add(f.id);
    markFrom(f.id);
  }
  return { byId, childrenOf };
}

export function folderPath(
  folderId: string | null,
  index: FolderIndex
): LibraryFolder[] {
  const path: LibraryFolder[] = [];
  const seen = new Set<string>();
  const top = new Set(index.childrenOf.get(null) ?? []);
  let cursor = folderId;
  while (cursor != null && !seen.has(cursor)) {
    seen.add(cursor);
    const folder = index.byId.get(cursor);
    if (!folder) break;
    path.unshift(folder);
    if (top.has(folder)) break;
    cursor = folder.parentId;
  }
  return path;
}

export function subtreeFolderIds(
  folderId: string | null,
  index: FolderIndex
): Set<string | null> {
  const ids = new Set<string | null>([folderId]);
  const stack = [folderId];
  while (stack.length > 0) {
    const id = stack.pop() ?? null;
    for (const child of index.childrenOf.get(id) ?? []) {
      if (ids.has(child.id)) continue;
      ids.add(child.id);
      stack.push(child.id);
    }
  }
  return ids;
}

export function descendantFolderIds(
  rootId: string,
  folders: LibraryFolder[]
): string[] {
  const ids = subtreeFolderIds(rootId, buildFolderIndex(folders));
  ids.delete(rootId);
  return [...ids].filter((id): id is string => id !== null);
}

export function effectiveFolderId(
  folderId: string | null | undefined,
  index: FolderIndex
): string | null {
  return folderId != null && index.byId.has(folderId) ? folderId : null;
}

export interface FolderTotals {
  folders: number;
  items: number;
}

export function folderTotals(
  index: FolderIndex,
  itemFolderIds: (string | null)[]
): Map<string, FolderTotals> {
  const direct = new Map<string, number>();
  for (const id of itemFolderIds) {
    if (id != null) direct.set(id, (direct.get(id) ?? 0) + 1);
  }
  const totals = new Map<string, FolderTotals>();
  const visiting = new Set<string>();
  const visit = (folder: LibraryFolder): FolderTotals => {
    const cached = totals.get(folder.id);
    if (cached) return cached;
    if (visiting.has(folder.id)) return { folders: 0, items: 0 };
    visiting.add(folder.id);
    let folders = 0;
    let items = direct.get(folder.id) ?? 0;
    for (const child of index.childrenOf.get(folder.id) ?? []) {
      const sub = visit(child);
      folders += 1 + sub.folders;
      items += sub.items;
    }
    const result = { folders, items };
    totals.set(folder.id, result);
    return result;
  };
  for (const folder of index.byId.values()) visit(folder);
  return totals;
}

const plural = (n: number, noun: ItemNoun): string =>
  `${n} ${n === 1 ? noun[0] : noun[1]}`;

export function formatFolderTotals(
  totals: FolderTotals,
  noun: ItemNoun
): string {
  const parts: string[] = [];
  if (totals.folders > 0)
    parts.push(plural(totals.folders, ['folder', 'folders']));
  if (totals.items > 0 || totals.folders > 0)
    parts.push(plural(totals.items, noun));
  return parts.length === 0 ? 'Empty' : parts.join(' · ');
}

const NAME_SORT_KEYS = new Set(['title', 'name']);
const DATE_SORT_KEYS = new Set([
  'updated',
  'updatedAt',
  'created',
  'createdAt',
  'recent',
]);

const nameCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export function sortFolders(
  folders: LibraryFolder[],
  sort: { key: string; dir: LibrarySortDir }
): LibraryFolder[] {
  const sign = sort.dir === 'desc' ? -1 : 1;
  const pinned = folders
    .filter((f) => isSourceFolderId(f.id))
    .sort((a, b) => a.order - b.order);
  const copy = folders.filter((f) => !isSourceFolderId(f.id));
  if (NAME_SORT_KEYS.has(sort.key)) {
    copy.sort((a, b) => sign * nameCollator.compare(a.name, b.name));
  } else if (DATE_SORT_KEYS.has(sort.key)) {
    copy.sort(
      (a, b) =>
        sign * ((a.updatedAt ?? a.createdAt) - (b.updatedAt ?? b.createdAt))
    );
  } else {
    copy.sort((a, b) => a.order - b.order);
  }
  return [...pinned, ...copy];
}

export type BreadcrumbEntry =
  | { kind: 'root' }
  | { kind: 'folder'; folder: LibraryFolder }
  | { kind: 'gap'; hidden: LibraryFolder[] };

export function breadcrumbEntries(path: LibraryFolder[]): BreadcrumbEntry[] {
  const entries: BreadcrumbEntry[] = [{ kind: 'root' }];
  if (path.length <= BREADCRUMB_MAX_LEVELS) {
    for (const folder of path) entries.push({ kind: 'folder', folder });
    return entries;
  }
  const keep = BREADCRUMB_MAX_LEVELS - 1;
  entries.push({ kind: 'gap', hidden: path.slice(0, path.length - keep) });
  for (const folder of path.slice(path.length - keep)) {
    entries.push({ kind: 'folder', folder });
  }
  return entries;
}

export function folderPathLabel(path: LibraryFolder[]): string {
  return path.map((f) => f.name).join(' › ');
}

export function pickRecent<T>(
  items: T[],
  recentAt: (item: T) => number | null | undefined,
  now: number
): T[] {
  const cutoff = now - RECENT_WINDOW_MS;
  return items
    .map((item) => ({ item, at: recentAt(item) ?? 0 }))
    .filter((entry) => entry.at >= cutoff)
    .sort((a, b) => b.at - a.at)
    .slice(0, RECENT_LIMIT)
    .map((entry) => entry.item);
}

export function locationKey(location: LibraryLocation): string {
  if (location.kind === 'folder') return location.folderId ?? 'root';
  return `:${location.kind}`;
}

export function parseLocationKey(
  key: string | null | undefined
): LibraryLocation {
  if (key == null || key === 'root' || key === '') return ROOT_LOCATION;
  if (key === ':all') return { kind: 'all' };
  if (key === ':recent') return { kind: 'recent' };
  return { kind: 'folder', folderId: key };
}

export function sameLocation(a: LibraryLocation, b: LibraryLocation): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'folder' && b.kind === 'folder')
    return a.folderId === b.folderId;
  return true;
}

export function latestAssignedAt<A extends { createdAt?: number }>(
  assignments: A[],
  itemId: (assignment: A) => string | null | undefined
): Map<string, number> {
  const latest = new Map<string, number>();
  for (const a of assignments) {
    const id = itemId(a);
    if (!id || typeof a.createdAt !== 'number') continue;
    if (a.createdAt > (latest.get(id) ?? 0)) latest.set(id, a.createdAt);
  }
  return latest;
}

export interface FolderDropHint {
  folderId: string;
  place: 'before' | 'after';
}

export function folderDropIndex(
  siblingIds: readonly string[],
  fromId: string,
  hint: FolderDropHint
): number | null {
  const from = siblingIds.indexOf(fromId);
  const over = siblingIds.indexOf(hint.folderId);
  if (from < 0 || over < 0) return null;
  let to = hint.place === 'after' ? over + 1 : over;
  if (from < to) to -= 1;
  return to === from ? null : to;
}
