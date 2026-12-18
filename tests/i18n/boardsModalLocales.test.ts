import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_BOARDS_MODAL_KEYS = [
  'select',
  'deselect',
  'colorSaveFailed',
  'collectionMoved',
  'collectionMoveFailed',
] as const;

const OBSOLETE_BOARDS_MODAL_KEYS = [
  'colorPrompt',
  'colorInvalid',
  'colorPicker',
] as const;

type LocaleFile = typeof en;

describe('EN locale — boardsModal baseline', () => {
  it('has all required boardsModal keys', () => {
    for (const key of REQUIRED_BOARDS_MODAL_KEYS) {
      expect(en.boardsModal).toHaveProperty(key);
    }
  });

  it('does not contain obsolete colorPrompt / colorInvalid keys', () => {
    for (const key of OBSOLETE_BOARDS_MODAL_KEYS) {
      expect(en.boardsModal).not.toHaveProperty(key);
    }
  });
});

describe.each([
  { code: 'de', locale: de as unknown as LocaleFile },
  { code: 'es', locale: es as unknown as LocaleFile },
  { code: 'fr', locale: fr as unknown as LocaleFile },
])('$code locale — boardsModal parity with EN', ({ code, locale }) => {
  it(`${code}: has all required boardsModal keys`, () => {
    for (const key of REQUIRED_BOARDS_MODAL_KEYS) {
      expect(
        locale.boardsModal,
        `${code}.boardsModal.${key} is missing`
      ).toHaveProperty(key);
    }
  });

  it(`${code}: does not carry obsolete colorPrompt / colorInvalid keys`, () => {
    for (const key of OBSOLETE_BOARDS_MODAL_KEYS) {
      expect(
        locale.boardsModal,
        `${code}.boardsModal.${key} is an obsolete key that should have been removed`
      ).not.toHaveProperty(key);
    }
  });
});
