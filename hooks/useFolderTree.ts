import { useCallback, useMemo, useRef } from 'react';
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  where,
  writeBatch,
  addDoc,
  updateDoc,
  type DocumentReference,
  deleteField,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { descendantFolderIds } from '@/components/common/library/folderView';
import type {
  LibraryFolder,
  LibraryFolderColor,
  LibraryFolderPlcSync,
} from '@/types';
import {
  type SharedSource,
  useSharedSubscription,
} from './useSharedSubscription';

export type DeleteFolderMode = 'move-to-parent' | 'delete-all';
export type FolderDeleteUndo = () => Promise<void>;

export interface FolderTreeConfig {
  folderPath: string[] | null;
  itemPaths: string[][];
  logContext?: Record<string, unknown>;
}

export interface UseFoldersResult {
  folders: LibraryFolder[];
  loading: boolean;
  error: string | null;
  createFolder: (name: string, parentId: string | null) => Promise<string>;
  renameFolder: (folderId: string, nextName: string) => Promise<void>;
  setFolderColor: (
    folderId: string,
    color: LibraryFolderColor | null
  ) => Promise<void>;
  setFolderPlcSync: (
    folderId: string,
    plcSync: LibraryFolderPlcSync[]
  ) => Promise<void>;
  moveFolder: (folderId: string, nextParentId: string | null) => Promise<void>;
  deleteFolder: (
    folderId: string,
    mode: DeleteFolderMode
  ) => Promise<FolderDeleteUndo | undefined>;
  reorderSiblings: (
    parentId: string | null,
    orderedIds: string[]
  ) => Promise<void>;
  moveItem: (itemId: string, folderId: string | null) => Promise<void>;
}

interface FoldersState {
  folders: LibraryFolder[];
  loading: boolean;
  error: string | null;
}

const foldersSource: SharedSource<FoldersState> = {
  id: 'library-folders',
  initial: { folders: [], loading: true, error: null },
  start: (folderKey, update) =>
    onSnapshot(
      query(collection(db, folderKey), orderBy('order', 'asc')),
      (snap) =>
        update(() => ({
          folders: snap.docs.map((d) => ({
            ...(d.data() as Omit<LibraryFolder, 'id'>),
            id: d.id,
          })),
          loading: false,
          error: null,
        })),
      (err) => {
        logError('useFolderTree.onSnapshot', err, { folderKey });
        update((prev) => ({
          ...prev,
          loading: false,
          error: 'Failed to load folders',
        }));
      }
    ),
};

