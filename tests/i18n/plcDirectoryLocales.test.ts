import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_KEYS = [
  'heading',
  'memberCount',
  'memberCount_other',
  'requestToJoin',
  'requestHint',
  'emptyTitle',
  'noOrgTitle',
  'noOrgSubtitle',
] as const;

describe('EN locale — plcDirectory baseline', () => {
  it('has a plcDirectory section with all required keys', () => {
    expect(en).toHaveProperty('plcDirectory');
    for (const key of REQUIRED_KEYS) {
      expect(
        (en as Record<string, unknown>).plcDirectory,
        `en.plcDirectory.${key} is missing`
      ).toHaveProperty(key);
    }
  });
});

describe.each([
  { code: 'de', locale: de },
  { code: 'es', locale: es },
  { code: 'fr', locale: fr },
])('$code locale — plcDirectory parity with EN', ({ code, locale }) => {
  it(`${code}: has a plcDirectory section`, () => {
    expect(
      locale,
      `${code}.plcDirectory section is entirely missing`
    ).toHaveProperty('plcDirectory');
  });

  it(`${code}: has all required plcDirectory keys`, () => {
    const ns = (locale as Record<string, unknown>).plcDirectory as
      Record<string, unknown> | undefined;
    for (const key of REQUIRED_KEYS) {
      expect(ns, `${code}.plcDirectory.${key} is missing`).toHaveProperty(key);
    }
  });
});
