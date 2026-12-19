import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const TRANSLATABLE_KEYS = [
  'presets',
  'typeAll',
  'typeStill',
  'typeUpload',
  'uploadedImage',
  'gradientStart',
  'gradientEnd',
  'directionRight',
  'directionDownRight',
  'directionDown',
  'directionDownLeft',
] as const;

type BackgroundsNs = (typeof en)['backgrounds'];
type LocaleWithBackgrounds = { backgrounds: Record<string, string> };

describe.each([
  { code: 'de', locale: de },
  { code: 'es', locale: es },
  { code: 'fr', locale: fr },
])(
  '$code locale — backgrounds keys must not be verbatim English',
  ({ code, locale }) => {
    it(`${code}: backgrounds namespace exists`, () => {
      expect(locale).toHaveProperty('backgrounds');
    });

    for (const key of TRANSLATABLE_KEYS) {
      it(`${code}.backgrounds.${key} is present and not the English source value`, () => {
        const enVal = (
          en.backgrounds as BackgroundsNs & Record<string, string>
        )[key];
        const localVal = locale.backgrounds[key];

        expect(
          locale.backgrounds,
          `${code}.backgrounds.${key} is missing`
        ).toHaveProperty(key);

        expect(
          localVal,
          `${code}.backgrounds.${key} is still the verbatim English value "${enVal}" — needs a real translation`
        ).not.toBe(enVal);
      });
    }
  }
);

it('fr.backgrounds.typeVideo is "Vidéo" (not the verbatim English "Video")', () => {
  expect(
    (fr as unknown as LocaleWithBackgrounds).backgrounds['typeVideo']
  ).toBe('Vidéo');
});
