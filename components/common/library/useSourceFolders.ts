import { useCallback, useMemo } from 'react';
import type { LibraryFolder } from '@/types';
import {
  placementSourceOf,
  useLibraryPlacements,
  type PlacementSource,
  type PlacementWidget,
} from '@/hooks/useLibraryPlacements';
import {
  SOURCE_LABELS,
  SOURCE_ORDER,
  isSourceFolderId,
  sourceFolder,
  sourceFolderId,
} from './sourceFolders';

export interface SourceFoldersOptions {
  userId: string | undefined;
  widget: PlacementWidget;
  enabled: boolean;
  sourceKeys: readonly string[];
  ownFolders: LibraryFolder[];
}

export interface PlacedItem {
  folderId: string;
  source: PlacementSource;
}

export interface SourceFolders {
  folders: LibraryFolder[];
  folderIdOf: (sourceKey: string) => string;
  placedChip: (sourceKey: string) => string | null;
  move: (sourceKey: string, folderId: string | null) => Promise<void>;
  placed: PlacedItem[];
}

export function useSourceFolders({
  userId,
  widget,
  enabled,
  sourceKeys,
  ownFolders,
}: SourceFoldersOptions): SourceFolders {
  const placements = useLibraryPlacements(userId, enabled ? widget : null);
  const { byKey, place, unplace } = placements;

  const ownIds = useMemo(
    () => new Set(ownFolders.map((f) => f.id)),
    [ownFolders]
  );

  const folders = useMemo(() => {
    if (!enabled) return ownFolders;
    const present = new Set<PlacementSource>();
    for (const key of sourceKeys) {
      const source = placementSourceOf(key);
      if (source) present.add(source);
    }
    const pinned = SOURCE_ORDER.filter((s) => present.has(s)).map(sourceFolder);
    return pinned.length > 0 ? [...pinned, ...ownFolders] : ownFolders;
  }, [enabled, sourceKeys, ownFolders]);

  const filedFolderOf = useCallback(
    (sourceKey: string): string | null => {
      const folderId = byKey.get(sourceKey)?.folderId;
      return folderId != null && ownIds.has(folderId) ? folderId : null;
    },
    [byKey, ownIds]
  );

  const folderIdOf = useCallback(
    (sourceKey: string): string =>
      filedFolderOf(sourceKey) ??
      sourceFolderId(placementSourceOf(sourceKey) ?? 'building'),
    [filedFolderOf]
  );

  const placedChip = useCallback(
    (sourceKey: string): string | null => {
      if (!enabled || filedFolderOf(sourceKey) == null) return null;
      const source = placementSourceOf(sourceKey);
      return source ? SOURCE_LABELS[source].chip : null;
    },
    [enabled, filedFolderOf]
  );

  const move = useCallback(
    async (sourceKey: string, folderId: string | null): Promise<void> => {
      if (folderId == null || isSourceFolderId(folderId)) {
        if (byKey.has(sourceKey)) await unplace(sourceKey);
        return;
      }
      await place(sourceKey, folderId);
    },
    [byKey, place, unplace]
  );

  const placed = useMemo(() => {
    const out: PlacedItem[] = [];
    for (const key of sourceKeys) {
      const folderId = filedFolderOf(key);
      const source = placementSourceOf(key);
      if (folderId != null && source) out.push({ folderId, source });
    }
    return out;
  }, [sourceKeys, filedFolderOf]);

  return useMemo(
    () => ({ folders, folderIdOf, placedChip, move, placed }),
    [folders, folderIdOf, placedChip, move, placed]
  );
}
