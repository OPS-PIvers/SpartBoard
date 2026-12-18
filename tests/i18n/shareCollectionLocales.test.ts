import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_KEYS = [
  'title',
  'subtitle',
  'mode',
  'copyMode',
  'copyModeHint',
  'substituteMode',
  'substituteModeHint',
  'subShare',
  'expiresIn',
  'building',
  'buildingRequired',
  'selectBuilding',
  'createLink',
  'creating',
  'createFailed',
  'linkReady',
  'linkCopied',
  'linkCopyFailed',
  'copy',
  'urlLabel',
  'imported',
  'partialImport',
  'importFailed',
  'notFound',
  'empty',
  'invalidShareUrl',
  'substituteImportRejected',
] as const;

const MUST_DIFFER_FROM_EN_KEYS: readonly (keyof ShareCollectionSection)[] = [
  'title',
  'mode',
  'copyMode',
  'substituteMode',
  'expiresIn',
  'building',
  'selectBuilding',
  'createLink',
  'creating',
  'copy',
];

type ShareCollectionSection = (typeof en)['shareCollection'];

interface LocaleWithShareCollection {
  shareCollection: ShareCollectionSection;
}

function getShareCollection(
  locale: LocaleWithShareCollection
): ShareCollectionSection {
  return locale.shareCollection;
}

describe('EN locale — shareCollection baseline', () => {
  it('has a shareCollection section', () => {
    expect(en).toHaveProperty('shareCollection');
  });

  it('has all required shareCollection keys', () => {
    const sc = en.shareCollection;
    for (const key of REQUIRED_KEYS) {
      expect(sc, `en.shareCollection.${key} is missing from EN`).toHaveProperty(
        key
      );
    }
  });
});

describe.each([
  { code: 'de', locale: de },
  { code: 'es', locale: es },
  { code: 'fr', locale: fr },
])('$code locale — shareCollection parity with EN', ({ code, locale }) => {
  const sc = getShareCollection(locale);
  const enSc = en.shareCollection;

  it(`${code}: has a shareCollection section`, () => {
    expect(
      locale,
      `${code}.shareCollection section is entirely missing`
    ).toHaveProperty('shareCollection');
  });

  it(`${code}: has all required shareCollection keys`, () => {
    for (const key of REQUIRED_KEYS) {
      expect(sc, `${code}.shareCollection.${key} is missing`).toHaveProperty(
        key
      );
    }
  });

  it(`${code}: verbatim-EN guard — previously-untranslated keys must differ from EN source`, () => {
    for (const key of MUST_DIFFER_FROM_EN_KEYS) {
      const localeValue = sc[key];
      const enValue = enSc[key];
      expect(
        localeValue,
        `${code}.shareCollection.${key} is still a verbatim-EN placeholder ` +
          `("${enValue}") — translate it for ${code} speakers`
      ).not.toBe(enValue);
    }
  });
});
