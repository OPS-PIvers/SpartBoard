import type { QuizQuestionType, QuizTranslationSettings } from '@/types';

export function isTranslatableQuestionType(_type: QuizQuestionType): boolean {
  return true;
}

export const QUIZ_TRANSLATION_FEATURE = 'quiz-translation' as const;
export const QUIZ_TRANSLATION_SETTINGS_DOC = 'quiz_translation';

export const QUIZ_TRANSLATION_LANGUAGES: readonly {
  code: string;
  label: string;
  nativeLabel: string;
}[] = [
  { code: 'es', label: 'Spanish', nativeLabel: 'Español' },
  { code: 'so', label: 'Somali', nativeLabel: 'Soomaali' },
  { code: 'hmn', label: 'Hmong', nativeLabel: 'Hmoob' },
  { code: 'ru', label: 'Russian', nativeLabel: 'Русский' },
];

export const QUIZ_TRANSLATION_DEFAULT_CAPS = {
  monthlyCapUnits: 2000,
  monthlyCapOutputTokens: 8_000_000,
} as const;

export const QUIZ_TRANSLATION_ALL_CODES: readonly string[] =
  QUIZ_TRANSLATION_LANGUAGES.map((l) => l.code);

export const DEFAULT_QUIZ_TRANSLATION_SETTINGS: QuizTranslationSettings = {
  enabledLanguages: [...QUIZ_TRANSLATION_ALL_CODES],
  monthlyCapUnits: QUIZ_TRANSLATION_DEFAULT_CAPS.monthlyCapUnits,
  monthlyCapOutputTokens: QUIZ_TRANSLATION_DEFAULT_CAPS.monthlyCapOutputTokens,
  updatedAt: 0,
  updatedBy: '',
};

const positiveInt = (raw: unknown, fallback: number): number =>
  typeof raw === 'number' && Number.isFinite(raw) && raw >= 0
    ? Math.floor(raw)
    : fallback;

export function normalizeQuizTranslationSettings(
  raw: unknown
): QuizTranslationSettings {
  const src = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<
    string,
    unknown
  >;
  const enabled = Array.isArray(src.enabledLanguages)
    ? src.enabledLanguages.filter(
        (c): c is string =>
          typeof c === 'string' && QUIZ_TRANSLATION_ALL_CODES.includes(c)
      )
    : null;
  return {
    enabledLanguages: enabled ?? [...QUIZ_TRANSLATION_ALL_CODES],
    monthlyCapUnits: positiveInt(
      src.monthlyCapUnits,
      QUIZ_TRANSLATION_DEFAULT_CAPS.monthlyCapUnits
    ),
    monthlyCapOutputTokens: positiveInt(
      src.monthlyCapOutputTokens,
      QUIZ_TRANSLATION_DEFAULT_CAPS.monthlyCapOutputTokens
    ),
    updatedAt: positiveInt(src.updatedAt, 0),
    updatedBy: typeof src.updatedBy === 'string' ? src.updatedBy : '',
  };
}

export function monthlyTranslationUsageDocId(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `global_translation_${y}-${m}`;
}
