import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

type LocaleFile = typeof en;

const NON_EN = [
  { code: 'de', locale: de as unknown as LocaleFile },
  { code: 'es', locale: es as unknown as LocaleFile },
  { code: 'fr', locale: fr as unknown as LocaleFile },
];

describe.each(NON_EN)(
  '$code locale — widgets.timeTool.timer must be translated',
  ({ code, locale }) => {
    it(`${code}: widgets.timeTool.timer is not the verbatim English value "${en.widgets.timeTool.timer}"`, () => {
      expect(
        locale.widgets?.timeTool?.timer,
        `${code}.widgets.timeTool.timer is still the English placeholder — needs a real translation`
      ).not.toBe(en.widgets.timeTool.timer);
    });
  }
);
