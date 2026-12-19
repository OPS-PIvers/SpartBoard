import type { WidgetConfig, WidgetType } from '@/types';

export const APPEARANCE_CONFIG_KEY_LIST = [
  'fontFamily', // shared TypographySettings
  'fontColor', // shared TypographySettings
  'cardColor', // shared SurfaceColorSettings
  'cardOpacity', // shared SurfaceColorSettings
  'textSizePreset', // shared TextSizePresetSettings
  'bgColor', // TextConfig — sticky-note color
  'fontSize', // TextConfig
  'textColor', // MusicConfig
  'titleColor', // MaterialsConfig
  'scaleMultiplier', // ChecklistConfig
  'layout', // ScoreboardConfig | ExpectationsConfig | MusicConfig
] as const;

export type AppearanceKey = (typeof APPEARANCE_CONFIG_KEY_LIST)[number];

export const APPEARANCE_CONFIG_KEYS = new Set<string>(
  APPEARANCE_CONFIG_KEY_LIST
);

export const PRESET_CONFIG_KEYS = new Set<string>(['savedLibrary']);

export const SAVED_CONFIG_KEY_MIGRATIONS: Partial<
  Record<WidgetType, ReadonlyArray<readonly [string, string]>>
> = {};

function applySavedConfigRenames(
  type: WidgetType,
  stored: Record<string, unknown>
): Record<string, unknown> {
  const renames = SAVED_CONFIG_KEY_MIGRATIONS[type];
  if (!renames?.length) return stored;
  const next = { ...stored };
  for (const [oldKey, newKey] of renames) {
    if (oldKey in next && next[newKey] === undefined)
      next[newKey] = next[oldKey];
  }
  return next;
}

export function pickAppearanceKeys(
  config: Partial<WidgetConfig>
): Partial<WidgetConfig> {
  return Object.fromEntries(
    Object.entries(config).filter(([key]) => APPEARANCE_CONFIG_KEYS.has(key))
  );
}

export function mergeWidgetConfig(
  defaults: Partial<WidgetConfig> | undefined,
  adminConfig: Record<string, unknown> | Partial<WidgetConfig> | undefined,
  saved: Partial<WidgetConfig> | undefined,
  overrides: Partial<WidgetConfig> | undefined
): WidgetConfig {
  return Object.assign(
    {},
    defaults ?? {},
    adminConfig ?? {},
    pickAppearanceKeys(saved ?? {}),
    overrides ?? {}
  ) as WidgetConfig;
}

export type SavedWidgetConfigMap = Partial<
  Record<WidgetType, Partial<WidgetConfig>>
>;

export interface SavedWidgetConfigMigration {
  needsMigration: boolean;
  cleaned: SavedWidgetConfigMap;
  presets: SavedWidgetConfigMap;
}

export function migrateSavedWidgetConfigs(
  raw: SavedWidgetConfigMap,
  existingPresets: SavedWidgetConfigMap = {}
): SavedWidgetConfigMigration {
  const cleaned: SavedWidgetConfigMap = {};
  const presets: SavedWidgetConfigMap = { ...existingPresets };
  let needsMigration = false;

  const entries = Object.entries(raw) as [string, unknown][];
  for (const [type, config] of entries) {
    if (typeof config !== 'object' || config === null) {
      needsMigration = true;
      continue;
    }
    const widgetType = type as WidgetType;
    const stored = applySavedConfigRenames(
      widgetType,
      config as Record<string, unknown>
    );
    const appearance = pickAppearanceKeys(stored);
    if (Object.keys(appearance).length > 0) cleaned[widgetType] = appearance;

    for (const [key, value] of Object.entries(stored)) {
      if (APPEARANCE_CONFIG_KEYS.has(key)) continue;
      needsMigration = true;
      if (PRESET_CONFIG_KEYS.has(key)) {
        const alreadyMoved = existingPresets[widgetType];
        if (alreadyMoved && key in alreadyMoved) continue;
        presets[widgetType] = { ...presets[widgetType], [key]: value };
      }
    }
  }

  return { needsMigration, cleaned, presets };
}
