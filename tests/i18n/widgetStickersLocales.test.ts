import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_WIDGET_STICKERS_KEYS = [
  'collectionTitle',
  'clearAll',
  'wait',
  'dropOrPaste',
  'toAddCustom',
  'essentials',
  'globalCollection',
  'myCollection',
  'dragOrClick',
  'deleteSticker',
  'dragFromLibrary',
  'stickerAdded',
  'filterAll',
  'filterFavorites',
  'filterMine',
  'reorganizeSticker',
  'favoriteSticker',
] as const;

describe('EN locale — widgets.stickers baseline', () => {
  it('has a widgets.stickers section', () => {
    expect(en).toHaveProperty(['widgets', 'stickers']);
  });

  it('has all required widgets.stickers keys', () => {
    for (const key of REQUIRED_WIDGET_STICKERS_KEYS) {
      expect(
        en.widgets.stickers,
        `en.widgets.stickers.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });
});

describe.each([
  { code: 'de', locale: de },
  { code: 'es', locale: es },
  { code: 'fr', locale: fr },
])('$code locale — widgets.stickers parity with EN', ({ code, locale }) => {
  it(`${code}: has a widgets.stickers section`, () => {
    expect(
      locale,
      `${code}.widgets.stickers section is entirely missing`
    ).toHaveProperty(['widgets', 'stickers']);
  });

  it(`${code}: has all required widgets.stickers keys`, () => {
    for (const key of REQUIRED_WIDGET_STICKERS_KEYS) {
      expect(
        locale,
        `${code}.widgets.stickers.${key} is missing`
      ).toHaveProperty(['widgets', 'stickers', key]);
    }
  });
});
