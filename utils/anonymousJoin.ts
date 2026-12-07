import type {
  ClassRoster,
  GlobalFeaturePermission,
  PeriodAccess,
} from '@/types';
import { canonicalizeBuildingIds } from '@/config/buildings';

/** Session fields that decide whether a no-sign-in (PIN) joiner may enter. */
export interface AnonymousJoinSessionFields {
  allowAnonymousJoin?: boolean;
  mode?: string;
}

/** Sign-in-only message shown in place of the PIN form. */
export const ANONYMOUS_JOIN_BLOCKED_MESSAGE = 'Sign in to join this activity.';

/** True when the teacher lacked `anonymous-join` at create time; view-only shares and unstamped sessions stay open. */
export function isAnonymousJoinBlocked(
  session: AnonymousJoinSessionFields | null | undefined
): boolean {
  if (!session) return false;
  return session.allowAnonymousJoin === false && session.mode !== 'view-only';
}

/** False when a building-restricted join-code permission leaves out every building the teacher picked, admins included. */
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

/** Each targeted class's building from its bell period; null for a class with none. */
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

/** The one gate for showing a join code: `anonymous-join` access plus its building list, admins included. With classes, each class's own building decides; a class with none uses the selected buildings. */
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
  // A provider-less mount (sub portal) keeps showing the code.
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
