import {
  closestCenter,
  pointerWithin,
  rectIntersection,
  type CollisionDetection,
} from '@dnd-kit/core';

export interface FolderDropData {
  type: 'folder';
  folderId: string | null;
}

export interface ItemMergeDropData {
  type: 'item-merge';
  itemId: string;
}

export const itemMergeDroppableId = (itemId: string): string =>
  `merge:${itemId}`;

export const folderRowDroppableId = (folderId: string): string =>
  `folder-row:${folderId}`;
export const crumbDroppableId = (folderId: string | null): string =>
  `crumb:${folderId ?? 'root'}`;

const MERGE_EDGE_FRACTION = 0.25;

export const FOLDER_DROPPABLE_PREFIX = 'folder:';

export const folderDroppableId = (folderId: string | null): string =>
  `${FOLDER_DROPPABLE_PREFIX}${folderId ?? 'root'}`;

export const folderAwareCollisionDetection: CollisionDetection = (args) => {
  const folderContainers = args.droppableContainers.filter((c) => {
    const data = c.data.current as FolderDropData | undefined;
    return data?.type === 'folder';
  });
  const mergeContainers = args.droppableContainers.filter((c) => {
    const data = c.data.current as ItemMergeDropData | undefined;
    return data?.type === 'item-merge';
  });
  const cardContainers = args.droppableContainers.filter((c) => {
    const data = c.data.current as
      FolderDropData | ItemMergeDropData | undefined;
    return data?.type !== 'folder' && data?.type !== 'item-merge';
  });

  if (folderContainers.length > 0) {
    const pointerHits = pointerWithin({
      ...args,
      droppableContainers: folderContainers,
    });
    if (pointerHits.length > 0) return pointerHits;
    if (!args.pointerCoordinates) {
      const rectHits = rectIntersection({
        ...args,
        droppableContainers: folderContainers,
      });
      if (rectHits.length > 0) return rectHits;
    }
  }

  const pointer = args.pointerCoordinates;
  if (pointer && mergeContainers.length > 0) {
    for (const container of mergeContainers) {
      const data = container.data.current as ItemMergeDropData;
      if (data.itemId === String(args.active.id)) continue;
      const rect = args.droppableRects.get(container.id);
      if (!rect) continue;
      if (
        pointer.x < rect.left ||
        pointer.x > rect.left + rect.width ||
        pointer.y < rect.top ||
        pointer.y > rect.top + rect.height
      ) {
        continue;
      }
      const edge = rect.height * MERGE_EDGE_FRACTION;
      if (
        pointer.y > rect.top + edge &&
        pointer.y < rect.top + rect.height - edge
      ) {
        return [{ id: container.id, data: { droppableContainer: container } }];
      }
      break;
    }
  }

  return closestCenter({ ...args, droppableContainers: cardContainers });
};
