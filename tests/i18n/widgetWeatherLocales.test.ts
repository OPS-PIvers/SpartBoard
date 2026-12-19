import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_WEATHER_TOP_KEYS = [
  'actual',
  'feelsLike',
  'weatherImageAlt',
  'connectedTo',
  'stationFailed',
  'serviceNotConfigured',
  'invalidApiKey',
  'updatedFor',
  'syncFailed',
  'enterCity',
  'geoNotSupported',
  'locationDenied',
  'prioritizeFeelsLike',
  'hideClothing',
  'syncBackground',
  'manual',
  'automatic',
  'temperature',
  'condition',
  'manualMode',
  'managedByAdmin',
  'schoolStation',
  'stationReady',
  'refreshStation',
  'serviceNotConfiguredAdmin',
  'cityZip',
  'cityPlaceholder',
  'or',
  'useLocation',
  'messageTemplate',
] as const;

const REQUIRED_CONDITIONS_KEYS = [
  'sunny',
  'clear',
  'cloudy',
  'clouds',
  'rainy',
  'rain',
  'drizzle',
  'snowy',
  'snow',
  'windy',
  'squall',
  'tornado',
] as const;

const REQUIRED_CLOTHING_KEYS = [
  'heavyCoat',
  'lightJacket',
  'longSleeves',
  'shortSleeves',
] as const;

describe('EN locale — widgets.weather baseline', () => {
  it('has a widgets.weather section', () => {
    expect(en).toHaveProperty(['widgets', 'weather']);
  });

  it('has all required top-level weather keys', () => {
    for (const key of REQUIRED_WEATHER_TOP_KEYS) {
      expect(
        en.widgets.weather,
        `en.widgets.weather.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });

  it('has a widgets.weather.conditions sub-section', () => {
    expect(
      en.widgets.weather,
      'en.widgets.weather.conditions is missing'
    ).toHaveProperty('conditions');
  });

  it('has all required widgets.weather.conditions keys', () => {
    for (const key of REQUIRED_CONDITIONS_KEYS) {
      expect(
        en.widgets.weather.conditions,
        `en.widgets.weather.conditions.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });

  it('has a widgets.weather.clothing sub-section', () => {
    expect(
      en.widgets.weather,
      'en.widgets.weather.clothing is missing'
    ).toHaveProperty('clothing');
  });

  it('has all required widgets.weather.clothing keys', () => {
    for (const key of REQUIRED_CLOTHING_KEYS) {
      expect(
        en.widgets.weather.clothing,
        `en.widgets.weather.clothing.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });
});

describe.each([
  { code: 'de', locale: de },
  { code: 'es', locale: es },
  { code: 'fr', locale: fr },
])('$code locale — widgets.weather parity with EN', ({ code, locale }) => {
  it(`${code}: has a widgets.weather section`, () => {
    expect(
      locale,
      `${code}.widgets.weather section is entirely missing`
    ).toHaveProperty(['widgets', 'weather']);
  });

  it(`${code}: has all required top-level weather keys (no defaultValue — loud bugs)`, () => {
    for (const key of REQUIRED_WEATHER_TOP_KEYS) {
      expect(
        locale,
        `${code}.widgets.weather.${key} is missing — LOUD bug (no defaultValue fallback)`
      ).toHaveProperty(['widgets', 'weather', key]);
    }
  });

  it(`${code}: has a widgets.weather.conditions sub-section`, () => {
    expect(
      locale,
      `${code}.widgets.weather.conditions section is missing`
    ).toHaveProperty(['widgets', 'weather', 'conditions']);
  });

  it(`${code}: has all required widgets.weather.conditions keys`, () => {
    for (const key of REQUIRED_CONDITIONS_KEYS) {
      expect(
        locale,
        `${code}.widgets.weather.conditions.${key} is missing`
      ).toHaveProperty(['widgets', 'weather', 'conditions', key]);
    }
  });

  it(`${code}: has a widgets.weather.clothing sub-section`, () => {
    expect(
      locale,
      `${code}.widgets.weather.clothing section is missing`
    ).toHaveProperty(['widgets', 'weather', 'clothing']);
  });

  it(`${code}: has all required widgets.weather.clothing keys`, () => {
    for (const key of REQUIRED_CLOTHING_KEYS) {
      expect(
        locale,
        `${code}.widgets.weather.clothing.${key} is missing`
      ).toHaveProperty(['widgets', 'weather', 'clothing', key]);
    }
  });
});
