import type { FeaturePermission, InternalToolType, WidgetType } from '@/types';
import {
  getWidgetDefaultAccessLevel,
  WIDGET_DEFAULT_MIN_TIER,
} from '@/config/featureDefaults';

export const permissionIdentityFields = (
  widgetType: WidgetType | InternalToolType,
  existing: Partial<FeaturePermission> | undefined
): Partial<FeaturePermission> => {
  if (existing?.widgetType) return {};
  const minTier =
    existing?.minTier ?? WIDGET_DEFAULT_MIN_TIER[widgetType as WidgetType];
  return {
    widgetType,
    accessLevel:
      existing?.accessLevel ?? getWidgetDefaultAccessLevel(widgetType),
    betaUsers: existing?.betaUsers ?? [],
    enabled: existing?.enabled ?? true,
    ...(minTier === undefined ? {} : { minTier }),
  };
};
