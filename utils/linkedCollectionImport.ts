import type {
  Dashboard,
  DashboardShareRole,
  LinkedCollection,
  LinkedCollectionBoard,
  LinkedCollectionSection,
  SharedBoardIntendedMode,
} from '@/types';
import { importedConnections } from '@/utils/dashboardSanitize';

export const LINKED_COLLECTION_SHARE_PREFIX = '/share/collection/';

export const parseLinkedCollectionPath = (path: string): string | null => {
  if (!path.startsWith(LINKED_COLLECTION_SHARE_PREFIX)) return null;
  const id = path.slice(LINKED_COLLECTION_SHARE_PREFIX.length).split('/')[0];
  if (!id) return null;
  try {
    return decodeURIComponent(id);
  } catch {
    return null;
  }
};

export const sharedBoardBelongsToLink = (
  board: {
    linkedCollectionId?: string;
    intendedMode?: SharedBoardIntendedMode;
  },
  link: Pick<LinkedCollection, 'linkId' | 'mode'>
): boolean =>
  board.linkedCollectionId === link.linkId && board.intendedMode === link.mode;

const str = (value: unknown, max = 200): string | undefined =>
  typeof value === 'string' && value.trim()
    ? value.trim().slice(0, max)
    : undefined;
const num = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

export const safeStyleValue = (value: unknown): string | undefined =>
  str(value, 50);

export const safeName = (value: unknown, fallback: string): string =>
  str(value) ?? fallback;

export const uniqueLinkedBoards = (
  boards: unknown
): LinkedCollectionBoard[] => {
  if (!Array.isArray(boards)) return [];
  const seen = new Set<string>();
  const result: LinkedCollectionBoard[] = [];
  for (const raw of boards as Record<string, unknown>[]) {
    const shareId = str(raw?.shareId);
    if (!shareId || seen.has(shareId)) continue;
    seen.add(shareId);
    const sectionId = str(raw.sectionId);
    result.push({
      shareId,
      name: str(raw.name) ?? '',
      order: num(raw.order),
      ...(sectionId ? { sectionId } : {}),
    });
  }
  return result.sort((a, b) => a.order - b.order);
};

export const orderSectionsParentsFirst = (
  sections: unknown
): LinkedCollectionSection[] => {
  if (!Array.isArray(sections)) return [];
  const byId = new Map<string, LinkedCollectionSection>();
  for (const raw of sections as Record<string, unknown>[]) {
    const id = str(raw?.id);
    if (!id || byId.has(id)) continue;
    const color = safeStyleValue(raw.color);
    byId.set(id, {
      id,
      name: str(raw.name) ?? '',
      parentId: str(raw.parentId) ?? null,
      order: num(raw.order),
      ...(color ? { color } : {}),
    });
  }
  const unique = [...byId.values()].sort((a, b) => a.order - b.order);

  const placed = new Set<string>();
  const result: LinkedCollectionSection[] = [];
  const place = (parentId: string | null) => {
    for (const s of unique) {
      if (placed.has(s.id) || s.parentId !== parentId) continue;
      placed.add(s.id);
      result.push(s);
      place(s.id);
    }
  };
  place(null);
  for (const s of unique) {
    if (placed.has(s.id)) continue;
    placed.add(s.id);
    result.push({ ...s, parentId: null });
    place(s.id);
  }
  return result;
};

export const freeLinkedBoardId = (
  shareId: string,
  takenIds?: ReadonlySet<string>
): string => {
  const base = `linked-${shareId}`;
  if (!takenIds?.has(base)) return base;
  let n = 2;
  while (takenIds.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
};

export const linkedBoardFromShare = (
  entry: LinkedCollectionBoard,
  snap: Dashboard & { originalAuthor?: string },
  opts: {
    uid: string;
    role: Exclude<DashboardShareRole, 'owner'>;
    fallbackName: string;
    order: number;
    takenIds?: ReadonlySet<string>;
  }
): Dashboard => ({
  id: freeLinkedBoardId(entry.shareId, opts.takenIds),
  name: safeName(entry.name, safeName(snap.name, opts.fallbackName)),
  background: snap.background,
  widgets: snap.widgets ?? [],
  globalStyle: snap.globalStyle,
  settings: snap.settings,
  ...importedConnections(snap.connections),
  isDefault: false,
  createdAt: Date.now(),
  order: opts.order,
  linkedShareId: entry.shareId,
  linkedShareRole: snap.originalAuthor === opts.uid ? 'owner' : opts.role,
  linkedShareHostUid: snap.linkedShareHostUid,
  linkedShareEnded: false,
});
