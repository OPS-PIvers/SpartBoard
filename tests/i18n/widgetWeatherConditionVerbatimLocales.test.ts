import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

describe('EN locale — widgets.weather.condition baseline', () => {
  it('has widgets.weather.condition', () => {
    expect(en.widgets.weather).toHaveProperty('condition');
  });
});

describe('FR locale — widgets.weather.condition must not be verbatim EN', () => {
  it('fr: widgets.weather.condition is present', () => {
    expect(fr, 'fr.widgets.weather.condition is missing').toHaveProperty([
      'widgets',
      'weather',
      'condition',
    ]);
  });

  it('fr: widgets.weather.condition is NOT the verbatim English value "Condition"', () => {
    expect(fr.widgets.weather.condition).not.toBe(en.widgets.weather.condition);
  });
});

describe('DE locale — widgets.weather.condition sanity check (must not regress)', () => {
  it('de: widgets.weather.condition is not verbatim EN ("Wetterlage")', () => {
    expect(
      de.widgets.weather.condition,
      'de.widgets.weather.condition regressed to the English value'
    ).not.toBe(en.widgets.weather.condition);
  });
});

describe('ES locale — widgets.weather.condition sanity check (must not regress)', () => {
  it('es: widgets.weather.condition is not verbatim EN ("Condición")', () => {
    expect(
      es.widgets.weather.condition,
      'es.widgets.weather.condition regressed to the English value'
    ).not.toBe(en.widgets.weather.condition);
  });
});
