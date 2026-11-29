import { describe, expect, it } from 'vitest';
import { createOverlayI18n, overlayLanguageFor } from './i18n';

describe('overlayLanguageFor', () => {
  it('follows Spanish, French and German, and English for the rest', () => {
    expect(overlayLanguageFor('es')).toBe('es');
    expect(overlayLanguageFor('es-419')).toBe('es');
    expect(overlayLanguageFor('ES-mx')).toBe('es');
    expect(overlayLanguageFor('fr-CA')).toBe('fr');
    expect(overlayLanguageFor('de')).toBe('de');
    expect(overlayLanguageFor('en-US')).toBe('en');
    expect(overlayLanguageFor('pt-BR')).toBe('en');
    expect(overlayLanguageFor('')).toBe('en');
    expect(overlayLanguageFor(undefined)).toBe('en');
  });
});

describe('createOverlayI18n', () => {
  it('speaks the language it is given', () => {
    const en = createOverlayI18n().t('tours.progress', {
      current: 2,
      total: 5,
    });
    const es = createOverlayI18n('es').t('tours.progress', {
      current: 2,
      total: 5,
    });
    expect(es).not.toBe(en);
    expect(es).toContain('2');
    expect(es).toContain('5');
  });
});
