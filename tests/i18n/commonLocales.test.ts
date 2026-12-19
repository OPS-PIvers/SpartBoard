import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_COMMON_KEYS = ['saved', 'success', 'error'] as const;

describe('EN locale — common namespace baseline', () => {
  it('has all required common keys', () => {
    for (const key of REQUIRED_COMMON_KEYS) {
      expect(en.common, `en.common.${key} is missing from EN`).toHaveProperty(
        key
      );
    }
  });
});

describe.each([
  { code: 'de', locale: de },
  { code: 'es', locale: es },
  { code: 'fr', locale: fr },
])('$code locale — common namespace parity with EN', ({ code, locale }) => {
  it(`${code}: has all required common keys`, () => {
    for (const key of REQUIRED_COMMON_KEYS) {
      expect(locale.common, `${code}.common.${key} is missing`).toHaveProperty(
        key
      );
    }
  });
});
