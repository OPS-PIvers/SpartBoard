import { targetsNobody } from '@/utils/districtLibraryTargeting';
import type {
  DistrictLibraryFolder,
  DistrictLibraryFolderAudiences,
  DistrictLibraryItem,
  DistrictLibraryTargeting,
} from '@/types/districtLibrary';

export const DISTRICT_FOLDERS_DOC = 'folders';
export const DISTRICT_AUDIENCES_DOC = 'audiences';

export type FolderMap = Readonly<Record<string, DistrictLibraryFolder>>;
export type FolderAudience = DistrictLibraryTargeting & {
  gradeBuildings: string[];
};

export interface FolderNode extends DistrictLibraryFolder {
  id: string;
}

export const liveFolderId = (
  folders: FolderMap,
  id: string | null | undefined
): string | null => (id && folders[id] ? id : null);

export function childFolders(
  folders: FolderMap,
  parentId: string | null
): FolderNode[] {
  return Object.entries(folders)
    .filter(([, f]) => liveFolderId(folders, f.parentId) === parentId)
    .map(([id, f]) => ({ ...f, id }))
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

export function folderChain(
  folders: FolderMap,
  id: string | null
): FolderNode[] {
  const out: FolderNode[] = [];
  const seen = new Set<string>();
  let cur = liveFolderId(folders, id);
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    out.unshift({ ...folders[cur], id: cur });
    cur = liveFolderId(folders, folders[cur].parentId);
  }
  return out;
}

export const folderPathLabel = (folders: FolderMap, id: string | null) =>
  folderChain(folders, id)
    .map((f) => f.name)
    .join(' / ');

export const isInFolder = (
  folders: FolderMap,
  id: string | null | undefined,
  rootId: string
): boolean => folderChain(folders, id ?? null).some((f) => f.id === rootId);

export const wouldNestInSelf = (
  folders: FolderMap,
  folderId: string,
  parentId: string | null
): boolean => parentId !== null && isInFolder(folders, parentId, folderId);

export const itemFolderId = (
  folders: FolderMap,
  item: Pick<DistrictLibraryItem, 'folderId'>
): string | null => liveFolderId(folders, item.folderId);

export const NO_FOLDER_AUDIENCE: Readonly<FolderAudience> = {
  everyone: false,
  targetBuildings: [],
  targetGrades: [],
  targetEmails: [],
  gradeBuildings: [],
};

export function folderAudienceFor(
  folders: FolderMap,
  audiences: DistrictLibraryFolderAudiences['folders'],
  folderId: string | null
): { folderId: string; audience: FolderAudience } | null {
  const chain = folderChain(folders, folderId);
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const audience = audiences[chain[i].id];
    if (audience) return { folderId: chain[i].id, audience };
  }
  return null;
}

export const followsFolder = (
  folders: FolderMap,
  item: Pick<DistrictLibraryItem, 'folderId' | 'ownTargeting'>
): boolean => !item.ownTargeting && itemFolderId(folders, item) !== null;

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');

export const sameAudience = (
  a: FolderAudience,
  b: DistrictLibraryTargeting & { gradeBuildings: readonly string[] }
): boolean =>
  a.everyone === b.everyone &&
  sameList(a.targetBuildings, b.targetBuildings) &&
  sameList(a.targetGrades, b.targetGrades) &&
  sameList(a.targetEmails, b.targetEmails) &&
  sameList(a.gradeBuildings, b.gradeBuildings);

export function itemsNeedingFolderAudience(
  items: readonly DistrictLibraryItem[],
  folders: FolderMap,
  audiences: DistrictLibraryFolderAudiences['folders']
): { item: DistrictLibraryItem; audience: FolderAudience }[] {
  const out: { item: DistrictLibraryItem; audience: FolderAudience }[] = [];
  for (const item of items) {
    if (!followsFolder(folders, item)) continue;
    const found = folderAudienceFor(folders, audiences, item.folderId ?? null);
    if (found && !sameAudience(found.audience, item)) {
      out.push({ item, audience: found.audience });
    }
  }
  return out;
}

export function itemsHiddenByMove(
  items: readonly DistrictLibraryItem[],
  itemIds: readonly string[],
  folders: FolderMap,
  audiences: DistrictLibraryFolderAudiences['folders'],
  targetId: string | null
): DistrictLibraryItem[] {
  if (targetId === null) return [];
  const found = folderAudienceFor(folders, audiences, targetId);
  if (found && !targetsNobody(found.audience)) return [];
  return items.filter(
    (i) =>
      itemIds.includes(i.id) &&
      i.status === 'published' &&
      !i.ownTargeting &&
      !targetsNobody(i)
  );
}

export function itemsHiddenByFolderMove(
  items: readonly DistrictLibraryItem[],
  folders: FolderMap,
  audiences: DistrictLibraryFolderAudiences['folders'],
  folderId: string,
  parentId: string | null
): DistrictLibraryItem[] {
  if (!folders[folderId]) return [];
  const moved: FolderMap = {
    ...folders,
    [folderId]: { ...folders[folderId], parentId },
  };
  return items.filter((i) => {
    if (i.status !== 'published' || !followsFolder(folders, i)) return false;
    if (targetsNobody(i) || !isInFolder(folders, i.folderId, folderId))
      return false;
    const found = folderAudienceFor(moved, audiences, i.folderId ?? null);
    return !found || targetsNobody(found.audience);
  });
}

export function shortTitle(title: string): string {
  const at = title.indexOf(': ');
  if (at <= 0) return title;
  const rest = title.slice(at + 2).trim();
  return rest || title;
}

export function foldersWithItems(
  folders: FolderMap,
  items: readonly Pick<DistrictLibraryItem, 'folderId'>[]
): Set<string> {
  const out = new Set<string>();
  for (const item of items) {
    for (const f of folderChain(folders, item.folderId ?? null)) out.add(f.id);
  }
  return out;
}

export function startingFolder(
  folders: FolderMap,
  items: readonly Pick<DistrictLibraryItem, 'folderId'>[]
): string | null {
  if (items.length === 0) return null;
  const homes = new Set(items.map((i) => liveFolderId(folders, i.folderId)));
  if (homes.size !== 1) return null;
  const [only] = [...homes];
  return only;
}

export const nextFolderOrder = (
  folders: FolderMap,
  parentId: string | null
): number =>
  childFolders(folders, parentId).reduce(
    (max, f) => Math.max(max, f.order),
    -1
  ) + 1;
