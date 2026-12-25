import { useOrgCollection } from '@/hooks/useOrgCollection';
import { useContext } from 'react';
import { isAuthBypass } from '@/config/firebase';
import { callOrgAdmin } from '@/utils/orgAdminClient';
import { AuthContext } from '@/context/AuthContextValue';
import type { BuildingRecord, BuildingType } from '@/types/organization';
import { slugOrFallback } from '@/utils/slug';

export const useOrgBuildings = (orgId: string | null) => {
  const auth = useContext(AuthContext);
  const user = auth?.user ?? null;

  const reuseAuthBuildings = Boolean(orgId) && auth?.orgId === orgId;

  const shouldSubscribe =
    !isAuthBypass && Boolean(user) && Boolean(orgId) && !reuseAuthBuildings;
  const {
    items: ownBuildings,
    error,
    loading: ownLoading,
  } = useOrgCollection<BuildingRecord>(
    orgId,
    'buildings',
    shouldSubscribe,
    'useOrgBuildings'
  );

  const buildings = reuseAuthBuildings
    ? (auth?.orgBuildings ?? [])
    : ownBuildings;
  const loading = reuseAuthBuildings
    ? !(auth?.orgBuildingsLoaded ?? false)
    : ownLoading;

  const addBuilding = async (
    building: Partial<BuildingRecord>
  ): Promise<void> => {
    if (!orgId) {
      throw new Error('No organization selected.');
    }
    const id = building.id ?? slugOrFallback(building.name ?? '', 'building');
    const record: BuildingRecord = {
      id,
      orgId,
      name: building.name ?? '',
      type: (building.type as BuildingType) ?? 'other',
      address: building.address ?? '',
      grades: building.grades ?? '',
      users: 0,
      adminEmails: building.adminEmails ?? [],
    };
    await callOrgAdmin({ action: 'addBuilding', orgId, record: { ...record } });
  };

  const updateBuilding = async (
    id: string,
    patch: Partial<BuildingRecord>
  ): Promise<void> => {
    if (!orgId) {
      throw new Error('No organization selected.');
    }
    const { id: _omitId, orgId: _omitOrg, users: _omitUsers, ...rest } = patch;
    if (Object.keys(rest).length === 0) return;
    await callOrgAdmin({ action: 'updateBuilding', orgId, id, patch: rest });
  };

  const removeBuilding = async (id: string): Promise<void> => {
    if (!orgId) {
      throw new Error('No organization selected.');
    }
    await callOrgAdmin({ action: 'removeBuilding', orgId, id });
  };

  return {
    buildings,
    loading,
    error,
    addBuilding,
    updateBuilding,
    removeBuilding,
  };
};
