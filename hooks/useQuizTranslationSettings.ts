import { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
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
  const [settings, setSettings] = useState<QuizTranslationSettings>(
    DEFAULT_QUIZ_TRANSLATION_SETTINGS
  );

  useEffect(() => {
    if (!enabled) return;
    return onSnapshot(
      doc(db, 'admin_settings', QUIZ_TRANSLATION_SETTINGS_DOC),
      (snap) =>
        setSettings(
          snap.exists()
            ? normalizeQuizTranslationSettings(snap.data())
            : DEFAULT_QUIZ_TRANSLATION_SETTINGS
        ),
      () => setSettings(DEFAULT_QUIZ_TRANSLATION_SETTINGS)
    );
  }, [enabled]);

  const languages = useMemo(
    () =>
      QUIZ_TRANSLATION_LANGUAGES.filter((l) =>
        settings.enabledLanguages.includes(l.code)
      ),
    [settings.enabledLanguages]
  );

  return { settings, languages };
}