export function useFolderTree(config: FolderTreeConfig): UseFoldersResult {
  const { folderPath, itemPaths, logContext } = config;
  const folderKey = folderPath?.join('/') ?? null;
  const itemsKey = itemPaths.map((p) => p.join('/')).join('|');
  const itemKeys = useMemo(
    () => (itemsKey ? itemsKey.split('|') : []),
    [itemsKey]
  );

  const shared = useSharedSubscription(foldersSource, folderKey);
  const folders = shared.folders;
  const loading = folderKey ? shared.loading : false;
  const error = folderKey ? shared.error : null;

  const lastIssuedOrder = useRef(new Map<string, number>());

  const issueSiblingOrder = useCallback(
    (parentId: string | null, excludeId?: string): number => {
      const issuedKey = `${folderKey}|${parentId ?? ''}`;
      const siblingOrders = folders
        .filter((f) => f.parentId === parentId && f.id !== excludeId)
        .map((f) => f.order);
      const issued = lastIssuedOrder.current.get(issuedKey);
      if (issued !== undefined) siblingOrders.push(issued);
      const next =
        siblingOrders.length === 0 ? 0 : Math.max(...siblingOrders) + 1;
      lastIssuedOrder.current.set(issuedKey, next);
      return next;
    },
    [folderKey, folders]
  );

  const createFolder = useCallback(
    async (name: string, parentId: string | null): Promise<string> => {
      if (!folderKey) throw new Error('Not authenticated');
      const trimmed = name.trim();
      if (!trimmed) throw new Error('Folder name is required');

      const nextOrder = issueSiblingOrder(parentId);

      const now = Date.now();
      const ref = await addDoc(collection(db, folderKey), {
        name: trimmed,
        parentId,
        order: nextOrder,
        createdAt: now,
        updatedAt: now,
      });
      return ref.id;
    },
    [folderKey, issueSiblingOrder]
  );

  const renameFolder = useCallback(
    async (folderId: string, nextName: string): Promise<void> => {
      if (!folderKey) throw new Error('Not authenticated');
      const trimmed = nextName.trim();
      if (!trimmed) throw new Error('Folder name is required');

      const batch = writeBatch(db);
      batch.update(doc(db, folderKey, folderId), {
        name: trimmed,
        updatedAt: Date.now(),
      });
      await batch.commit();
    },
    [folderKey]
  );

  const setFolderColor = useCallback(
    async (folderId: string, color: LibraryFolderColor | null) => {
      if (!folderKey) throw new Error('Not authenticated');
      await updateDoc(doc(db, folderKey, folderId), {
        color: color ?? deleteField(),
        updatedAt: Date.now(),
      });
    },
    [folderKey]
  );

  const setFolderPlcSync = useCallback(
    async (folderId: string, plcSync: LibraryFolderPlcSync[]) => {
      if (!folderKey) throw new Error('Not authenticated');
      await updateDoc(doc(db, folderKey, folderId), {
        plcSync: plcSync.length > 0 ? plcSync : deleteField(),
      });
    },
    [folderKey]
  );

  const isDescendantOrSelf = useCallback(
    (candidateAncestorId: string, folderId: string): boolean => {
      if (candidateAncestorId === folderId) return true;
      const byId = new Map(folders.map((f) => [f.id, f] as const));
      let cursor = byId.get(candidateAncestorId);
      let depth = 0;
      while (cursor && depth < 256) {
        if (cursor.id === folderId) return true;
        if (cursor.parentId == null) break;
        cursor = byId.get(cursor.parentId);
        depth += 1;
      }
      return false;
    },
    [folders]
  );

  const moveFolder = useCallback(
    async (folderId: string, nextParentId: string | null): Promise<void> => {
      if (!folderKey) throw new Error('Not authenticated');
      if (folderId === nextParentId) {
        throw new Error('Cannot move a folder into itself');
      }
      if (nextParentId != null && isDescendantOrSelf(nextParentId, folderId)) {
        throw new Error('Cannot move a folder into one of its own subfolders');
      }

      const nextOrder = issueSiblingOrder(nextParentId, folderId);

      const batch = writeBatch(db);
      batch.update(doc(db, folderKey, folderId), {
        parentId: nextParentId,
        order: nextOrder,
        updatedAt: Date.now(),
      });
      await batch.commit();
    },
    [folderKey, isDescendantOrSelf, issueSiblingOrder]
  );

  const reorderSiblings = useCallback(
    async (_parentId: string | null, orderedIds: string[]): Promise<void> => {
      if (!folderKey) throw new Error('Not authenticated');
      if (orderedIds.length === 0) return;

      const batch = writeBatch(db);
      const now = Date.now();
      orderedIds.forEach((id, index) => {
        batch.update(doc(db, folderKey, id), {
          order: index,
          updatedAt: now,
        });
      });
      await batch.commit();
    },
    [folderKey]
  );

  const collectDescendantFolderIds = useCallback(
    (rootId: string): string[] => descendantFolderIds(rootId, folders),
    [folders]
  );

  const deleteFolder = useCallback(
    async (
      folderId: string,
      mode: DeleteFolderMode
    ): Promise<FolderDeleteUndo | undefined> => {
      if (!folderKey) throw new Error('Not authenticated');
      const target = folders.find((f) => f.id === folderId);
      if (!target) throw new Error('Folder not found');

      const now = Date.now();
      let phase:
        | 'init'
        | 'reparent-children'
        | 'rehome-items-read'
        | 'rehome-items-write'
        | 'delete-docs' = 'init';
      let itemsRehomed = 0;
      let foldersDeleted = 0;
      let childrenReparented = 0;
      const BATCH_LIMIT = 400;

      try {
        if (mode === 'move-to-parent') {
          phase = 'reparent-children';
          const childFolders = folders.filter((f) => f.parentId === folderId);
          const rehomedItemRefs: DocumentReference[] = [];
          let phase1Batch = writeBatch(db);
          let phase1Count = 0;
          for (const cf of childFolders) {
            if (phase1Count >= BATCH_LIMIT) {
              await phase1Batch.commit();
              childrenReparented += phase1Count;
              phase1Batch = writeBatch(db);
              phase1Count = 0;
            }
            phase1Batch.update(doc(db, folderKey, cf.id), {
              parentId: target.parentId,
              updatedAt: now,
            });
            phase1Count += 1;
          }
          if (phase1Count > 0) {
            await phase1Batch.commit();
            childrenReparented += phase1Count;
          }

          phase = 'rehome-items-read';
          for (const itemPath of itemKeys) {
            const itemQuery = query(
              collection(db, itemPath),
              where('folderId', '==', folderId)
            );
            const itemSnap = await getDocs(itemQuery);
            phase = 'rehome-items-write';
            let phase2Batch = writeBatch(db);
            let phase2Count = 0;
            for (const d of itemSnap.docs) {
              if (phase2Count >= BATCH_LIMIT) {
                await phase2Batch.commit();
                itemsRehomed += phase2Count;
                phase2Batch = writeBatch(db);
                phase2Count = 0;
              }
              phase2Batch.update(d.ref, { folderId: target.parentId });
              rehomedItemRefs.push(d.ref);
              phase2Count += 1;
            }
            if (phase2Count > 0) {
              await phase2Batch.commit();
              itemsRehomed += phase2Count;
            }
            phase = 'rehome-items-read';
          }

          phase = 'delete-docs';
          const phase3Batch = writeBatch(db);
          phase3Batch.delete(doc(db, folderKey, folderId));
          await phase3Batch.commit();
          foldersDeleted = 1;
          const { id: _id, ...folderData } = target;
          return async () => {
            const refs = [
              doc(db, folderKey, folderId),
              ...childFolders.map((cf) => doc(db, folderKey, cf.id)),
              ...rehomedItemRefs,
            ];
            for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
              const batch = writeBatch(db);
              refs.slice(i, i + BATCH_LIMIT).forEach((ref, j) => {
                if (i + j === 0)
                  batch.set(ref, { ...folderData, updatedAt: Date.now() });
                else if (i + j <= childFolders.length)
                  batch.update(ref, { parentId: folderId });
                else batch.update(ref, { folderId });
              });
              await batch.commit();
            }
          };
        }

        const descendantIds = collectDescendantFolderIds(folderId);
        const allFolderIds = [folderId, ...descendantIds];

        const QUERY_CHUNK = 30;
        for (const itemPath of itemKeys) {
          let rehomeBatch = writeBatch(db);
          let rehomeCount = 0;
          for (let i = 0; i < allFolderIds.length; i += QUERY_CHUNK) {
            const chunk = allFolderIds.slice(i, i + QUERY_CHUNK);
            const itemQuery = query(
              collection(db, itemPath),
              where('folderId', 'in', chunk)
            );
            phase = 'rehome-items-read';
            const itemSnap = await getDocs(itemQuery);
            phase = 'rehome-items-write';
            for (const d of itemSnap.docs) {
              if (rehomeCount >= BATCH_LIMIT) {
                await rehomeBatch.commit();
                itemsRehomed += rehomeCount;
                rehomeBatch = writeBatch(db);
                rehomeCount = 0;
              }
              rehomeBatch.update(d.ref, { folderId: target.parentId });
              rehomeCount += 1;
            }
          }
          if (rehomeCount > 0) {
            await rehomeBatch.commit();
            itemsRehomed += rehomeCount;
          }
        }

        phase = 'delete-docs';
        let deleteBatch = writeBatch(db);
        let deleteCount = 0;
        for (const id of allFolderIds) {
          if (deleteCount >= BATCH_LIMIT) {
            await deleteBatch.commit();
            foldersDeleted += deleteCount;
            deleteBatch = writeBatch(db);
            deleteCount = 0;
          }
          deleteBatch.delete(doc(db, folderKey, id));
          deleteCount += 1;
        }
        if (deleteCount > 0) {
          await deleteBatch.commit();
          foldersDeleted += deleteCount;
        }
        return undefined;
      } catch (err) {
        logError('useFolderTree.deleteFolder', err, {
          folderId,
          mode,
          phase,
          childrenReparented,
          itemsRehomed,
          foldersDeleted,
          ...logContext,
        });
        throw err;
      }
    },
    [folderKey, itemKeys, folders, collectDescendantFolderIds, logContext]
  );

  const moveItem = useCallback(
    async (itemId: string, folderId: string | null): Promise<void> => {
      const targetItemPath = itemKeys[0];
      if (!targetItemPath) throw new Error('Not authenticated');
      const batch = writeBatch(db);
      batch.update(doc(db, targetItemPath, itemId), {
        folderId,
        updatedAt: Date.now(),
      });
      await batch.commit();
    },
    [itemKeys]
  );

  return useMemo<UseFoldersResult>(
    () => ({
      folders,
      loading,
      error,
      createFolder,
      renameFolder,
      setFolderColor,
      setFolderPlcSync,
      moveFolder,
      deleteFolder,
      reorderSiblings,
      moveItem,
    }),
    [
      folders,
      loading,
      error,
      createFolder,
      renameFolder,
      setFolderColor,
      setFolderPlcSync,
      moveFolder,
      deleteFolder,
      reorderSiblings,
      moveItem,
    ]
  );
}
