import { useCallback, useEffect, useMemo, useState } from 'react';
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
  deleteField,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { readAllDocsPaged } from '@/utils/firestorePaging';
import { collectDescendantIds } from '@/utils/folderTree';
import { withPaletteColor } from '@/components/boardsModal/collectionFolders';
import type { Collection } from '@/types';

const COLLECTIONS_SUBPATH = 'collections';
const DASHBOARDS_SUBPATH = 'dashboards';

export type CollectionCreateMetadata = Partial<
  Pick<
    Collection,
    | 'color'
    | 'icon'
    | 'order'
    | 'linkedCollectionId'
    | 'linkedCollectionRole'
    | 'linkedSectionId'
  >
>;

export type DeleteCollectionMode = 'move-to-parent' | 'delete-all';

export type CollectionLinkFields = Required<
  Pick<
    Collection,
    'linkedCollectionId' | 'linkedCollectionRole' | 'linkedCollectionEnded'
  >
>;

export interface UseCollectionsResult {
  collections: Collection[];
  loading: boolean;
  error: string | null;
  createCollection: (
    name: string,
    parentCollectionId: string | null,
    metadata?: CollectionCreateMetadata
  ) => Promise<string>;
  renameCollection: (collectionId: string, nextName: string) => Promise<void>;
  moveCollection: (
    collectionId: string,
    nextParentCollectionId: string | null
  ) => Promise<void>;
  deleteCollection: (
    collectionId: string,
    mode: DeleteCollectionMode
  ) => Promise<void>;
  reorderSiblings: (
    parentCollectionId: string | null,
    orderedIds: string[]
  ) => Promise<void>;
  setCollectionLink: (
    collectionId: string,
    link: CollectionLinkFields
  ) => Promise<void>;
  setCollectionMetadata: (
    collectionId: string,
    patch: Partial<Pick<Collection, 'name' | 'color' | 'icon'>>
  ) => Promise<void>;
  setCollectionDefaultBoard: (
    collectionId: string,
    boardId: string | null
  ) => Promise<void>;
}

