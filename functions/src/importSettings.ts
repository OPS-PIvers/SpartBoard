// Mirrors config/importConversion.ts for the server: AI per widget and what each import offers.
export type ImportAiTarget = 'flashcards' | 'activityWall' | 'board' | 'rubric';

/** The import kinds that can make each widget with AI (a spreadsheet is read as rows, never by AI). */
export const IMPORT_AI_TARGET_SOURCES: Record<ImportAiTarget, string[]> = {
  flashcards: ['web', 'youtube', 'document', 'slides', 'course', 'text'],
  activityWall: ['web', 'youtube', 'document', 'slides', 'course', 'text'],
  board: ['web', 'youtube', 'document', 'slides', 'text'],
  rubric: ['web', 'document', 'picture', 'text'],
};

export const IMPORT_AI_USAGE_KEYS: Record<ImportAiTarget, string> = {
  flashcards: 'import-ai-flashcards',
  activityWall: 'import-ai-activity-wall',
  board: 'import-ai-board',
  rubric: 'import-ai-rubric',
};

const LABELS: Record<ImportAiTarget, string> = {
  flashcards: 'Flashcards',
  activityWall: 'Activity Wall',
  board: 'New board',
  rubric: 'Rubric',
};

export const DEFAULT_IMPORT_AI_DAILY_LIMIT = 20;
const MAX_LIMIT = 1000;

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const validLimit = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_LIMIT
    ? v
    : undefined;

/** The Import flag's org limits and whether the caller is outside the org. */
export interface ImportFlagLimits {
  external: boolean;
  externalDailyLimit?: unknown;
  dailyLimitEnabled?: unknown;
}

export const DEFAULT_IMPORT_EXTERNAL_DAILY_LIMIT = 5;

export interface ImportAiAccess {
  on: boolean;
  limit: number;
  usageKey: string;
  limitMessage: string;
}

/** The widget's own AI switch (or the old single one), only while some import that offers it is on and checked. */
export function importAiAccess(
  settings: unknown,
  target: ImportAiTarget,
  legacyLimit: unknown,
  flag?: ImportFlagLimits
): ImportAiAccess {
  const doc = isObject(settings) ? settings : {};
  const ai = isObject(doc.ai) && isObject(doc.ai[target]) ? doc.ai[target] : {};
  const sources = isObject(doc.sources) ? doc.sources : {};
  // Rubric came after the old single switch, so it starts off until turned on.
  const switchOn =
    typeof ai.enabled === 'boolean'
      ? ai.enabled
      : target !== 'rubric' && doc.enabled === true;
  const offered = IMPORT_AI_TARGET_SOURCES[target].some((kind) => {
    const s = sources[kind];
    if (!isObject(s)) return true;
    return (
      s.enabled !== false && !(Array.isArray(s.off) && s.off.includes(target))
    );
  });
  const orgLimit = flag?.external
    ? (validLimit(flag.externalDailyLimit) ??
      DEFAULT_IMPORT_EXTERNAL_DAILY_LIMIT)
    : (validLimit(legacyLimit) ?? DEFAULT_IMPORT_AI_DAILY_LIMIT);
  const uncapped = flag?.dailyLimitEnabled === false;
  const own = validLimit(ai.dailyLimit);
  // An outside caller never exceeds the external limit, as pickOverallLimit does.
  const externalCap =
    flag?.external && !uncapped
      ? (validLimit(flag.externalDailyLimit) ??
        DEFAULT_IMPORT_EXTERNAL_DAILY_LIMIT)
      : Number.POSITIVE_INFINITY;
  const limit =
    own !== undefined
      ? Math.min(own, externalCap)
      : uncapped
        ? Number.POSITIVE_INFINITY
        : orgLimit;
  return {
    on: switchOn && offered,
    limit,
    usageKey: IMPORT_AI_USAGE_KEYS[target],
    limitMessage: `${LABELS[target]} with AI limit reached (${limit} per day). Try again tomorrow.`,
  };
}
