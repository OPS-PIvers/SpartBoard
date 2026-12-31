import type {
  FeaturePermission,
  InternalToolType,
  UserTier,
  WidgetType,
} from '@/types';
import { canonicalizeBuildingIds } from '@/config/buildings';
import {
  getWidgetDefaultAccessLevel,
  WIDGET_DEFAULT_MIN_TIER,
} from '@/config/featureDefaults';
import { isExcludedUser } from '@/utils/betaAccess';
import { meetsMinTier } from '@/utils/userTier';

export interface WidgetAccessContext {
  isAdmin: boolean | null;
  email: string | null | undefined;
  isBetaUser: (
    betaUsers: string[],
    email: string | null | undefined
  ) => boolean;
  userTier: UserTier;
  selectedBuildings: readonly string[];
}

export const widgetPermissionType = (widgetType: WidgetType): WidgetType =>
  widgetType === 'ai-responsible-use-card' ? 'ai-responsible-use' : widgetType;

export function resolveWidgetAccess(
  widgetType: WidgetType | InternalToolType,
  permission: FeaturePermission | undefined,
  ctx: WidgetAccessContext
): boolean {
  if (!permission) {
    if (ctx.isAdmin) return true;
    if (getWidgetDefaultAccessLevel(widgetType) === 'admin') return false;
    return meetsMinTier(
      ctx.userTier,
      WIDGET_DEFAULT_MIN_TIER[widgetType as WidgetType]
    );
  }

  if (!permission.enabled) return false;
  if (isExcludedUser(permission.excludedUsers, ctx.email)) return false;
  if (ctx.isAdmin) return true;

  switch (permission.accessLevel) {
    case 'admin':
      return false;
    case 'beta':
      if (!ctx.isBetaUser(permission.betaUsers, ctx.email)) return false;
      break;
    case 'public':
      break;
    default:
      return false;
  }

  if (!meetsMinTier(ctx.userTier, permission.minTier)) return false;

  if (permission.buildings && permission.buildings.length > 0) {
    const allowed = new Set(canonicalizeBuildingIds(permission.buildings));
    if (!ctx.selectedBuildings.some((b) => allowed.has(b))) return false;
  }
  return true;
}