export const useCollections = (
  userId: string | undefined
): UseCollectionsResult => {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [loading, setLoading] = useState<boolean>(!!userId && !isAuthBypass);
  const [error, setError] = useState<string | null>(null);

  const [prevUserId, setPrevUserId] = useState(userId);
  if (userId !== prevUserId) {
    setPrevUserId(userId);
    if (!userId) {
      setCollections([]);
      setLoading(false);
      setError(null);
    } else if (!isAuthBypass) {
      setLoading(true);
    }
  }

  useEffect(() => {
    if (!userId) return;

    if (isAuthBypass) return;

    const q = query(
      collection(db, 'users', userId, COLLECTIONS_SUBPATH),
      orderBy('order', 'asc')
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: Collection[] = snap.docs.map((d) => {
          const data = d.data() as Omit<Collection, 'id'>;
          return withPaletteColor({ ...data, id: d.id });
        });
        setCollections(list);
        setLoading(false);
      },
      (err) => {
        logError('useCollections.onSnapshot', err, { userId });
        setError('Failed to load folders');
        setLoading(false);
      }
    );

    return unsub;
  }, [userId]);

  const createCollection = useCallback(
    async (
      name: string,
      parentCollectionId: string | null,
      metadata?: CollectionCreateMetadata
    ): Promise<string> => {
      if (!userId) throw new Error('Not authenticated');
      const trimmed = name.trim();
      if (!trimmed) throw new Error('Folder name is required');

      const siblingOrders = collections
        .filter((c) => c.parentCollectionId === parentCollectionId)
        .map((c) => c.order);
      const nextOrder =
        siblingOrders.length === 0 ? 0 : Math.max(...siblingOrders) + 1;

      const now = Date.now();
      const { order: orderOverride, ...rest } = metadata ?? {};
      const extraFields = Object.fromEntries(
        Object.entries(rest).filter(([, v]) => v !== undefined && v !== '')
      ) as CollectionCreateMetadata;
      const order = orderOverride ?? nextOrder;

      if (isAuthBypass) {
        const id = crypto.randomUUID();
        const newCollection: Collection = {
          id,
          name: trimmed,
          parentCollectionId,
          order,
          createdAt: now,
          updatedAt: now,
          ...extraFields,
        };
        setCollections((prev) => [...prev, newCollection]);
        return id;
      }

      const ref = await addDoc(
        collection(db, 'users', userId, COLLECTIONS_SUBPATH),
        {
          name: trimmed,
          parentCollectionId,
          order,
          createdAt: now,
          updatedAt: now,
          ...extraFields,
        }
      );
      return ref.id;
    },
    [userId, collections]
  );

  const renameCollection = useCallback(
    async (collectionId: string, nextName: string): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const trimmed = nextName.trim();
      if (!trimmed) throw new Error('Folder name is required');

      if (isAuthBypass) {
        setCollections((prev) =>
          prev.map((c) =>
            c.id === collectionId
              ? { ...c, name: trimmed, updatedAt: Date.now() }
              : c
          )
        );
        return;
      }

      const batch = writeBatch(db);
      batch.update(
        doc(db, 'users', userId, COLLECTIONS_SUBPATH, collectionId),
        {
          name: trimmed,
          updatedAt: Date.now(),
        }
      );
      await batch.commit();
    },
    [userId]
  );

  const isDescendantOrSelf = useCallback(
    (candidateAncestorId: string, collectionId: string): boolean => {
      if (candidateAncestorId === collectionId) return true;
      const byId = new Map(collections.map((c) => [c.id, c] as const));
      let cursor = byId.get(candidateAncestorId);
      let depth = 0;
      while (cursor && depth < 256) {
        if (cursor.id === collectionId) return true;
        if (cursor.parentCollectionId == null) break;
        cursor = byId.get(cursor.parentCollectionId);
        depth += 1;
      }
      return false;
    },
    [collections]
  );

  const moveCollection = useCallback(
    async (
      collectionId: string,
      nextParentCollectionId: string | null
    ): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      if (collectionId === nextParentCollectionId) {
        throw new Error('Cannot move a folder into itself');
      }
      if (
        nextParentCollectionId != null &&
        isDescendantOrSelf(nextParentCollectionId, collectionId)
      ) {
        throw new Error('Cannot move a folder into one of its own subfolders');
      }

      const siblingOrders = collections
        .filter(
          (c) =>
            c.parentCollectionId === nextParentCollectionId &&
            c.id !== collectionId
        )
        .map((c) => c.order);
      const nextOrder =
        siblingOrders.length === 0 ? 0 : Math.max(...siblingOrders) + 1;

      if (isAuthBypass) {
        setCollections((prev) =>
          prev.map((c) =>
            c.id === collectionId
              ? {
                  ...c,
                  parentCollectionId: nextParentCollectionId,
                  order: nextOrder,
                  updatedAt: Date.now(),
                }
              : c
          )
        );
        return;
      }

      const batch = writeBatch(db);
      batch.update(
        doc(db, 'users', userId, COLLECTIONS_SUBPATH, collectionId),
        {
          parentCollectionId: nextParentCollectionId,
          order: nextOrder,
          updatedAt: Date.now(),
        }
      );
      await batch.commit();
    },
    [userId, collections, isDescendantOrSelf]
  );

  const reorderSiblings = useCallback(
    async (
      _parentCollectionId: string | null,
      orderedIds: string[]
    ): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      if (orderedIds.length === 0) return;

      if (isAuthBypass) {
        const now = Date.now();
        setCollections((prev) =>
          prev.map((c) => {
            const newIndex = orderedIds.indexOf(c.id);
            return newIndex !== -1
              ? { ...c, order: newIndex, updatedAt: now }
              : c;
          })
        );
        return;
      }

      const batch = writeBatch(db);
      const now = Date.now();
      orderedIds.forEach((id, index) => {
        batch.update(doc(db, 'users', userId, COLLECTIONS_SUBPATH, id), {
          order: index,
          updatedAt: now,
        });
      });
      await batch.commit();
    },
    [userId]
  );

  const setCollectionMetadata = useCallback(
    async (
      collectionId: string,
      patch: Partial<Pick<Collection, 'name' | 'color' | 'icon'>>
    ): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const update: Record<string, unknown> = { updatedAt: Date.now() };
      if (patch.name !== undefined) {
        const trimmed = patch.name.trim();
        if (!trimmed) throw new Error('Folder name is required');
        update.name = trimmed;
      }
      const clearColor = patch.color === '';
      if (patch.color) update.color = patch.color;
      if (patch.icon !== undefined) update.icon = patch.icon;

      if (isAuthBypass) {
        setCollections((prev) =>
          prev.map((c) => {
            if (c.id !== collectionId) return c;
            const next: Collection = { ...c, ...update };
            if (clearColor) delete next.color;
            return next;
          })
        );
        return;
      }
      if (clearColor) update.color = deleteField();

      const batch = writeBatch(db);
      batch.update(
        doc(db, 'users', userId, COLLECTIONS_SUBPATH, collectionId),
        update
      );
      await batch.commit();
    },
    [userId]
  );

  const setCollectionLink = useCallback(
    async (collectionId: string, link: CollectionLinkFields): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const update = { ...link, updatedAt: Date.now() };
      if (isAuthBypass) {
        setCollections((prev) =>
          prev.map((c) => (c.id === collectionId ? { ...c, ...update } : c))
        );
        return;
      }
      const batch = writeBatch(db);
      batch.update(
        doc(db, 'users', userId, COLLECTIONS_SUBPATH, collectionId),
        update
      );
      await batch.commit();
    },
    [userId]
  );

  const setCollectionDefaultBoard = useCallback(
    async (collectionId: string, boardId: string | null): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');

      if (isAuthBypass) {
        setCollections((prev) =>
          prev.map((c) =>
            c.id === collectionId
              ? {
                  ...c,
                  defaultBoardId: boardId ?? undefined,
                  updatedAt: Date.now(),
                }
              : c
          )
        );
        return;
      }

      const batch = writeBatch(db);
      batch.update(
        doc(db, 'users', userId, COLLECTIONS_SUBPATH, collectionId),
        {
          defaultBoardId: boardId,
          updatedAt: Date.now(),
        }
      );
      await batch.commit();
    },
    [userId]
  );

  const collectDescendantCollectionIds = useCallback(
    (rootId: string): string[] =>
      collectDescendantIds(rootId, collections, (c) => c.parentCollectionId),
    [collections]
  );

  const deleteCollection = useCallback(
    async (collectionId: string, mode: DeleteCollectionMode): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const target = collections.find((c) => c.id === collectionId);
      if (!target) throw new Error('Folder not found');

      const now = Date.now();
      let phase:
        | 'init'
        | 'reparent-children'
        | 'rehome-boards-read'
        | 'rehome-boards-write'
        | 'delete-docs' = 'init';
      let boardsRehomed = 0;
      let collectionsDeleted = 0;
      let childrenReparented = 0;

      try {
        if (mode === 'move-to-parent') {
          phase = 'reparent-children';
          const childCollections = collections.filter(
            (c) => c.parentCollectionId === collectionId
          );
          let currentPhase1Batch = writeBatch(db);
          let phase1Count = 0;
          for (const cc of childCollections) {
            if (phase1Count >= 400) {
              await currentPhase1Batch.commit();
              childrenReparented += phase1Count;
              currentPhase1Batch = writeBatch(db);
              phase1Count = 0;
            }
            currentPhase1Batch.update(
              doc(db, 'users', userId, COLLECTIONS_SUBPATH, cc.id),
              { parentCollectionId: target.parentCollectionId, updatedAt: now }
            );
            phase1Count += 1;
          }
          if (phase1Count > 0) {
            await currentPhase1Batch.commit();
            childrenReparented += phase1Count;
          }

          phase = 'rehome-boards-read';
          const boardsQuery = query(
            collection(db, 'users', userId, DASHBOARDS_SUBPATH),
            where('collectionId', '==', collectionId)
          );
          const boardSnap = await getDocs(boardsQuery);
          phase = 'rehome-boards-write';
          let phase2Batch = writeBatch(db);
          let phase2Count = 0;
          for (const d of boardSnap.docs) {
            if (phase2Count >= 400) {
              await phase2Batch.commit();
              boardsRehomed += phase2Count;
              phase2Batch = writeBatch(db);
              phase2Count = 0;
            }
            phase2Batch.update(d.ref, {
              collectionId: target.parentCollectionId,
              updatedAt: now,
            });
            phase2Count += 1;
          }
          if (phase2Count > 0) {
            await phase2Batch.commit();
            boardsRehomed += phase2Count;
          }

          phase = 'delete-docs';
          const phase3Batch = writeBatch(db);
          phase3Batch.delete(
            doc(db, 'users', userId, COLLECTIONS_SUBPATH, collectionId)
          );
          await phase3Batch.commit();
          collectionsDeleted = 1;
          return;
        }

        const descendantIds = collectDescendantCollectionIds(collectionId);
        const allCollectionIds = [collectionId, ...descendantIds];

        const QUERY_CHUNK = 30;
        let rehomeBatch = writeBatch(db);
        let rehomeCount = 0;
        for (let i = 0; i < allCollectionIds.length; i += QUERY_CHUNK) {
          const chunkIds = allCollectionIds.slice(i, i + QUERY_CHUNK);
          const boardsQuery = query(
            collection(db, 'users', userId, DASHBOARDS_SUBPATH),
            where('collectionId', 'in', chunkIds)
          );
          phase = 'rehome-boards-read';
          const boardDocs = await readAllDocsPaged(boardsQuery);
          phase = 'rehome-boards-write';
          for (const d of boardDocs) {
            if (rehomeCount >= 400) {
              await rehomeBatch.commit();
              boardsRehomed += rehomeCount;
              rehomeBatch = writeBatch(db);
              rehomeCount = 0;
            }
            rehomeBatch.update(d.ref, {
              collectionId: target.parentCollectionId,
              updatedAt: now,
            });
            rehomeCount += 1;
          }
        }
        if (rehomeCount > 0) {
          await rehomeBatch.commit();
          boardsRehomed += rehomeCount;
        }

        phase = 'delete-docs';
        let deleteBatch = writeBatch(db);
        let deleteCount = 0;
        for (const id of allCollectionIds) {
          if (deleteCount >= 400) {
            await deleteBatch.commit();
            collectionsDeleted += deleteCount;
            deleteBatch = writeBatch(db);
            deleteCount = 0;
          }
          deleteBatch.delete(doc(db, 'users', userId, COLLECTIONS_SUBPATH, id));
          deleteCount += 1;
        }
        if (deleteCount > 0) {
          await deleteBatch.commit();
          collectionsDeleted += deleteCount;
        }
      } catch (err) {
        logError('useCollections.deleteCollection', err, {
          userId,
          collectionId,
          mode,
          phase,
          childrenReparented,
          boardsRehomed,
          collectionsDeleted,
        });
        throw err;
      }
    },
    [userId, collections, collectDescendantCollectionIds]
  );

  return useMemo<UseCollectionsResult>(
    () => ({
      collections,
      loading,
      error,
      createCollection,
      renameCollection,
      moveCollection,
      deleteCollection,
      reorderSiblings,
      setCollectionMetadata,
      setCollectionLink,
      setCollectionDefaultBoard,
    }),
    [
      collections,
      loading,
      error,
      createCollection,
      renameCollection,
      moveCollection,
      deleteCollection,
      reorderSiblings,
      setCollectionMetadata,
      setCollectionLink,
      setCollectionDefaultBoard,
    ]
  );
};
