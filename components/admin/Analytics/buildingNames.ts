import { useMemo } from 'react';
import { canonicalBuildingId, type Building } from '@/config/buildings';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';

export interface BuildingNames {
  buildings: Building[];
  nameOf: (id: string) => string;
}

export function useBuildingNames(): BuildingNames {
  const buildings = useAdminBuildings();
  return useMemo(() => {
    const byId = new Map(buildings.map((b) => [b.id, b.name]));
    return {
      buildings,
      nameOf: (id) =>
        id === 'none'
          ? 'No building'
          : (byId.get(canonicalBuildingId(id)) ?? `Unknown (${id})`),
    };
  }, [buildings]);
}
