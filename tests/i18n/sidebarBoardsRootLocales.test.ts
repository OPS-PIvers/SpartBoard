import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

type LocaleFile = typeof en;

describe('EN locale — sidebar.boards.rootBoards baseline', () => {
  it('has the sidebar.boards.rootBoards key', () => {
    expect(en.sidebar.boards).toHaveProperty('rootBoards');
  });
});

describe.each([
  {
    code: 'de',
    locale: de as unknown as LocaleFile,
    expectedValue: 'Tafeln',
  },
  {
    code: 'es',
    locale: es as unknown as LocaleFile,
    expectedValue: 'Tableros',
  },
  {
    code: 'fr',
    locale: fr as unknown as LocaleFile,
    expectedValue: 'Tableaux',
  },
])(
  '$code locale — sidebar.boards.rootBoards translation',
  ({ code, locale, expectedValue }) => {
    it(`${code}: value is the locale-native translation`, () => {
      const value = locale.sidebar.boards.rootBoards;
      expect(
        value,
        `${code}.sidebar.boards.rootBoards should be '${expectedValue}' but got '${value}'`
      ).toBe(expectedValue);
    });
  }
);
