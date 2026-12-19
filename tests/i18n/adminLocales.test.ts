import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_ADMIN_STICKER_KEYS = [
  'title',
  'saveChanges',
  'discardChanges',
  'confirmDiscardChanges',
  'description',
  'supportedFiles',
  'uploadDescription',
  'dropImages',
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
] as const;

const REQUIRED_ADMIN_PLC_RECOVERY_KEYS = [
  'title',
  'subtitle',
  'empty',
  'leadLabel',
  'membersLabel_one',
  'membersLabel_other',
  'reassignLead',
  'reassignTitle',
  'reassignDescription',
  'newLeadLabel',
  'noEligibleMembers',
  'confirmReassign',
  'reassignSuccess',
  'dissolve',
  'confirmDissolve',
  'dissolveSuccess',
  'actionFailed',
  'cancel',
  'confirm',
] as const;

describe('EN locale — admin namespace baseline', () => {
  it('has an admin section', () => {
    expect(en).toHaveProperty('admin');
  });

  it('has an admin.stickers section', () => {
    expect(en.admin).toHaveProperty('stickers');
  });

  it('has all required admin.stickers keys', () => {
    for (const key of REQUIRED_ADMIN_STICKER_KEYS) {
      expect(
        en.admin.stickers,
        `en.admin.stickers.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });

  it('has an admin.plc.recovery section', () => {
    expect(en).toHaveProperty(['admin', 'plc', 'recovery']);
  });

  it('has all required admin.plc.recovery keys', () => {
    for (const key of REQUIRED_ADMIN_PLC_RECOVERY_KEYS) {
      expect(
        en,
        `en.admin.plc.recovery.${key} is missing from EN`
      ).toHaveProperty(['admin', 'plc', 'recovery', key]);
    }
  });
});

describe.each([
  { code: 'de', locale: de },
  { code: 'es', locale: es },
  { code: 'fr', locale: fr },
])('$code locale — admin namespace parity with EN', ({ code, locale }) => {
  it(`${code}: has an admin section`, () => {
    expect(locale, `${code}.admin section is entirely missing`).toHaveProperty(
      'admin'
    );
  });

  it(`${code}: has an admin.stickers section`, () => {
    expect(locale, `${code}.admin.stickers section is missing`).toHaveProperty([
      'admin',
      'stickers',
    ]);
  });

  it(`${code}: has all required admin.stickers keys`, () => {
    for (const key of REQUIRED_ADMIN_STICKER_KEYS) {
      expect(locale, `${code}.admin.stickers.${key} is missing`).toHaveProperty(
        ['admin', 'stickers', key]
      );
    }
  });

  it(`${code}: has an admin.plc.recovery section`, () => {
    expect(
      locale,
      `${code}.admin.plc.recovery section is missing`
    ).toHaveProperty(['admin', 'plc', 'recovery']);
  });

  it(`${code}: has all required admin.plc.recovery keys`, () => {
    for (const key of REQUIRED_ADMIN_PLC_RECOVERY_KEYS) {
      expect(
        locale,
        `${code}.admin.plc.recovery.${key} is missing`
      ).toHaveProperty(['admin', 'plc', 'recovery', key]);
    }
  });
});

describe('admin.plc.recovery terminology — DE uses "PLG", ES uses "Comunidad", not raw "PLC"', () => {
  it('DE: no admin.plc.recovery value contains the untranslated acronym "PLC"', () => {
    const recovery = de.admin.plc.recovery as Record<string, string>;
    for (const [key, value] of Object.entries(recovery)) {
      expect(
        value,
        `de.admin.plc.recovery.${key} still says "PLC"`
      ).not.toMatch(/\bPLC\b/);
    }
  });

  it('ES: no admin.plc.recovery value contains the untranslated acronym "PLC"', () => {
    const recovery = es.admin.plc.recovery as Record<string, string>;
    for (const [key, value] of Object.entries(recovery)) {
      expect(
        value,
        `es.admin.plc.recovery.${key} still says "PLC"`
      ).not.toMatch(/\bPLC\b/);
    }
  });

  it('DE: admin.plc.recovery uses the established "PLG" term where EN says "PLC"', () => {
    const recovery = de.admin.plc.recovery as Record<string, string>;
    const enRecovery = en.admin.plc.recovery as Record<string, string>;
    for (const key of ['title', 'empty', 'dissolve'] as const) {
      if (/\bPLCs?\b/.test(enRecovery[key])) {
        expect(recovery[key], `de.admin.plc.recovery.${key}`).toMatch(/PLGs?/);
      }
    }
  });

  it('ES: admin.plc.recovery uses the established "Comunidad" term where EN says "PLC"', () => {
    const recovery = es.admin.plc.recovery as Record<string, string>;
    const enRecovery = en.admin.plc.recovery as Record<string, string>;
    for (const key of ['title', 'empty', 'dissolve'] as const) {
      if (/\bPLCs?\b/.test(enRecovery[key])) {
        expect(recovery[key], `es.admin.plc.recovery.${key}`).toMatch(
          /Comunidad(es)?/
        );
      }
    }
  });
});
