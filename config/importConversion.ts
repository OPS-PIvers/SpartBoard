import type { ImportTarget } from '@/utils/import/contract';

export { MAX_AI_CONVERSIONS_PER_IMPORT } from '@/utils/import/contract';

export const IMPORT_CONVERSION_SETTINGS_DOC = 'import_conversion';

export const IMPORT_STRAIGHT_TO_BOARD_FEATURE = 'import-straight-to-board';

export const IMPORT_SOURCE_KINDS = [
  'web',
  'youtube',
  'spreadsheet',
  'document',
  'picture',
  'form',
  'schoology',
  'slides',
  'webPageFile',
  'course',
  'notebook',
  'text',
] as const;
export type ImportSourceKind = (typeof IMPORT_SOURCE_KINDS)[number];

export const IMPORT_AI_TARGETS = [
  'flashcards',
  'activityWall',
  'board',
  'rubric',
] as const;
export type ImportAiTarget = (typeof IMPORT_AI_TARGETS)[number];

export const isImportAiTarget = (t: ImportTarget): t is ImportAiTarget =>
  (IMPORT_AI_TARGETS as readonly string[]).includes(t);

export const IMPORT_SOURCE_TARGETS: Record<ImportSourceKind, ImportTarget[]> = {
  web: ['embed', 'links', 'flashcards', 'activityWall', 'board', 'rubric'],
  youtube: ['videoActivity', 'embed', 'flashcards', 'activityWall', 'board'],
  spreadsheet: ['quiz', 'questionBank', 'flashcards'],
  document: [
    'quiz',
    'pdf',
    'notebook',
    'guidedLearning',
    'flashcards',
    'activityWall',
    'board',
    'rubric',
  ],
  picture: ['sticker', 'rubric'],
  form: ['quiz', 'poll'],
  schoology: ['rubric', 'activityWall'],
  slides: [
    'notebook',
    'guidedLearning',
    'embed',
    'flashcards',
    'activityWall',
    'board',
  ],
  webPageFile: ['miniApp'],
  course: [
    'quiz',
    'questionBank',
    'pdf',
    'links',
    'flashcards',
    'activityWall',
  ],
  notebook: ['notebook'],
  text: ['flashcards', 'activityWall', 'board', 'rubric'],
};

export const DEFAULT_IMPORT_AI_DAILY_LIMIT = 20;
export const IMPORT_AI_DAILY_LIMIT_MAX = 1000;

export interface ImportSourceSetting {
  enabled: boolean;
  off: ImportTarget[];
}

export interface ImportAiSetting {
  enabled?: boolean;
  dailyLimit?: number;
}

export interface ImportConversionSettings {
  enabled: boolean;
  sources: Record<ImportSourceKind, ImportSourceSetting>;
  ai: Record<ImportAiTarget, ImportAiSetting>;
}

const ON: ImportSourceSetting = { enabled: true, off: [] };

const allSources = (): Record<ImportSourceKind, ImportSourceSetting> =>
  Object.fromEntries(IMPORT_SOURCE_KINDS.map((k) => [k, ON])) as Record<
    ImportSourceKind,
    ImportSourceSetting
  >;

const noAi = (): Record<ImportAiTarget, ImportAiSetting> => ({
  flashcards: {},
  activityWall: {},
  board: {},
  rubric: {},
});

export const DEFAULT_IMPORT_CONVERSION_SETTINGS: ImportConversionSettings = {
  enabled: false,
  sources: allSources(),
  ai: noAi(),
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const validLimit = (v: unknown): number | undefined =>
  typeof v === 'number' &&
  Number.isInteger(v) &&
  v >= 1 &&
  v <= IMPORT_AI_DAILY_LIMIT_MAX
    ? v
    : undefined;

export function normalizeImportConversionSettings(
  raw: unknown
): ImportConversionSettings {
  if (!isObject(raw)) return DEFAULT_IMPORT_CONVERSION_SETTINGS;
  const rawSources = isObject(raw.sources) ? raw.sources : {};
  const rawAi = isObject(raw.ai) ? raw.ai : {};
  const sources = allSources();
  for (const kind of IMPORT_SOURCE_KINDS) {
    const s = rawSources[kind];
    if (!isObject(s)) continue;
    sources[kind] = {
      enabled: s.enabled !== false,
      off: Array.isArray(s.off)
        ? IMPORT_SOURCE_TARGETS[kind].filter((t) =>
            (s.off as unknown[]).includes(t)
          )
        : [],
    };
  }
  const ai = noAi();
  for (const target of IMPORT_AI_TARGETS) {
    const a = rawAi[target];
    if (!isObject(a)) continue;
    const limit = validLimit(a.dailyLimit);
    ai[target] = {
      ...(typeof a.enabled === 'boolean' ? { enabled: a.enabled } : {}),
      ...(limit !== undefined ? { dailyLimit: limit } : {}),
    };
  }
  return { enabled: raw.enabled === true, sources, ai };
}

export const importSourceOffers = (
  settings: ImportConversionSettings,
  kind: ImportSourceKind,
  target: ImportTarget
): boolean => {
  const s = settings.sources[kind];
  return (
    s.enabled &&
    IMPORT_SOURCE_TARGETS[kind].includes(target) &&
    !s.off.includes(target)
  );
};

export const importSourceChecked = (
  settings: ImportConversionSettings,
  kind: ImportSourceKind
): ImportTarget[] =>
  IMPORT_SOURCE_TARGETS[kind].filter(
    (t) => !settings.sources[kind].off.includes(t)
  );

export const importAiFollowsLegacy = (target: ImportAiTarget): boolean =>
  target !== 'rubric';

export const importAiOn = (
  settings: ImportConversionSettings,
  target: ImportTarget
): boolean =>
  isImportAiTarget(target) &&
  (settings.ai[target].enabled ??
    (importAiFollowsLegacy(target) && settings.enabled));

export const importAiDailyLimit = (
  settings: ImportConversionSettings,
  target: ImportAiTarget,
  legacyLimit: unknown
): number =>
  settings.ai[target].dailyLimit ??
  validLimit(legacyLimit) ??
  DEFAULT_IMPORT_AI_DAILY_LIMIT;

export const legacyAiSwitch = (settings: ImportConversionSettings): boolean =>
  IMPORT_AI_TARGETS.some(
    (t) => importAiFollowsLegacy(t) && importAiOn(settings, t)
  );
