import { ROOT_COLLECTION_KEY } from '@/types';
import type { Collection, Dashboard } from '@/types';

export const pickInitialBoard = (
  dashboards: Dashboard[],
  lastActiveCollectionId: string | null | undefined,
  lastBoardIdByCollection: Record<string, string> | undefined,
  collections: Collection[]
): Dashboard | null => {
  if (dashboards.length === 0) return null;
  if (lastActiveCollectionId === undefined) {
    return (
      dashboards.find((d) => d.isDefault === true) ?? dashboards[0] ?? null
    );
  }

  const targetCollectionId = lastActiveCollectionId;
  const collectionKey = targetCollectionId ?? ROOT_COLLECTION_KEY;
  const rememberedBoardId = lastBoardIdByCollection?.[collectionKey];

  if (rememberedBoardId) {
    const remembered = dashboards.find((d) => d.id === rememberedBoardId);
    if (
      remembered &&
      (remembered.collectionId ?? null) === targetCollectionId
    ) {
      return remembered;
    }
  }

  if (targetCollectionId !== null) {
    const targetCollection = collections.find(
      (c) => c.id === targetCollectionId
    );
    if (targetCollection?.defaultBoardId) {
      const collectionDefault = dashboards.find(
        (d) =>
          d.id === targetCollection.defaultBoardId &&
          (d.collectionId ?? null) === targetCollectionId
      );
      if (collectionDefault) return collectionDefault;
    }
  }

  const inCollection = dashboards
    .filter((d) => (d.collectionId ?? null) === targetCollectionId)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  if (inCollection.length > 0) return inCollection[0];

  return dashboards.find((d) => d.isDefault === true) ?? dashboards[0] ?? null;
};
