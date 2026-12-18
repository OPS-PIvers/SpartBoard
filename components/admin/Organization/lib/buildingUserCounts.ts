import {
  canonicalBuildingId,
  canonicalizeBuildingIds,
} from '@/config/buildings';
import type { BuildingRecord, UserRecord } from '@/types/organization';

export function withDerivedUserCounts(
  buildings: BuildingRecord[],
  users: Pick<UserRecord, 'status' | 'buildingIds'>[]
): BuildingRecord[] {
  const counts = new Map<string, number>();
  for (const u of users) {
    if (u.status === 'inactive') continue;
    for (const id of canonicalizeBuildingIds(u.buildingIds)) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return buildings.map((b) => ({
    ...b,
    users: counts.get(canonicalBuildingId(b.id)) ?? 0,
  }));
}
