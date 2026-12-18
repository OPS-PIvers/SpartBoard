import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED = {
  checklist: [
    'poolGroup',
    'poolWholeClass',
    'poolGroupEmpty',
    'rosterGroupsOff',
  ],
  poll: ['importScope', 'importWholeClass', 'importGroupEmpty'],
} as const;

const sectionOf = (
  locale: unknown,
  name: string
): Record<string, unknown> | undefined =>
  ((locale as { widgetSettings?: Record<string, unknown> }).widgetSettings ??
    {})[name] as Record<string, unknown> | undefined;

describe.each([
  { code: 'en', locale: en },
  { code: 'de', locale: de },
  { code: 'es', locale: es },
  { code: 'fr', locale: fr },
])('$code — widget pool-control keys', ({ code, locale }) => {
  it.each(Object.entries(REQUIRED))(
    `${code}: widgetSettings.%s has every pool key`,
    (section, keys) => {
      const bundle = sectionOf(locale, section);
      for (const key of keys) {
        expect(
          bundle,
          `${code}.widgetSettings.${section}.${key} is missing`
        ).toHaveProperty(key);
      }
    }
  );
});
