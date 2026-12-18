import { useMemo } from 'react';
import { useAuth } from '@/context/useAuth';
import { ClassesGlobalConfig } from '@/types';

export function useClassLinkEnabled(buildingId?: string): boolean {
  const { featurePermissions, orgId } = useAuth();
  return useMemo(() => {
    if (orgId === null) return false;
    if (!buildingId) return true;
    const perm = featurePermissions.find((p) => p.widgetType === 'classes');
    const config = perm?.config as Partial<ClassesGlobalConfig> | undefined;
    return config?.buildingDefaults?.[buildingId]?.classLinkEnabled ?? true;
  }, [featurePermissions, buildingId, orgId]);
}
