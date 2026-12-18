import { canonicalizeBuildingIds } from '@/config/buildings';
import type { ActorRole, BuildingRecord } from '@/types/organization';

export function resolveActorBuildingIds(
  actorRole: ActorRole,
  memberBuildingIds: string[],
  buildings: Pick<BuildingRecord, 'id'>[]
): string[] {
  if (actorRole === 'building_admin') {
    return canonicalizeBuildingIds(memberBuildingIds);
  }
  return buildings.map((b) => b.id);
}
