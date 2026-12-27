import { afterAll, describe, expect, it, vi } from 'vitest';

vi.unmock('react-i18next');
vi.unmock('i18next');

describe('page language', () => {
  afterAll(() => {
    localStorage.removeItem('spart_language');
  });

  it('follows the UI language', async () => {
    const { default: i18n, i18nReady } = await import('@/i18n');
    await i18nReady;
    for (const code of ['es', 'fr', 'de', 'en']) {
      await i18n.changeLanguage(code);
      expect(document.documentElement.lang).toBe(code);
    }
  });
});
