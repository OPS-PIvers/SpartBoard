import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_LUNCH_COUNT_KEYS = [
  'syncSuccess',
  'syncError',
  'noHotLunch',
  'noBentoBox',
  'hotLunch',
] as const;

describe('EN locale — widgets.lunchCount baseline', () => {
  it('has a widgets.lunchCount section', () => {
    expect(en).toHaveProperty(['widgets', 'lunchCount']);
  });

  it('has all required widgets.lunchCount keys', () => {
    for (const key of REQUIRED_LUNCH_COUNT_KEYS) {
      expect(
        en.widgets.lunchCount,
        `en.widgets.lunchCount.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });
});

describe.each([
  { code: 'de', locale: de },
  { code: 'es', locale: es },
  { code: 'fr', locale: fr },
])('$code locale — widgets.lunchCount parity with EN', ({ code, locale }) => {
  it(`${code}: has a widgets.lunchCount section`, () => {
    expect(
      locale,
      `${code}.widgets.lunchCount section is entirely missing`
    ).toHaveProperty(['widgets', 'lunchCount']);
  });

  it(`${code}: has all required widgets.lunchCount keys`, () => {
    for (const key of REQUIRED_LUNCH_COUNT_KEYS) {
      expect(
        locale,
        `${code}.widgets.lunchCount.${key} is missing`
      ).toHaveProperty(['widgets', 'lunchCount', key]);
    }
  });
});

describe('widgets.lunchCount.assignMore plural forms', () => {
  it.each([
    ['en', en],
    ['es', es],
    ['fr', fr],
    ['de', de],
  ] as const)('%s has one and other forms', (_code, locale) => {
    const lunch = (locale as unknown as { widgets: { lunchCount: object } })
      .widgets.lunchCount;
    expect(lunch).toHaveProperty('assignMore_one');
    expect(lunch).toHaveProperty('assignMore_other');
    expect(lunch).not.toHaveProperty('assignMore');
  });
});
