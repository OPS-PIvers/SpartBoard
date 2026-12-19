import type {
  ChecklistItem,
  DailySchedule,
  PollOption,
  ScoreboardTeam,
  WidgetType,
} from '@/types';
import { toDefaultSchedules } from '@/components/widgets/Schedule/defaultSchedules';
import { APPEARANCE_CONFIG_KEYS } from '@/utils/widgetConfigPersistence';
import { stableStringify } from '@/utils/stableStringify';

type Values = Record<string, unknown>;

export const SETTINGS_DEFAULT_PRESET_KEY = 'settingsDefault';

const NEVER_SAVED = new Set([
  'managedNotice',
  'manageNotice',
  'view',
  'firstNames',
  'lastNames',
  'names',
  'roster',
  'completedNames',
  'rosterPoolGroupId',
  'lockedRosterGroupIds',
]);

const COMPANION_KEYS: Partial<Record<WidgetType, readonly string[]>> = {
  'concept-web': ['edges'],
  lunchCount: ['lunchTimeMinute'],
  music: ['mySong', 'personalSpotifyLabel', 'personalSpotifyThumbnail'],
  'need-do-put-then': ['visibleSections'],
  weather: ['detailFields', 'source', 'city'],
  embed: ['url', 'html'],
};

const SEED_KEYS = new Set(['schoolSite']);

export function addCarriesContent(config: object | undefined): boolean {
  return !!config && Object.keys(config).some((key) => !SEED_KEYS.has(key));
}

export function settingsDefaultBudget(
  presets: object | undefined,
  type: WidgetType
): number {
  const others = { ...(presets as Values | undefined) };
  const own = { ...(others[type] as Values | undefined) };
  delete own[SETTINGS_DEFAULT_PRESET_KEY];
  others[type] = own;
  return Math.min(
    SETTINGS_DEFAULT_MAX_CHARS,
    PROFILE_PRESETS_MAX_CHARS - JSON.stringify(others).length
  );
}

export const SETTINGS_DEFAULT_MAX_CHARS = 200_000;
const PROFILE_PRESETS_MAX_CHARS = 600_000;

export const SETTINGS_DEFAULT_EXCLUDED_KEYS: Partial<
  Record<WidgetType, readonly string[]>
> = {
  poll: ['activePollSessionId'],
  nextUp: ['activeDriveFileId'],
  weather: ['temp', 'condition', 'lastSync'],
  random: ['lastResult', 'remainingStudents'],
  recessGear: ['linkedWeatherWidgetId'],
  sound: ['quietGoalTeamId', 'quietGoalScoreboardId'],
  'time-tool': ['startLength'],
  pdf: ['activePdfId'],
  'reveal-grid': ['activeDriveFileId'],
  drawing: ['background'],
};

type Normalizer = (
  picked: Values,
  config: Values,
  keys: readonly string[]
) => Values;

const resolveSchedules = (config: Values): DailySchedule[] => {
  const schedules = (config.schedules as DailySchedule[] | undefined) ?? [];
  if (schedules.length > 0) return schedules;
  const items = (config.items as DailySchedule['items'] | undefined) ?? [];
  return items.length > 0
    ? [{ id: 'default', name: 'Default Schedule', items, days: [] }]
    : [];
};

function stripTileChecks(tiles: readonly unknown[]): unknown[] {
  return tiles.flatMap((tile) => {
    if (!tile || typeof tile !== 'object') return [tile];
    const { checked, ...rest } = tile as Values;
    return checked === false ? [] : [rest];
  });
}

const NORMALIZERS: Partial<Record<WidgetType, Normalizer>> = {
  schedule: (picked, config, keys) =>
    keys.includes('schedules')
      ? {
          ...picked,
          schedules: toDefaultSchedules(resolveSchedules(config)),
          items: [],
          settingsSelectedScheduleId: undefined,
        }
      : picked,
  checklist: (picked) =>
    Array.isArray(picked.items)
      ? {
          ...picked,
          items: (picked.items as ChecklistItem[]).map((item) => ({
            ...item,
            completed: false,
          })),
        }
      : picked,
  scoreboard: (picked) =>
    Array.isArray(picked.teams)
      ? {
          ...picked,
          teams: (picked.teams as ScoreboardTeam[]).map(
            ({
              linkedGroupId: _linked,
              linkedRosterGroupId: _rosterGroup,
              memberStudentIds: _students,
              ...team
            }) => ({ ...team, score: 0 })
          ),
        }
      : picked,
  poll: (picked) =>
    Array.isArray(picked.questions)
      ? {
          ...picked,
          questions: (picked.questions as Values[]).map((question) =>
            Array.isArray(question.options)
              ? {
                  ...question,
                  options: (question.options as PollOption[]).map((option) => ({
                    ...option,
                    votes: 0,
                  })),
                }
              : question
          ),
        }
      : picked,
  'reveal-grid': (picked) =>
    Array.isArray(picked.cards)
      ? {
          ...picked,
          cards: (picked.cards as Values[]).map((card) => ({
            ...card,
            isRevealed: false,
          })),
        }
      : picked,
  'need-do-put-then': (picked) =>
    Object.fromEntries(
      Object.entries(picked).map(([key, value]) => [
        key,
        Array.isArray(value) ? stripTileChecks(value) : value,
      ])
    ),
  instructionalRoutines: (picked) =>
    Array.isArray(picked.customSteps)
      ? {
          ...picked,
          customSteps: (picked.customSteps as Values[]).map(
            ({ attachedWidget: _attached, ...step }) => step
          ),
        }
      : picked,
};

