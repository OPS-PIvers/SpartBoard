// DEV-only: in-memory library folders shared by the library harness pages.
import { useState } from 'react';
import type { LibraryFolder } from '@/types';
import type { UseFoldersResult } from '@/hooks/useFolders';

const NOW = Date.now();

export const FIXTURE_FOLDERS: LibraryFolder[] = [
  {
    id: 'unit-1',
    name: 'Unit 1: Greetings',
    parentId: null,
    order: 0,
    createdAt: NOW,
  },
  {
    id: 'unit-2',
    name: 'Unit 2: School life',
    parentId: null,
    order: 1,
    createdAt: NOW,
  },
  {
    id: 'unit-2-wk1',
    name: 'Week 1',
    parentId: 'unit-2',
    order: 0,
    createdAt: NOW,
  },
  {
    id: 'unit-2-wk2',
    name: 'Week 2',
    parentId: 'unit-2',
    order: 1,
    createdAt: NOW,
  },
  {
    id: 'unit-2-wk2-quiz',
    name: 'Quiz prep',
    parentId: 'unit-2-wk2',
    order: 0,
    createdAt: NOW,
  },
  {
    id: 'review',
    name: 'Review games',
    parentId: null,
    order: 2,
    createdAt: NOW,
  },
];

/** In-memory folders so the folder view can be exercised without Firestore. */
export const useFixtureFolders = (
  onMoveItem: (itemId: string, folderId: string | null) => void
): UseFoldersResult => {
  const [folders, setFolders] = useState(FIXTURE_FOLDERS);
  const createFolder = (name: string, parentId: string | null) => {
    const id = `folder-${Date.now()}`;
    setFolders((prev) => [
      ...prev,
      { id, name, parentId, order: prev.length, createdAt: Date.now() },
    ]);
    return Promise.resolve(id);
  };
  return {
    folders,
    loading: false,
    error: null,
    createFolder,
    renameFolder: (folderId, nextName) => {
      setFolders((prev) =>
        prev.map((f) => (f.id === folderId ? { ...f, name: nextName } : f))
      );
      return Promise.resolve();
    },
    moveFolder: (folderId, nextParentId) => {
      setFolders((prev) =>
        prev.map((f) =>
          f.id === folderId ? { ...f, parentId: nextParentId } : f
        )
      );
      return Promise.resolve();
    },
    deleteFolder: (folderId) => {
      setFolders((prev) => prev.filter((f) => f.id !== folderId));
      return Promise.resolve(undefined);
    },
    setFolderColor: (folderId, color) => {
      setFolders((prev) =>
        prev.map((f) =>
          f.id === folderId ? { ...f, color: color ?? undefined } : f
        )
      );
      return Promise.resolve();
    },
    setFolderPlcSync: (folderId, plcSync) => {
      setFolders((prev) =>
        prev.map((f) =>
          f.id === folderId
            ? { ...f, plcSync: plcSync.length > 0 ? plcSync : undefined }
            : f
        )
      );
      return Promise.resolve();
    },
    reorderSiblings: (_parentId, orderedIds) => {
      setFolders((prev) =>
        prev.map((f) => {
          const i = orderedIds.indexOf(f.id);
          return i >= 0 ? { ...f, order: i } : f;
        })
      );
      return Promise.resolve();
    },
    moveItem: (itemId, folderId) => {
      onMoveItem(itemId, folderId);
      return Promise.resolve();
    },
  };
};
