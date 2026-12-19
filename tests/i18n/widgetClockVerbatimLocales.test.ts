import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

describe('EN locale — widgets.clock.fonts.digital and styles.minimal baseline', () => {
  it('has widgets.clock.fonts.digital', () => {
    expect(en.widgets.clock.fonts).toHaveProperty('digital');
  });

  it('has widgets.clock.styles.minimal', () => {
    expect(en.widgets.clock.styles).toHaveProperty('minimal');
  });
});

describe('FR locale — widgets.clock.fonts.digital must not be verbatim EN', () => {
  it('fr: widgets.clock.fonts.digital is present', () => {
    expect(fr, 'fr.widgets.clock.fonts.digital is missing').toHaveProperty([
      'widgets',
      'clock',
      'fonts',
      'digital',
    ]);
  });

  it('fr: widgets.clock.fonts.digital is NOT the verbatim English value "Digital"', () => {
    expect(
      fr.widgets.clock.fonts.digital,
      'fr.widgets.clock.fonts.digital is still the English placeholder — ' +
        "t('widgets.clock.fonts.digital') has no defaultValue in " +
        'ClockWidget/Settings.tsx:52 and TimeTool/Settings.tsx:457, so ' +
        'FR users see English text in the font selector. ' +
        'Note: fr.widgets.timeTool.digital is already correctly set to ' +
        '"Numérique" — this key was simply missed.'
    ).not.toBe(en.widgets.clock.fonts.digital);
  });
});

describe.each([
  { code: 'de', locale: de },
  { code: 'fr', locale: fr },
])(
  '$code locale — widgets.clock.styles.minimal must not be verbatim EN',
  ({ code, locale }) => {
    it(`${code}: widgets.clock.styles.minimal is present`, () => {
      expect(
        locale,
        `${code}.widgets.clock.styles.minimal is missing`
      ).toHaveProperty(['widgets', 'clock', 'styles', 'minimal']);
    });

    it(`${code}: widgets.clock.styles.minimal is NOT the verbatim English value "Minimal"`, () => {
      expect(
        (locale as typeof en).widgets.clock.styles.minimal,
        `${code}.widgets.clock.styles.minimal is still the English placeholder — ` +
          `t('widgets.clock.styles.minimal') has no defaultValue in ` +
          `ClockWidget/Settings.tsx:66 and TimeTool/Settings.tsx:469, so ` +
          `${code} users see English text in the style selector. ` +
          `ES already has the correct localised value ("Minimalista").`
      ).not.toBe(en.widgets.clock.styles.minimal);
    });
  }
);

describe('ES locale — widgets.clock sanity check (must not regress)', () => {
  it('es: widgets.clock.styles.minimal is not verbatim EN ("Minimalista")', () => {
    expect(
      es.widgets.clock.styles.minimal,
      'es.widgets.clock.styles.minimal regressed to the English value'
    ).not.toBe(en.widgets.clock.styles.minimal);
  });

  it('es: widgets.clock.fonts.digital is present', () => {
    expect(es.widgets.clock.fonts).toHaveProperty('digital');
  });
});
