import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_WIDGET_WINDOW_ACTION_KEYS = [
  'takeScreenshot',
  'annotate',
  'duplicate',
  'moreActions',
  'recordScreen',
  'stopRecording',
  'restore',
  'maximize',
  'minimize',
] as const;

describe('EN locale — widgetWindow action keys baseline', () => {
  it('has a widgetWindow section', () => {
    expect(en).toHaveProperty('widgetWindow');
  });

  it('has all required widgetWindow action keys', () => {
    for (const key of REQUIRED_WIDGET_WINDOW_ACTION_KEYS) {
      expect(
        en.widgetWindow,
        `en.widgetWindow.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });
});

describe.each([
  { code: 'de', locale: de },
  { code: 'es', locale: es },
  { code: 'fr', locale: fr },
])(
  '$code locale — widgetWindow action keys parity with EN',
  ({ code, locale }) => {
    it(`${code}: has a widgetWindow section`, () => {
      expect(
        locale,
        `${code}.widgetWindow section is entirely missing`
      ).toHaveProperty('widgetWindow');
    });

    it(`${code}: has all required widgetWindow action keys`, () => {
      for (const key of REQUIRED_WIDGET_WINDOW_ACTION_KEYS) {
        expect(locale, `${code}.widgetWindow.${key} is missing`).toHaveProperty(
          ['widgetWindow', key]
        );
      }
    });
  }
);
