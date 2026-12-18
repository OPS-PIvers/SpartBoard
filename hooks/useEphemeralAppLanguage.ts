import { useEffect } from 'react';
import i18n from '@/i18n';
import { isAppLocale } from '@/utils/isAppLocale';

const STORAGE_KEY = 'spart_language';

function readKey(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function restoreKey(previous: string | null): void {
  try {
    if (previous === null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, previous);
  } catch {
    // A blocked store can't have been written either; nothing to undo.
  }
}

export function useEphemeralAppLanguage(locale: string | undefined): void {
  useEffect(() => {
    if (!isAppLocale(locale) || i18n.language === locale) return;
    const storedBefore = readKey();
    const languageBefore = i18n.language;
    let cancelled = false;
    void i18n.changeLanguage(locale).finally(() => {
      restoreKey(storedBefore);
      if (cancelled)
        void i18n.changeLanguage(languageBefore).finally(() => {
          restoreKey(storedBefore);
        });
    });
    return () => {
      cancelled = true;
      void i18n
        .changeLanguage(languageBefore)
        .finally(() => restoreKey(storedBefore));
    };
  }, [locale]);
}
