import type { Building } from '@/config/buildings';

export const libraryBuildingLabel = (
  selected: string[] | undefined,
  buildings: Building[]
): string => {
  if (!selected || selected.length === 0) return 'All Buildings';
  if (selected.length === buildings.length) return 'All Buildings';
  return selected
    .map((id) => buildings.find((b) => b.id === id)?.name ?? id)
    .join(', ');
};
