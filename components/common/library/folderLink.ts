// Folder link for people: one link that adds a copy of a whole library folder to the recipient's library.
import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { addDoc, collection, doc, getDoc, updateDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { folderCollectionName, itemCollectionName } from '@/hooks/useFolders';
import { librarySharePath, parseLibrarySharePath } from '@/utils/shareRoutes';
import type { LibraryFolder, LibraryFolderWidget } from '@/types';
import { descendantFolderIds } from './folderView';
import { itemsInFolderTree, type FolderShareItem } from './folderShare';

export const SHARED_FOLDERS_COLLECTION = 'shared_folders';
// Keeps one share doc far under Firestore's size cap; firestore.rules holds the same limits.
export const FOLDER_LINK_MAX_ITEMS = 300;
export const FOLDER_LINK_MAX_FOLDERS = 100;

/** Libraries whose items already have a copy link, so a folder of them can have one too. */
export type FolderLinkLibrary = 'quiz' | 'miniApp';

const FOLDER_WIDGET: Record<FolderLinkLibrary, LibraryFolderWidget> = {
  quiz: 'quiz',
  miniApp: 'miniapp',
};

export interface SharedFolderNode {
  id: string;
  name: string;
  parentId: string | null;
}

export interface SharedFolderItem {
  /** The item's own share doc, written by its library's share link path. */
  shareId: string;
  folderId: string;
  title: string;
}

/** The `shared_folders` doc: the folder tree and one item share per item. */
export interface SharedFolder {
  library: FolderLinkLibrary;
  title: string;
  folders: SharedFolderNode[];
  items: SharedFolderItem[];
  originalAuthor: string;
  sharedAt: number;
}

/** A library's own copy-link path, handed to the shared folder link flow. */
export interface FolderLinkAdapter {
  library: FolderLinkLibrary;
  items: FolderShareItem[];
  /** Publishes one item's copy link; resolves to its share id. */
  shareOne: (itemId: string) => Promise<string>;
}

/** The share id in an item's copy link URL. */
export function shareIdFromUrl(url: string): string {
  const link = parseLibrarySharePath(
    new URL(url, window.location.origin).pathname
  );
  if (!link) throw new Error('The share link is not valid.');
  return link.shareId;
}

/** The folder and its subfolders, root first, with the root's parent cleared. */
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

/** Publishes a copy link for each item, then the folder link; resolves to its URL and the titles that failed. */
export async function publishFolderLink(
  uid: string,
  adapter: FolderLinkAdapter,
  root: LibraryFolder,
  folders: LibraryFolder[]
): Promise<{ url: string; shared: number; failed: string[] }> {
  const tree = folderSubtree(root, folders);
  const inFolder = itemsInFolderTree(root.id, folders, adapter.items);
  if (inFolder.length === 0) throw new Error('This folder is empty.');
  if (inFolder.length > FOLDER_LINK_MAX_ITEMS) {
    throw new Error(
      `A folder link holds up to ${FOLDER_LINK_MAX_ITEMS} items. Share a smaller folder.`
    );
  }
  if (tree.length > FOLDER_LINK_MAX_FOLDERS) {
    throw new Error(
      `A folder link holds up to ${FOLDER_LINK_MAX_FOLDERS} folders. Share a smaller folder.`
    );
  }
  const items: SharedFolderItem[] = [];
  const failed: string[] = [];
  for (const item of inFolder) {
    try {
      const shareId = await adapter.shareOne(item.id);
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
  };
}

/** Reads a folder link and checks its shape; the doc has no schema beyond its keys. */
export async function readFolderLink(shareId: string): Promise<SharedFolder> {
  const snap = await getDoc(doc(db, SHARED_FOLDERS_COLLECTION, shareId));
  if (!snap.exists()) throw new Error('Shared folder not found.');
  const data = snap.data() as Partial<SharedFolder>;
  if (
    (data.library !== 'quiz' && data.library !== 'miniApp') ||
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
      (i): i is SharedFolderItem =>
        typeof i?.shareId === 'string' && typeof i.folderId === 'string'
    ),
    originalAuthor:
      typeof data.originalAuthor === 'string' ? data.originalAuthor : '',
    sharedAt: typeof data.sharedAt === 'number' ? data.sharedAt : 0,
  };
}

/** Folders in an order where every parent comes before its children; orphans hang off the root. */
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

/** Copies a shared folder into the teacher's library: new folders, then each item through its library's import. */
export async function importFolderLink(
  uid: string,
  shared: SharedFolder,
  importOne: (shareId: string) => Promise<string>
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
      // The copy lands after the teacher's own top-level folders.
      order: parentId === null ? now : index,
      createdAt: now,
      updatedAt: now,
    });
    newId.set(node.id, ref.id);
  }
  const rootId = nodes[0] ? newId.get(nodes[0].id) : undefined;
  const itemColl = itemCollectionName(widget);
  let added = 0;
  const failed: string[] = [];
  for (const item of shared.items) {
    try {
      const itemId = await importOne(item.shareId);
      const folderId = newId.get(item.folderId) ?? rootId ?? null;
      await updateDoc(doc(db, 'users', uid, itemColl, itemId), { folderId });
      added++;
    } catch (err) {
      failed.push(item.title || 'Untitled');
      console.warn('[folderLink] item import failed', item.shareId, err);
    }
  }
  return { added, failed };
}
