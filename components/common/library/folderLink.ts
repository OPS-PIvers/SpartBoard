import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { addDoc, collection, doc, getDoc, updateDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { folderCollectionName, itemCollectionName } from '@/hooks/useFolders';
import { librarySharePath, parseLibrarySharePath } from '@/utils/shareRoutes';
import type { LibraryFolder, LibraryFolderWidget } from '@/types';
import { descendantFolderIds } from './folderView';
import { itemsInFolderTree, type FolderShareItem } from './folderShare';

export const SHARED_FOLDERS_COLLECTION = 'shared_folders';
export const FOLDER_LINK_MAX_ITEMS = 300;
export const FOLDER_LINK_MAX_FOLDERS = 100;

export type FolderLinkLibrary =
  'quiz' | 'miniApp' | 'videoActivity' | 'flashcards';

const FOLDER_WIDGET: Record<FolderLinkLibrary, LibraryFolderWidget> = {
  quiz: 'quiz',
  miniApp: 'miniapp',
  videoActivity: 'video_activity',
  flashcards: 'flashcards',
};

const isFolderLinkLibrary = (value: unknown): value is FolderLinkLibrary =>
  typeof value === 'string' && Object.hasOwn(FOLDER_WIDGET, value);

export interface SharedFolderNode {
  id: string;
  name: string;
  parentId: string | null;
}

export interface SharedFolderItem {
  shareId: string;
  folderId: string;
  title: string;
}

export interface SharedFolderBank {
  bankShareId: string;
  folderId: string;
  title: string;
}

const isSharedBank = (
  item: SharedFolderItem | SharedFolderBank
): item is SharedFolderBank => 'bankShareId' in item;

export interface SharedFolder {
  library: FolderLinkLibrary;
  title: string;
  folders: SharedFolderNode[];
  items: (SharedFolderItem | SharedFolderBank)[];
  originalAuthor: string;
  sharedAt: number;
}

export interface FolderLinkAdapter {
  library: FolderLinkLibrary;
  items: FolderShareItem[];
  banks?: FolderShareItem[];
  shareBank?: (bankId: string) => Promise<string>;
  shareOne: (itemId: string, carried: Set<string>) => Promise<string>;
}

export function shareIdFromUrl(url: string): string {
  const link = parseLibrarySharePath(
    new URL(url, window.location.origin).pathname
  );
  if (!link) throw new Error('The share link is not valid.');
  return link.shareId;
}

export function itemFolderLink<
  T extends { id: string; title: string; folderId?: string | null },
>(
  library: FolderLinkLibrary,
  items: readonly T[],
  createLink: (item: T) => Promise<string>
): FolderLinkAdapter {
  const byId = new Map(items.map((item) => [item.id, item]));
  return {
    library,
    items: items.map((item) => ({
      id: item.id,
      title: item.title,
      folderId: item.folderId ?? null,
    })),
    shareOne: async (id) => {
      const item = byId.get(id);
      if (!item) throw new Error('Item not found.');
      return shareIdFromUrl(await createLink(item));
    },
  };
}

export function folderSubtree(
  root: LibraryFolder,
  folders: LibraryFolder[]
): SharedFolderNode[] {
  const below = new Set(descendantFolderIds(root.id, folders));
  return [
    { id: root.id, name: root.name, parentId: null },
    ...folders
      .filter((f) => below.has(f.id))
      .map((f) => ({ id: f.id, name: f.name, parentId: f.parentId ?? null })),
  ];
}

export async function publishFolderLink(
  uid: string,
  adapter: FolderLinkAdapter,
  root: LibraryFolder,
  folders: LibraryFolder[]
): Promise<{
  url: string;
  shared: number;
  failed: string[];
  skipped: string[];
}> {
  const tree = folderSubtree(root, folders);
  const inFolder = itemsInFolderTree(root.id, folders, adapter.items);
  const banksInFolder = itemsInFolderTree(
    root.id,
    folders,
    adapter.banks ?? []
  );
  const { shareBank } = adapter;
  const count = inFolder.length + (shareBank ? banksInFolder.length : 0);
  if (count === 0) throw new Error('This folder is empty.');
  if (count > FOLDER_LINK_MAX_ITEMS) {
    throw new Error(
      `A folder link holds up to ${FOLDER_LINK_MAX_ITEMS} items. Share a smaller folder.`
    );
  }
  if (tree.length > FOLDER_LINK_MAX_FOLDERS) {
    throw new Error(
      `A folder link holds up to ${FOLDER_LINK_MAX_FOLDERS} folders. Share a smaller folder.`
    );
  }
  const items: SharedFolder['items'] = [];
  const failed: string[] = [];
  const carried = new Set<string>();
  for (const item of inFolder) {
    try {
      const shareId = await adapter.shareOne(item.id, carried);
      items.push({
        shareId,
        folderId: item.folderId ?? root.id,
        title: item.title,
      });
    } catch (err) {
      failed.push(item.title || 'Untitled');
      console.warn('[folderLink] item share failed', item.id, err);
    }
  }
  for (const bank of banksInFolder) {
    if (!shareBank) break;
    try {
      items.push({
        bankShareId: await shareBank(bank.id),
        folderId: bank.folderId ?? root.id,
        title: bank.title,
      });
    } catch (err) {
      if (!carried.has(bank.id)) failed.push(bank.title || 'Untitled');
      console.warn('[folderLink] bank share failed', bank.id, err);
    }
  }
  if (items.length === 0) {
    throw new Error(`Could not share ${failed.join(', ')}. Try again.`);
  }
  const shared: SharedFolder = {
    library: adapter.library,
    title: root.name,
    folders: tree,
    items,
    originalAuthor: uid,
    sharedAt: Date.now(),
  };
  const ref = await addDoc(collection(db, SHARED_FOLDERS_COLLECTION), {
    ...shared,
    ...(await sessionDistrictStamp()),
  });
  return {
    url: `${window.location.origin}${librarySharePath('folder', ref.id)}`,
    shared: items.length,
    failed,
    skipped: shareBank
      ? []
      : banksInFolder
          .filter((i) => !carried.has(i.id))
          .map((i) => i.title || 'Untitled'),
  };
}

export async function readFolderLink(shareId: string): Promise<SharedFolder> {
  const snap = await getDoc(doc(db, SHARED_FOLDERS_COLLECTION, shareId));
  if (!snap.exists()) throw new Error('Shared folder not found.');
  const data = snap.data() as Partial<SharedFolder>;
  if (
    !isFolderLinkLibrary(data.library) ||
    typeof data.title !== 'string' ||
    !Array.isArray(data.folders) ||
    !Array.isArray(data.items)
  ) {
    throw new Error('Shared folder is incomplete.');
  }
  return {
    library: data.library,
    title: data.title,
    folders: data.folders.filter(
      (f): f is SharedFolderNode =>
        typeof f?.id === 'string' && typeof f.name === 'string'
    ),
    items: data.items.filter(
      (i) =>
        typeof i?.folderId === 'string' &&
        typeof (isSharedBank(i) ? i.bankShareId : i.shareId) === 'string'
    ),
    originalAuthor:
      typeof data.originalAuthor === 'string' ? data.originalAuthor : '',
    sharedAt: typeof data.sharedAt === 'number' ? data.sharedAt : 0,
  };
}

export function parentsFirst(nodes: SharedFolderNode[]): SharedFolderNode[] {
  const root = nodes[0];
  if (!root) return [];
  const ids = new Set(nodes.map((n) => n.id));
  const children = new Map<string, SharedFolderNode[]>();
  for (const n of nodes.slice(1)) {
    const parent =
      n.parentId && ids.has(n.parentId) && n.parentId !== n.id
        ? n.parentId
        : root.id;
    children.set(parent, [...(children.get(parent) ?? []), n]);
  }
  const out: SharedFolderNode[] = [];
  const seen = new Set<string>();
  const walk = (n: SharedFolderNode, parentId: string | null) => {
    if (seen.has(n.id)) return;
    seen.add(n.id);
    out.push({ ...n, parentId });
    for (const c of children.get(n.id) ?? []) walk(c, n.id);
  };
  walk(root, null);
  return out;
}

export async function importFolderLink(
  uid: string,
  shared: SharedFolder,
  importOne: (shareId: string) => Promise<string>,
  importBank: (bankShareId: string) => Promise<string>
): Promise<{ added: number; failed: string[] }> {
  const widget = FOLDER_WIDGET[shared.library];
  const folderColl = collection(db, 'users', uid, folderCollectionName(widget));
  const newId = new Map<string, string>();
  const now = Date.now();
  const nodes = parentsFirst(shared.folders);
  for (const [index, node] of nodes.entries()) {
    const parentId = node.parentId ? (newId.get(node.parentId) ?? null) : null;
    const ref = await addDoc(folderColl, {
      name: node.name.trim() || 'Untitled folder',
      parentId,
      order: parentId === null ? now : index,
      createdAt: now,
      updatedAt: now,
    });
    newId.set(node.id, ref.id);
  }
  const rootId = nodes[0] ? newId.get(nodes[0].id) : undefined;
  const itemColl = itemCollectionName(widget);
  const bankColl = itemCollectionName('question_bank');
  const banksFirst = [
    ...shared.items.filter(isSharedBank),
    ...shared.items.filter((item) => !isSharedBank(item)),
  ];
  let added = 0;
  const failed: string[] = [];
  for (const item of banksFirst) {
    let itemId: string;
    try {
      itemId = isSharedBank(item)
        ? await importBank(item.bankShareId)
        : await importOne(item.shareId);
    } catch (err) {
      failed.push(item.title || 'Untitled');
      console.warn('[folderLink] item import failed', item, err);
      continue;
    }
    added++;
    try {
      const folderId = newId.get(item.folderId) ?? rootId ?? null;
      await (isSharedBank(item)
        ? updateDoc(doc(db, 'users', uid, bankColl, itemId), {
            libraryFolderId: folderId,
          })
        : updateDoc(doc(db, 'users', uid, itemColl, itemId), { folderId }));
    } catch (err) {
      console.warn('[folderLink] item filing failed', item, err);
    }
  }
  return { added, failed };
}
