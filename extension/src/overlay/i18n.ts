import { createInstance } from 'i18next';
import { glPlayer as glEn, tours as toursEn } from '@/locales/en.json';
import { glPlayer as glEs, tours as toursEs } from '@/locales/es.json';
import { glPlayer as glFr, tours as toursFr } from '@/locales/fr.json';
import { glPlayer as glDe, tours as toursDe } from '@/locales/de.json';

export type OverlayLanguage = 'en' | 'es' | 'fr' | 'de';

/** The overlay language for a browser UI language such as "es-419"; English for anything else. */
export const overlayLanguageFor = (ui: string | undefined): OverlayLanguage => {
  const base = (ui ?? '').toLowerCase().split('-')[0];
  return base === 'es' || base === 'fr' || base === 'de' ? base : 'en';
};

const bundle = (tours: object, gl: { readAloud: string }) => ({
  translation: { tours, glPlayer: { readAloud: gl.readAloud } },
});

/** Its own i18next instance with only the tour strings, so the host page's storage is never read. */
export function createOverlayI18n(lng: OverlayLanguage = 'en') {
  const i18n = createInstance();
  void i18n.init({
    resources: {
      en: bundle(toursEn, glEn),
      es: bundle(toursEs, glEs),
      fr: bundle(toursFr, glFr),
      de: bundle(toursDe, glDe),
    },
    lng,
    fallbackLng: 'en',
    initAsync: false,
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });
  return i18n;
}
