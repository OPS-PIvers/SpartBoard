import { useMemo } from 'react';
import { useAdminSettingsDoc } from '@/hooks/useAdminSettingsDoc';
import type { QuizTranslationSettings } from '@/types';
import {
  DEFAULT_QUIZ_TRANSLATION_SETTINGS,
  QUIZ_TRANSLATION_LANGUAGES,
  QUIZ_TRANSLATION_SETTINGS_DOC,
  normalizeQuizTranslationSettings,
} from '@/config/quizTranslation';

export interface UseQuizTranslationSettings {
  settings: QuizTranslationSettings;
  languages: typeof QUIZ_TRANSLATION_LANGUAGES;
}

export function useQuizTranslationSettings(
  enabled: boolean = true
): UseQuizTranslationSettings {
  const { settings } = useAdminSettingsDoc(
    QUIZ_TRANSLATION_SETTINGS_DOC,
    normalizeQuizTranslationSettings,
    DEFAULT_QUIZ_TRANSLATION_SETTINGS,
    enabled
  );

  const languages = useMemo(
    () =>
      QUIZ_TRANSLATION_LANGUAGES.filter((l) =>
        settings.enabledLanguages.includes(l.code)
      ),
    [settings.enabledLanguages]
  );

  return { settings, languages };
}
