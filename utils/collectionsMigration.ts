import type { Dashboard } from '@/types';

export const needsCollectionMigration = (board: Dashboard): boolean => {
  return board.collectionId === undefined || board.isPinned === undefined;
};

export const migrateBoardForCollections = (board: Dashboard): Dashboard => {
  if (!needsCollectionMigration(board)) {
    return board;
  }
  return {
    ...board,
    collectionId: board.collectionId ?? null,
    isPinned: board.isPinned ?? false,
  };
};
