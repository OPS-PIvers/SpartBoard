import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_KEYS = [
  'weatherMode',
  'manual',
  'automatic',
  'temperature',
  'condition',
  'sunny',
  'cloudy',
  'rainy',
  'snowy',
  'windy',
  'automaticWeather',
  'weatherSource',
  'openWeather',
  'cityZip',
  'useLocation',
  'refreshWeather',
  'refreshCity',
  'showFeelsLike',
  'hideClothing',
  'syncBackground',
  'secondaryColor',
  'matchText',
  'clothingCard',
] as const;

const BRAND_KEYS = new Set(['openWeather']);

type WeatherSettingsNs = Record<string, string>;

const weatherOf = (locale: unknown): WeatherSettingsNs | undefined =>
  (
    (locale as { widgetSettings?: Record<string, unknown> }).widgetSettings ??
    {}
  ).weather as WeatherSettingsNs | undefined;

describe('EN locale — widgetSettings.weather baseline', () => {
  it('has every required key', () => {
    const weather = weatherOf(en);
    for (const key of REQUIRED_KEYS) {
      expect(
        weather,
        `en.widgetSettings.weather.${key} is missing`
      ).toHaveProperty(key);
    }
  });
});

describe.each([
  { code: 'de', locale: de, cognates: new Set<string>() },
  { code: 'es', locale: es, cognates: new Set(['manual']) },
  { code: 'fr', locale: fr, cognates: new Set<string>() },
])(
  '$code locale — widgetSettings.weather parity with EN',
  ({ code, locale, cognates }) => {
    it(`${code}: has a widgetSettings.weather section`, () => {
      expect(
        weatherOf(locale),
        `${code}.widgetSettings.weather is entirely missing`
      ).toBeDefined();
    });

    for (const key of REQUIRED_KEYS) {
      it(`${code}.widgetSettings.weather.${key} is present`, () => {
        const weather = weatherOf(locale);
        expect(
          weather,
          `${code}.widgetSettings.weather.${key} is missing — resolveLabel() falls back to the raw key "${key}"`
        ).toHaveProperty(key);
      });

      if (!BRAND_KEYS.has(key) && !cognates.has(key)) {
        it(`${code}.widgetSettings.weather.${key} is not the verbatim English value`, () => {
          const enVal = weatherOf(en)?.[key];
          const localVal = weatherOf(locale)?.[key];
          expect(
            localVal,
            `${code}.widgetSettings.weather.${key} is still the English source string "${enVal}"`
          ).not.toBe(enVal);
        });
      }
    }
  }
);
