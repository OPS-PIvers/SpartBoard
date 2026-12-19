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

describe('EN locale — remote.boardPicker and widgets.random.homeLabelShort baseline', () => {
  it('has remote.boardPicker.title', () => {
    expect(en.remote?.boardPicker).toHaveProperty('title');
  });

  it('has widgets.random.homeLabelShort', () => {
    expect(en.widgets?.random).toHaveProperty('homeLabelShort');
  });
});

describe.each(NON_EN)(
  '$code locale — remote.boardPicker.title and widgets.random.homeLabelShort are translated',
  ({ code, locale }) => {
    it(`${code}: remote.boardPicker.title is present`, () => {
      expect(
        locale,
        `${code}.remote.boardPicker.title is missing`
      ).toHaveProperty(['remote', 'boardPicker', 'title']);
    });

    it(`${code}: remote.boardPicker.title is not the verbatim English value "${en.remote?.boardPicker?.title}"`, () => {
      expect(
        locale.remote?.boardPicker?.title,
        `${code}.remote.boardPicker.title is still the English placeholder — needs a real translation`
      ).not.toBe(en.remote?.boardPicker?.title);
    });

    it(`${code}: widgets.random.homeLabelShort is present`, () => {
      expect(
        locale.widgets?.random,
        `${code}.widgets.random.homeLabelShort is missing`
      ).toHaveProperty('homeLabelShort');
    });

    it(`${code}: widgets.random.homeLabelShort is not the verbatim English value "${en.widgets?.random?.homeLabelShort}"`, () => {
      const val = locale.widgets?.random?.homeLabelShort;
      expect(
        val,
        `${code}.widgets.random.homeLabelShort is still the English placeholder — needs a real translation`
      ).not.toBe(en.widgets?.random?.homeLabelShort);
    });
  }
);

describe('DE locale — exact German translations', () => {
  it('de: remote.boardPicker.title is "Tafeln"', () => {
    expect((de as unknown as LocaleFile).remote?.boardPicker?.title).toBe(
      'Tafeln'
    );
  });

  it('de: widgets.random.homeLabelShort is "HEIM"', () => {
    expect((de as unknown as LocaleFile).widgets?.random?.homeLabelShort).toBe(
      'HEIM'
    );
  });
});
