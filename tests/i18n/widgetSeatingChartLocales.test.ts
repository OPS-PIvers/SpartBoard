import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_SEATING_CHART_KEYS = [
  'emptyStateAssignTitle',
  'emptyStateAssignSubtitle',
  'emptyStateSetupTitle',
  'emptyStateFreeform',
  'emptyStateTemplate',
] as const;

describe('EN locale — widgets.seatingChart baseline', () => {
  it('has a widgets.seatingChart section', () => {
    expect(en).toHaveProperty(['widgets', 'seatingChart']);
  });

  it('has all required widgets.seatingChart keys', () => {
    for (const key of REQUIRED_SEATING_CHART_KEYS) {
      expect(
        en.widgets.seatingChart,
        `en.widgets.seatingChart.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });
});

describe.each([
  { code: 'de', locale: de },
  { code: 'es', locale: es },
  { code: 'fr', locale: fr },
])('$code locale — widgets.seatingChart parity with EN', ({ code, locale }) => {
  it(`${code}: has a widgets.seatingChart section`, () => {
    expect(
      locale,
      `${code}.widgets.seatingChart section is entirely missing`
    ).toHaveProperty(['widgets', 'seatingChart']);
  });

  it(`${code}: has all required widgets.seatingChart keys`, () => {
    for (const key of REQUIRED_SEATING_CHART_KEYS) {
      expect(
        (locale as typeof en).widgets.seatingChart,
        `${code}.widgets.seatingChart.${key} is missing`
      ).toHaveProperty(key);
    }
  });
});
