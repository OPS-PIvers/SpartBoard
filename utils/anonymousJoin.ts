import type {
  ClassRoster,
  GlobalFeaturePermission,
  PeriodAccess,
} from '@/types';
import { canonicalizeBuildingIds } from '@/config/buildings';

export interface AnonymousJoinSessionFields {
  allowAnonymousJoin?: boolean;
  mode?: string;
}

export const ANONYMOUS_JOIN_BLOCKED_MESSAGE = 'Sign in to join this activity.';

export function isAnonymousJoinBlocked(
  session: AnonymousJoinSessionFields | null | undefined
): boolean {
  if (!session) return false;
  return session.allowAnonymousJoin === false && session.mode !== 'view-only';
}

export const joinCodesAllowedForBuildings = (
  permission:
    Pick<GlobalFeaturePermission, 'enabled' | 'buildings'> | undefined,
  selectedBuildings: readonly string[]
): boolean => {
  if (!permission) return true;
  if (!permission.enabled) return false;
  if (!permission.buildings || permission.buildings.length === 0) return true;
  const allowed = new Set(canonicalizeBuildingIds(permission.buildings));
  return selectedBuildings.some((b) => allowed.has(b));
};

export function classBuildingIds(
  run: {
    periodAccess?: Record<string, Pick<PeriodAccess, 'rosterId'>> | null;
    rosterIds?: readonly string[] | null;
  },
  rosters: readonly Pick<ClassRoster, 'id' | 'bellPeriod'>[]
): (string | null)[] {
  const ids = new Set<string>(run.rosterIds ?? []);
  for (const [key, row] of Object.entries(run.periodAccess ?? {}))
    ids.add(row.rosterId ?? key);
  return [...ids].map(
    (id) => rosters.find((r) => r.id === id)?.bellPeriod?.buildingId ?? null
  );
}

export function canShowJoinCode(
  auth:
    | {
        canAccessFeature?: (id: 'anonymous-join') => boolean;
        globalPermissions?: readonly GlobalFeaturePermission[];
        selectedBuildings?: readonly string[];
      }
    | undefined,
  classBuildings: readonly (string | null)[] = []
): boolean {
  if (!auth) return true;
  if (auth.canAccessFeature?.('anonymous-join') === false) return false;
  const permission = auth.globalPermissions?.find(
    (p) => p.featureId === 'anonymous-join'
  );
  const selected = auth.selectedBuildings ?? [];
  if (classBuildings.length === 0)
    return joinCodesAllowedForBuildings(permission, selected);
  return classBuildings.some((b) =>
    joinCodesAllowedForBuildings(
      permission,
      b ? canonicalizeBuildingIds([b]) : selected
    )
  );
}
