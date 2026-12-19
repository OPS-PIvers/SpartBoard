import type { ConfigForWidget, WidgetType } from '@/types';

export { getAdminBuildingConfig } from '@/utils/adminBuildingConfig';
export {
  APPEARANCE_CONFIG_KEY_LIST,
  mergeWidgetConfig,
} from '@/utils/widgetConfigPersistence';
export { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
export { seedMaterialsConfig } from '@/utils/materialsPreferences';
export { fitTimeToolClock, withTimerStartSeconds } from '@/utils/timeToolClock';

export type WidgetConfigSchemaRoot = { [K in WidgetType]: ConfigForWidget<K> };
