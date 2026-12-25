import { describe, expect, it } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';
import untranslated from './untranslatedKeys.json';

const leaves = (node: object, prefix = ''): [string, unknown][] =>
  Object.entries(node).flatMap(([key, child]: [string, unknown]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof child === 'object' && child !== null && !Array.isArray(child)
      ? leaves(child, path)
      : [[path, child]];
  });

const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;

const placeholders = (value: unknown) =>
  [
    ...new Set(
      Array.from(
        String(value).matchAll(/\{\{-?\s*([\w.]+)[^}]*\}\}/g),
        (match) => match[1]
      )
    ),
  ].sort();

const emptyOrNonText = (strings: Map<string, unknown>) =>
  [...strings]
    .filter(([, value]) => typeof value !== 'string' || !value.trim())
    .map(([key]) => key);

const barePlurals = (strings: Map<string, unknown>) =>
  [...strings.keys()].filter(
    (key) => strings.has(`${key}_one`) && strings.has(`${key}_other`)
  );

const english = new Map(leaves(en));

const listed = Object.entries(untranslated).flatMap(([section, keys]) =>
  keys.map((key) => `${section}.${key}`)
);

const translations = [
  { code: 'de', strings: new Map(leaves(de)) },
  { code: 'es', strings: new Map(leaves(es)) },
  { code: 'fr', strings: new Map(leaves(fr)) },
];

const has = (strings: Map<string, unknown>, key: string) =>
  strings.has(key) ||
  (strings.has(`${key}_one`) && strings.has(`${key}_other`));

describe('en locale', () => {
  it('has no bare key beside its own plural forms', () => {
    expect(barePlurals(english)).toEqual([]);
  });

  it('has no empty or non-text value', () => {
    expect(emptyOrNonText(english)).toEqual([]);
  });
});

describe.each(translations)('$code locale', ({ strings }) => {
  it('has every English key that is not listed as untranslated', () => {
    const allowed = new Set(listed);
    expect(
      [...english.keys()].filter(
        (key) => !allowed.has(key) && !has(strings, key)
      )
    ).toEqual([]);
  });

  it('has no key that English lacks', () => {
    expect(
      [...strings.keys()].filter(
        (key) =>
          !english.has(key) && !english.has(key.replace(PLURAL_SUFFIX, ''))
      )
    ).toEqual([]);
  });

  it('has no bare key beside its own plural forms', () => {
    expect(barePlurals(strings)).toEqual([]);
  });

  it('has no empty or non-text value', () => {
    expect(emptyOrNonText(strings)).toEqual([]);
  });

  it('keeps the English placeholders', () => {
    const wrong = [...strings].filter(([key, value]) => {
      const source =
        english.get(key) ?? english.get(key.replace(PLURAL_SUFFIX, ''));
      return (
        placeholders(value).join() !== placeholders(source ?? value).join()
      );
    });
    expect(wrong.map(([key]) => key)).toEqual([]);
  });
});

const PINNED_PLACEHOLDERS = {
  'quizResults.stats.gradedOf': ['m', 'n'],
  'quizResults.stats.barLabel': ['pct'],
  'plcDashboard.assessmentDetail.gradedOfAnswered': [
    'answered',
    'graded',
    'served',
  ],
};

describe.each([{ code: 'en', strings: english }, ...translations])(
  '$code pinned placeholders',
  ({ strings }) => {
    it.each(Object.entries(PINNED_PLACEHOLDERS))('%s', (key, names) => {
      expect(placeholders(strings.get(key))).toEqual(names);
    });
  }
);

describe('untranslatedKeys.json', () => {
  it('lists only English keys that de, es and fr all still lack', () => {
    expect(
      listed.filter(
        (key) =>
          !english.has(key) ||
          translations.some(({ strings }) => has(strings, key))
      )
    ).toEqual([]);
  });
});
