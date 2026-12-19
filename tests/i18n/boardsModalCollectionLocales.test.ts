import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

type LocaleFile = typeof en;

const NON_EN = [
  { code: 'de', locale: de as unknown as LocaleFile },
  { code: 'es', locale: es as unknown as LocaleFile },
  { code: 'fr', locale: fr as unknown as LocaleFile },
];

const BOARDS_MODAL_TRANSLATED_KEYS: [string[], string][] = [
  [['boardsModal', 'title'], en.boardsModal.title],
  [['boardsModal', 'searchPlaceholder'], en.boardsModal.searchPlaceholder],
  [['boardsModal', 'pinnedEmpty'], en.boardsModal.pinnedEmpty],
  [['boardsModal', 'empty'], en.boardsModal.empty],
  [['boardsModal', 'moveTitle'], en.boardsModal.moveTitle],
  [['boardsModal', 'moveDestination'], en.boardsModal.moveDestination],
  [['boardsModal', 'deleteBoardConfirm'], en.boardsModal.deleteBoardConfirm],
  [
    ['boardsModal', 'deleteCollectionConfirm'],
    en.boardsModal.deleteCollectionConfirm,
  ],
  [['boardsModal', 'bulkDeleteConfirm'], en.boardsModal.bulkDeleteConfirm],
  [['boardsModal', 'noBoardsInSelection'], en.boardsModal.noBoardsInSelection],
  [['boardsModal', 'manageAll'], en.boardsModal.manageAll],
  [['boardsModal', 'menu', 'duplicate'], en.boardsModal.menu.duplicate],
  [
    ['boardsModal', 'menu', 'saveAsTemplate'],
    en.boardsModal.menu.saveAsTemplate,
  ],
  [['boardsModal', 'menu', 'setDefault'], en.boardsModal.menu.setDefault],
  [['boardsModal', 'dndFailed'], en.boardsModal.dndFailed],
  [['boardsModal', 'bulkAllFailed'], en.boardsModal.bulkAllFailed],
];

const SHARE_COLLECTION_TRANSLATED_KEYS: [string[], string][] = [
  [['shareCollection', 'title'], en.shareCollection.title],
  [['shareCollection', 'subtitle'], en.shareCollection.subtitle],
  [['shareCollection', 'copyModeHint'], en.shareCollection.copyModeHint],
  [
    ['shareCollection', 'substituteModeHint'],
    en.shareCollection.substituteModeHint,
  ],
  [
    ['shareCollection', 'buildingRequired'],
    en.shareCollection.buildingRequired,
  ],
  [['shareCollection', 'linkCopied'], en.shareCollection.linkCopied],
  [['shareCollection', 'linkCopyFailed'], en.shareCollection.linkCopyFailed],
  [['shareCollection', 'createFailed'], en.shareCollection.createFailed],
  [['shareCollection', 'importFailed'], en.shareCollection.importFailed],
  [['shareCollection', 'notFound'], en.shareCollection.notFound],
  [['shareCollection', 'empty'], en.shareCollection.empty],
  [
    ['shareCollection', 'substituteImportRejected'],
    en.shareCollection.substituteImportRejected,
  ],
];

const IMPORT_SHARED_COLLECTION_TRANSLATED_KEYS: [string[], string][] = [
  [['importSharedCollection', 'title'], en.importSharedCollection.title],
  [['importSharedCollection', 'loading'], en.importSharedCollection.loading],
  [['importSharedCollection', 'notFound'], en.importSharedCollection.notFound],
  [['importSharedCollection', 'import'], en.importSharedCollection.import],
  [
    ['importSharedCollection', 'substituteOnly'],
    en.importSharedCollection.substituteOnly,
  ],
];

const QUICK_ACCESS_TRANSLATED_KEYS: [string[], string][] = [
  [['quickAccess', 'title'], en.quickAccess.title],
  [['quickAccess', 'searchPlaceholder'], en.quickAccess.searchPlaceholder],
  [['quickAccess', 'emptyResults'], en.quickAccess.emptyResults],
];

const COLLECTION_MENU_TRANSLATED_KEYS: [string[], string][] = [
  [['collectionMenu', 'share'], en.collectionMenu.share],
  [['collectionMenu', 'saveAsTemplate'], en.collectionMenu.saveAsTemplate],
];

const SUB_COLLECTIONS_TRANSLATED_KEYS: [string[], string][] = [
  [['subCollections', 'loading'], en.subCollections.loading],
  [['subCollections', 'loadError'], en.subCollections.loadError],
  [['subCollections', 'openBoard'], en.subCollections.openBoard],
];

const TEMPLATE_PICKER_TRANSLATED_KEYS: [string[], string][] = [
  [['templatePicker', 'title'], en.templatePicker.title],
  [['templatePicker', 'loading'], en.templatePicker.loading],
  [['templatePicker', 'loadError'], en.templatePicker.loadError],
  [['templatePicker', 'empty'], en.templatePicker.empty],
  [['templatePicker', 'kindCollection'], en.templatePicker.kindCollection],
];

function get(obj: Record<string, unknown>, path: string[]): unknown {
  return path.reduce<unknown>(
    (acc, key) => (acc as Record<string, unknown>)?.[key],
    obj
  );
}

