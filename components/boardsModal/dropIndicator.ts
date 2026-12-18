import { createContext, useContext } from 'react';
import type { Collection, Dashboard } from '@/types';
import { itemsAtFolderLevel, liveFolderOf } from '@/utils/folderLevel';

export type DropMode = 'before' | 'after' | 'into';

export interface DropIndicator {
  id: string;
  mode: DropMode;
}

export const DropIndicatorContext = createContext<DropIndicator | null>(null);

export const useDropMode = (droppableId: string): DropMode | null => {
  const indicator = useContext(DropIndicatorContext);
  return indicator?.id === droppableId ? indicator.mode : null;
};

export const boardsInView = (
  boards: Dashboard[],
  selectedCollectionId: string | null,
  allCollections: Collection[],
  searchActive: boolean
): Dashboard[] => {
  const live = new Set(allCollections.map((c) => c.id));
  const shown =
    selectedCollectionId === null && searchActive
      ? boards
      : itemsAtFolderLevel(
          boards,
          selectedCollectionId,
          liveFolderOf(
            (b) => b.collectionId,
            (id) => live.has(id)
          )
        );
  return shown.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
};

export const siblingCollections = (
  collections: Collection[],
  parentId: string | null,
  allCollections: Collection[] = collections
): Collection[] => {
  const knownIds = new Set(allCollections.map((c) => c.id));
  return collections
    .filter(
      (c) =>
        c.parentCollectionId === parentId ||
        (parentId === null &&
          c.parentCollectionId != null &&
          !knownIds.has(c.parentCollectionId))
    )
    .sort((a, b) => a.order - b.order);
};