export function settingsDefaultKeys(
  type: WidgetType,
  fieldKeys: readonly string[]
): string[] {
  const excluded = new Set(SETTINGS_DEFAULT_EXCLUDED_KEYS[type] ?? []);
  return [...new Set([...fieldKeys, ...(COMPANION_KEYS[type] ?? [])])]
    .filter(
      (key) =>
        !APPEARANCE_CONFIG_KEYS.has(key) &&
        !NEVER_SAVED.has(key) &&
        !excluded.has(key)
    )
    .sort();
}

export function pickSettingsDefault(
  type: WidgetType,
  keys: readonly string[],
  config: Values | undefined
): Values {
  const source = config ?? {};
  const picked: Values = {};
  for (const key of keys) {
    if (source[key] !== undefined) picked[key] = source[key];
  }
  const normalize = NORMALIZERS[type];
  return normalize ? normalize(picked, source, keys) : picked;
}

export function readSavedSettingsDefault(
  presets: Partial<Record<WidgetType, unknown>> | undefined,
  type: WidgetType
): Values | undefined {
  const entry = presets?.[type] as Values | undefined;
  const saved = entry?.[SETTINGS_DEFAULT_PRESET_KEY];
  return saved && typeof saved === 'object' ? (saved as Values) : undefined;
}

export const STARTER_ITEMS_PRESET_KEY = 'starterItems';

const STARTER_ITEM_KEYS = [
  'needItems',
  'doItems',
  'putItems',
  'thenItems',
] as const;

export function toStarterItems(config: Values | undefined): Values {
  const out: Values = {};
  for (const key of STARTER_ITEM_KEYS) {
    const value = config?.[key];
    if (!Array.isArray(value)) continue;
    out[key] =
      key === 'doItems'
        ? value.filter((v): v is string => typeof v === 'string')
        : stripTileChecks(value.filter((v) => v && typeof v === 'object'));
  }
  return out;
}

export function toStarterItemsWrite(config: Values | undefined): Values {
  const items = toStarterItems(config);
  return Object.fromEntries(
    STARTER_ITEM_KEYS.map((key) => [key, items[key] ?? null])
  );
}

export function withoutNdptItems(saved: Values): Values {
  const keys = new Set<string>([...STARTER_ITEM_KEYS, 'materialsSynced']);
  return Object.fromEntries(
    Object.entries(saved).filter(([key]) => !keys.has(key))
  );
}

export function readStarterItems(
  presets: Partial<Record<WidgetType, unknown>> | undefined
): Values | undefined {
  const entry = presets?.['need-do-put-then'] as Values | undefined;
  const saved = entry?.[STARTER_ITEMS_PRESET_KEY];
  if (!saved || typeof saved !== 'object') return undefined;
  const items = toStarterItems(saved as Values);
  return Object.keys(items).length > 0 ? items : undefined;
}

export function readNewestSavedRoom(
  presets: Partial<Record<WidgetType, unknown>> | undefined
): Values | undefined {
  const entry = presets?.['seating-chart'] as Values | undefined;
  const rooms = entry?.savedRooms;
  if (!Array.isArray(rooms)) return undefined;
  const newest = (rooms as Values[])
    .filter(
      (r) =>
        r &&
        typeof r === 'object' &&
        Array.isArray(r.furniture) &&
        r.furniture.length > 0 &&
        r.room &&
        typeof r.room === 'object'
    )
    .sort((a, b) => Number(b.savedAt ?? 0) - Number(a.savedAt ?? 0))[0];
  if (!newest) return undefined;
  return {
    furniture: (newest.furniture as Values[]).map((f) => ({
      ...f,
      id: crypto.randomUUID(),
    })),
    room: newest.room,
    frontSide: newest.frontSide ?? 'top',
  };
}

export function cleanSavedSettingsDefault(
  type: WidgetType,
  saved: Values | undefined
): Values | undefined {
  if (!saved || typeof saved !== 'object') return undefined;
  const excluded = new Set(SETTINGS_DEFAULT_EXCLUDED_KEYS[type] ?? []);
  const cleaned = Object.fromEntries(
    Object.entries(saved).filter(
      ([key, value]) =>
        value !== null &&
        !excluded.has(key) &&
        !NEVER_SAVED.has(key) &&
        !APPEARANCE_CONFIG_KEYS.has(key)
    )
  );
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export type SettingsDefaultsState = {
  keys: string[];
  differs: boolean;
  tooLarge: boolean;
  toSave: Values;
  resetPatch: Values;
};

export function computeSettingsDefaults(
  type: WidgetType,
  keys: readonly string[],
  current: Values | undefined,
  widgetDefaults: Values | undefined,
  buildingConfig: Values | undefined,
  saved: Values | undefined,
  budgetChars = SETTINGS_DEFAULT_MAX_CHARS
): SettingsDefaultsState {
  const effectiveConfig = {
    ...widgetDefaults,
    ...buildingConfig,
    ...cleanSavedSettingsDefault(type, saved),
  };
  const mine = pickSettingsDefault(type, keys, current);
  const effective = pickSettingsDefault(type, keys, effectiveConfig);
  const resetPatch: Values = {};
  for (const key of new Set([...keys, ...Object.keys(effective)])) {
    resetPatch[key] = effective[key];
  }
  const mineText = stableStringify(mine);
  return {
    keys: [...keys],
    differs: mineText !== stableStringify(effective),
    tooLarge: mineText.length > budgetChars,
    toSave: {
      ...Object.fromEntries(keys.map((key) => [key, null])),
      ...mine,
    },
    resetPatch,
  };
}
