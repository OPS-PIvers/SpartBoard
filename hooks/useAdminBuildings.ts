import { useContext, useMemo } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import {
  BUILDINGS,
  Building,
  buildingRecordToBuilding,
} from '@/config/buildings';
import { OPERATOR_ORG_ID } from '@/functions/src/shared/organization';

export function useAdminBuildings(): Building[] {
  const auth = useContext(AuthContext);
  const orgBuildings = auth?.orgBuildings;
  const orgId = auth?.orgId ?? null;

  return useMemo(() => {
    if (orgBuildings && orgBuildings.length > 0) {
      return orgBuildings.map(buildingRecordToBuilding);
    }
    if (orgId !== OPERATOR_ORG_ID) return [];
    return BUILDINGS;
  }, [orgBuildings, orgId]);
}

export function useAdminBuildingsState(): {
  buildings: Building[];
  isLoading: boolean;
} {
  const auth = useContext(AuthContext);
  const orgBuildings = auth?.orgBuildings;
  const orgId = auth?.orgId ?? null;
  const orgBuildingsLoaded = auth?.orgBuildingsLoaded ?? false;

  const buildings = useMemo(() => {
    if (orgBuildings && orgBuildings.length > 0) {
      return orgBuildings.map(buildingRecordToBuilding);
    }
    if (orgId !== OPERATOR_ORG_ID) return [];
    return BUILDINGS;
  }, [orgBuildings, orgId]);

  return { buildings, isLoading: !orgBuildingsLoaded };
}
