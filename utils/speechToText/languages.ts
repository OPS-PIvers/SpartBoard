import { QUIZ_TRANSLATION_LANGUAGES } from '@/config/quizTranslation';

const DICTATION_LOCALES: Readonly<Record<string, string>> = {
  en: 'en-US',
  es: 'es-US',
  ru: 'ru-RU',
  so: 'so-SO',
};

const base = (code: string): string => code.trim().toLowerCase().split('-')[0];

export function dictationLocaleFor(code: string): string | null {
  return DICTATION_LOCALES[base(code)] ?? null;
}

export function dictationLanguages(translationLanguage?: string): string[] {
  const out = ['en'];
  if (!translationLanguage) return out;
  const code = base(translationLanguage);
  if (code !== 'en' && dictationLocaleFor(code)) out.push(code);
  return out;
}

const NATIVE_LABELS: Readonly<Record<string, string>> = {
  en: 'English',
  ...Object.fromEntries(
    QUIZ_TRANSLATION_LANGUAGES.map((l) => [l.code, l.nativeLabel])
  ),
};

export function dictationLanguageLabel(code: string): string {
  return NATIVE_LABELS[base(code)] ?? code.toUpperCase();
}
