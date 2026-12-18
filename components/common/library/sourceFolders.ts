import type { LibraryFolder } from '@/types';
import {
  placementSourceOf,
  type PlacementSource,
} from '@/hooks/useLibraryPlacements';

const SOURCE_FOLDER_PREFIX = 'source:';

export const SOURCE_ORDER: readonly PlacementSource[] = [
  'building',
  'global',
  'plcbank',
];

export const SOURCE_LABELS: Record<
  PlacementSource,
  { folder: string; chip: string }
> = {
  building: { folder: 'From your building', chip: 'Building' },
  global: { folder: 'From the district', chip: 'District' },
  plcbank: { folder: 'From your PLCs', chip: 'PLC' },
};

export const sourceFolderId = (source: PlacementSource): string =>
  `${SOURCE_FOLDER_PREFIX}${source}`;

export const isSourceFolderId = (id: string | null | undefined): boolean =>
  id != null && id.startsWith(SOURCE_FOLDER_PREFIX);

export const sourceFolder = (source: PlacementSource): LibraryFolder => ({
  id: sourceFolderId(source),
  name: SOURCE_LABELS[source].folder,
  parentId: null,
  order: Number.MIN_SAFE_INTEGER + SOURCE_ORDER.indexOf(source),
  createdAt: 0,
  color: 'gray',
});

export const acceptsItem = (
  folderId: string | null,
  itemId: string
): boolean => {
  if (!isSourceFolderId(folderId)) return true;
  const source = placementSourceOf(itemId);
  return source != null && sourceFolderId(source) === folderId;
};

export const ownParentId = (folderId: string | null): string | null =>
  isSourceFolderId(folderId) ? null : folderId;
