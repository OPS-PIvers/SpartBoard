import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';

export function useBuildingDefaults<
  T extends object,
  C extends { buildingDefaults?: Record<string, T> },
>(
  config: C & { buildingDefaults?: Record<string, T> },
  onChange: (next: NoInfer<C>) => void,
  emptyFor: (buildingId: string) => NoInfer<T>
) {
  const buildings = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(buildings);
  const canonicalId = canonicalBuildingId(selectedBuildingId);
  const buildingDefaults = canonicalizeBuildingKeyedRecord<T>(
    config.buildingDefaults ?? {}
  );
  const current: T = buildingDefaults[canonicalId] ?? emptyFor(canonicalId);

  const update = (updates: Partial<T>) =>
    onChange({
      ...config,
      buildingDefaults: {
        ...buildingDefaults,
        [canonicalId]: { ...current, ...updates },
      },
    });

  return {
    buildings,
    selectedBuildingId,
    setSelectedBuildingId,
    canonicalId,
    buildingDefaults,
    current,
    update,
  };
}
