import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_CLOCK_TOP_KEYS = [
  'format24',
  'showSeconds',
  'typography',
  'displayStyle',
  'colorPalette',
  'glow',
] as const;

const REQUIRED_CLOCK_FONT_KEYS = [
  'inherit',
  'digital',
  'modern',
  'school',
] as const;

const REQUIRED_CLOCK_STYLE_KEYS = ['default', 'lcd', 'minimal'] as const;

const REQUIRED_SCHEDULE_KEYS = ['startTimer', 'startTimerUntil'] as const;

const REQUIRED_BOARDS_KEYS = ['create', 'enterBoardData', 'imported'] as const;

describe('EN locale — widgets.clock baseline', () => {
  it('has a widgets.clock section', () => {
    expect(en).toHaveProperty(['widgets', 'clock']);
  });

  it('has all required top-level clock keys', () => {
    for (const key of REQUIRED_CLOCK_TOP_KEYS) {
      expect(
        en.widgets.clock,
        `en.widgets.clock.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });

  it('has a widgets.clock.fonts sub-section', () => {
    expect(
      en.widgets.clock,
      'en.widgets.clock.fonts is missing'
    ).toHaveProperty('fonts');
  });

  it('has all required widgets.clock.fonts keys', () => {
    for (const key of REQUIRED_CLOCK_FONT_KEYS) {
      expect(
        en.widgets.clock.fonts,
        `en.widgets.clock.fonts.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });

  it('has a widgets.clock.styles sub-section', () => {
    expect(
      en.widgets.clock,
      'en.widgets.clock.styles is missing'
    ).toHaveProperty('styles');
  });

  it('has all required widgets.clock.styles keys', () => {
    for (const key of REQUIRED_CLOCK_STYLE_KEYS) {
      expect(
        en.widgets.clock.styles,
        `en.widgets.clock.styles.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });
});

describe('EN locale — widgets.schedule baseline', () => {
  it('has a widgets.schedule section', () => {
    expect(en).toHaveProperty(['widgets', 'schedule']);
  });

  it('has all required schedule keys', () => {
    for (const key of REQUIRED_SCHEDULE_KEYS) {
      expect(
        en.widgets.schedule,
        `en.widgets.schedule.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });
});

describe('EN locale — sidebar.boards baseline', () => {
  it('has all required sidebar.boards keys', () => {
    for (const key of REQUIRED_BOARDS_KEYS) {
      expect(
        en.sidebar.boards,
        `en.sidebar.boards.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });
});

describe.each([
  { code: 'de', locale: de },
  { code: 'es', locale: es },
  { code: 'fr', locale: fr },
])('$code locale — widgets.clock parity with EN', ({ code, locale }) => {
  it(`${code}: has a widgets.clock section`, () => {
    expect(
      locale,
      `${code}.widgets.clock section is entirely missing — LOUD bug (no defaultValue fallback)`
    ).toHaveProperty(['widgets', 'clock']);
  });

  it(`${code}: has all required top-level clock keys (no defaultValue — loud bugs)`, () => {
    for (const key of REQUIRED_CLOCK_TOP_KEYS) {
      expect(
        locale,
        `${code}.widgets.clock.${key} is missing — LOUD bug (no defaultValue fallback)`
      ).toHaveProperty(['widgets', 'clock', key]);
    }
  });

  it(`${code}: has a widgets.clock.fonts sub-section`, () => {
    expect(
      locale,
      `${code}.widgets.clock.fonts sub-section is missing`
    ).toHaveProperty(['widgets', 'clock', 'fonts']);
  });

  it(`${code}: has all required widgets.clock.fonts keys`, () => {
    for (const key of REQUIRED_CLOCK_FONT_KEYS) {
      expect(
        locale,
        `${code}.widgets.clock.fonts.${key} is missing`
      ).toHaveProperty(['widgets', 'clock', 'fonts', key]);
    }
  });

  it(`${code}: has a widgets.clock.styles sub-section`, () => {
    expect(
      locale,
      `${code}.widgets.clock.styles sub-section is missing`
    ).toHaveProperty(['widgets', 'clock', 'styles']);
  });

  it(`${code}: has all required widgets.clock.styles keys`, () => {
    for (const key of REQUIRED_CLOCK_STYLE_KEYS) {
      expect(
        locale,
        `${code}.widgets.clock.styles.${key} is missing`
      ).toHaveProperty(['widgets', 'clock', 'styles', key]);
    }
  });
});

describe.each([
  { code: 'de', locale: de },
  { code: 'es', locale: es },
  { code: 'fr', locale: fr },
])('$code locale — widgets.schedule parity with EN', ({ code, locale }) => {
  it(`${code}: has a widgets.schedule section`, () => {
    expect(
      locale,
      `${code}.widgets.schedule section is entirely missing — LOUD bug (no defaultValue fallback)`
    ).toHaveProperty(['widgets', 'schedule']);
  });

  it(`${code}: has all required schedule keys (no defaultValue — loud bugs)`, () => {
    for (const key of REQUIRED_SCHEDULE_KEYS) {
      expect(
        locale,
        `${code}.widgets.schedule.${key} is missing — LOUD bug (no defaultValue fallback)`
      ).toHaveProperty(['widgets', 'schedule', key]);
    }
  });
});

describe.each([
  { code: 'de', locale: de },
  { code: 'fr', locale: fr },
])('$code locale — sidebar.boards missing keys', ({ code, locale }) => {
  it(`${code}: has all required sidebar.boards keys`, () => {
    for (const key of REQUIRED_BOARDS_KEYS) {
      expect(locale, `${code}.sidebar.boards.${key} is missing`).toHaveProperty(
        ['sidebar', 'boards', key]
      );
    }
  });
});