describe('EN locale — boards/collections i18n baseline', () => {
  it('has boardsModal.title', () => {
    expect(en.boardsModal).toHaveProperty('title');
  });
  it('has shareCollection.title', () => {
    expect(en.shareCollection).toHaveProperty('title');
  });
  it('has importSharedCollection.title', () => {
    expect(en.importSharedCollection).toHaveProperty('title');
  });
  it('has quickAccess.title', () => {
    expect(en.quickAccess).toHaveProperty('title');
  });
  it('has collectionMenu.share', () => {
    expect(en.collectionMenu).toHaveProperty('share');
  });
  it('has subCollections.loading', () => {
    expect(en.subCollections).toHaveProperty('loading');
  });
  it('has templatePicker.title', () => {
    expect(en.templatePicker).toHaveProperty('title');
  });
});

describe.each(NON_EN)(
  '$code locale — boardsModal translated (not EN placeholder)',
  ({ code, locale }) => {
    for (const [keyPath, enValue] of BOARDS_MODAL_TRANSLATED_KEYS) {
      const dotted = keyPath.join('.');
      it(`${code}: ${dotted} is not the English placeholder`, () => {
        const val = get(locale, keyPath);
        expect(
          val,
          `${code}.${dotted} is missing — key must be present in non-EN locale`
        ).toBeDefined();
        expect(
          val,
          `${code}.${dotted} is still the verbatim English string "${enValue}" — needs a real translation`
        ).not.toBe(enValue);
      });
    }
  }
);

describe.each(NON_EN)(
  '$code locale — shareCollection translated (not EN placeholder)',
  ({ code, locale }) => {
    for (const [keyPath, enValue] of SHARE_COLLECTION_TRANSLATED_KEYS) {
      const dotted = keyPath.join('.');
      it(`${code}: ${dotted} is not the English placeholder`, () => {
        const val = get(locale, keyPath);
        expect(
          val,
          `${code}.${dotted} is missing — key must be present in non-EN locale`
        ).toBeDefined();
        expect(
          val,
          `${code}.${dotted} is still the verbatim English string "${enValue}" — needs a real translation`
        ).not.toBe(enValue);
      });
    }
  }
);

describe.each(NON_EN)(
  '$code locale — importSharedCollection translated (not EN placeholder)',
  ({ code, locale }) => {
    for (const [keyPath, enValue] of IMPORT_SHARED_COLLECTION_TRANSLATED_KEYS) {
      const dotted = keyPath.join('.');
      it(`${code}: ${dotted} is not the English placeholder`, () => {
        const val = get(locale, keyPath);
        expect(
          val,
          `${code}.${dotted} is missing — key must be present in non-EN locale`
        ).toBeDefined();
        expect(
          val,
          `${code}.${dotted} is still the verbatim English string "${enValue}" — needs a real translation`
        ).not.toBe(enValue);
      });
    }
  }
);

describe.each(NON_EN)(
  '$code locale — quickAccess translated (not EN placeholder)',
  ({ code, locale }) => {
    for (const [keyPath, enValue] of QUICK_ACCESS_TRANSLATED_KEYS) {
      const dotted = keyPath.join('.');
      it(`${code}: ${dotted} is not the English placeholder`, () => {
        const val = get(locale, keyPath);
        expect(
          val,
          `${code}.${dotted} is missing — key must be present in non-EN locale`
        ).toBeDefined();
        expect(
          val,
          `${code}.${dotted} is still the verbatim English string "${enValue}" — needs a real translation`
        ).not.toBe(enValue);
      });
    }
  }
);

describe.each(NON_EN)(
  '$code locale — collectionMenu translated (not EN placeholder)',
  ({ code, locale }) => {
    for (const [keyPath, enValue] of COLLECTION_MENU_TRANSLATED_KEYS) {
      const dotted = keyPath.join('.');
      it(`${code}: ${dotted} is not the English placeholder`, () => {
        const val = get(locale, keyPath);
        expect(
          val,
          `${code}.${dotted} is missing — key must be present in non-EN locale`
        ).toBeDefined();
        expect(
          val,
          `${code}.${dotted} is still the verbatim English string "${enValue}" — needs a real translation`
        ).not.toBe(enValue);
      });
    }
  }
);

describe.each(NON_EN)(
  '$code locale — subCollections translated (not EN placeholder)',
  ({ code, locale }) => {
    for (const [keyPath, enValue] of SUB_COLLECTIONS_TRANSLATED_KEYS) {
      const dotted = keyPath.join('.');
      it(`${code}: ${dotted} is not the English placeholder`, () => {
        const val = get(locale, keyPath);
        expect(
          val,
          `${code}.${dotted} is missing — key must be present in non-EN locale`
        ).toBeDefined();
        expect(
          val,
          `${code}.${dotted} is still the verbatim English string "${enValue}" — needs a real translation`
        ).not.toBe(enValue);
      });
    }
  }
);

describe.each(NON_EN)(
  '$code locale — templatePicker translated (not EN placeholder)',
  ({ code, locale }) => {
    for (const [keyPath, enValue] of TEMPLATE_PICKER_TRANSLATED_KEYS) {
      const dotted = keyPath.join('.');
      it(`${code}: ${dotted} is not the English placeholder`, () => {
        const val = get(locale, keyPath);
        expect(
          val,
          `${code}.${dotted} is missing — key must be present in non-EN locale`
        ).toBeDefined();
        expect(
          val,
          `${code}.${dotted} is still the verbatim English string "${enValue}" — needs a real translation`
        ).not.toBe(enValue);
      });
    }
  }
);
