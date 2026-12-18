import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_RESTRICTIONS_KEYS = [
  'addRestrictions',
  'hideRestrictions',
  'restrictionsHeader',
  'restrictionsNone',
  'restrictionsCount_one',
  'restrictionsCount_other',
  'restrictionsPickerLabel',
  'restrictionsFilter',
  'restrictionsEmptyRoster',
  'restrictionsNoMatches',
] as const;

type LocaleFile = typeof en;

describe('EN locale — sidebar.classes.restrictions* baseline', () => {
  it('has a sidebar.classes section', () => {
    expect(en.sidebar).toHaveProperty('classes');
  });

  it('has all required sidebar.classes restrictions keys', () => {
    for (const key of REQUIRED_RESTRICTIONS_KEYS) {
      expect(
        en.sidebar.classes,
        `en.sidebar.classes.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });
});

describe.each([
  { code: 'de', locale: de as unknown as LocaleFile },
  { code: 'es', locale: es as unknown as LocaleFile },
  { code: 'fr', locale: fr as unknown as LocaleFile },
])(
  '$code locale — sidebar.classes.restrictions* parity with EN',
  ({ code, locale }) => {
    it(`${code}: has a sidebar.classes section`, () => {
      expect(
        locale.sidebar,
        `${code}.sidebar.classes section is entirely missing`
      ).toHaveProperty('classes');
    });

    it(`${code}: has all required sidebar.classes restrictions keys`, () => {
      const classes = (locale.sidebar as Record<string, unknown>).classes as
        Record<string, unknown> | undefined;
      for (const key of REQUIRED_RESTRICTIONS_KEYS) {
        expect(
          classes,
          `${code}.sidebar.classes.${key} is missing`
        ).toHaveProperty(key);
      }
    });
  }
);
