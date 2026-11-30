import type { GlobalFeaturePermission } from '@/types';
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

/** The one gate for showing a join code: `anonymous-join` access plus its building list, admins included. */
export function canShowJoinCode(
  auth:
    | {
        canAccessFeature?: (id: 'anonymous-join') => boolean;
        globalPermissions?: readonly GlobalFeaturePermission[];
        selectedBuildings?: readonly string[];
      }
    | undefined
): boolean {
  // A provider-less mount (sub portal) keeps showing the code.
  if (!auth) return true;
  return (
    auth.canAccessFeature?.('anonymous-join') !== false &&
    joinCodesAllowedForBuildings(
      auth.globalPermissions?.find((p) => p.featureId === 'anonymous-join'),
      auth.selectedBuildings ?? []
    )
  );
}
