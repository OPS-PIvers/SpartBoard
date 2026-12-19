import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

type LocaleFile = typeof en;

function getLeaf(root: unknown, path: string): string | undefined {
  let node: unknown = root;
  for (const segment of path.split('.')) {
    if (node == null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[segment];
  }
  return typeof node === 'string' ? node : undefined;
}

const EN_VALUE = getLeaf(en, 'plcDashboard.search.groupBoards');

describe('EN locale — plcDashboard.search.groupBoards baseline', () => {
  it('key exists', () => {
    expect(
      getLeaf(en, 'plcDashboard.search.groupBoards'),
      'en.plcDashboard.search.groupBoards is missing'
    ).toBeDefined();
  });

  it('EN value is "Boards"', () => {
    expect(EN_VALUE).toBe('Boards');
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
  '$code locale — plcDashboard.search.groupBoards translation',
  ({ code, locale, expectedValue }) => {
    it(`${code}: key is present`, () => {
      expect(
        getLeaf(locale, 'plcDashboard.search.groupBoards'),
        `${code}.plcDashboard.search.groupBoards is missing`
      ).toBeDefined();
    });

    it(`${code}: value is not the verbatim English string "Boards"`, () => {
      const value = getLeaf(locale, 'plcDashboard.search.groupBoards');
      expect(
        value,
        `${code}.plcDashboard.search.groupBoards is still the verbatim EN string "Boards" — ` +
          `should be "${expectedValue}". ` +
          `This is a silent bug: the key is present so the defaultValue fallback never fires, ` +
          `but German users see "Boards" instead of "Tafeln".`
      ).not.toBe(EN_VALUE);
    });

    it(`${code}: value is the locale-native translation`, () => {
      const value = getLeaf(locale, 'plcDashboard.search.groupBoards');
      expect(
        value,
        `${code}.plcDashboard.search.groupBoards should be "${expectedValue}" but got "${value}"`
      ).toBe(expectedValue);
    });
  }
);
