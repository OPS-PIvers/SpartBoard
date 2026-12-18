const TRANSLATION_TTS_LANGUAGE: Record<string, string> = {
  es: 'es-US',
  ru: 'ru-RU',
};

export function ttsLanguageForTranslationLocale(
  locale: string | undefined | null
): string | null {
  if (!locale) return null;
  return TRANSLATION_TTS_LANGUAGE[locale] ?? null;
}
