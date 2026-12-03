import { describe, expect, it } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

type Tree = { [k: string]: string | Tree };

// PLC page says Assessments; these strings still name the Quiz widget on purpose.
const WIDGET_KEYS = new Set([
  'newAssignment.quiz.ctaDisabledEmpty',
  'rubricLibrary.sharePickerEmpty',
  'bankLibrary.emptyHint',
  'bankLibrary.sharePickerEmpty',
  'assessmentList.showInQuizLibrary',
]);

function flatten(o: Tree, prefix = ''): Array<[string, string]> {
  return Object.entries(o).flatMap(([k, v]) =>
    typeof v === 'string'
      ? [[prefix + k, v] as [string, string]]
      : flatten(v, `${prefix}${k}.`)
  );
}

describe.each([
  ['en', en, /quiz/i],
  ['de', de, /quiz/i],
  ['es', es, /cuestionario/i],
  ['fr', fr, /quiz/i],
])('plcDashboard copy (%s)', (_l, locale, word) => {
  it('says assessment, not quiz, outside the Quiz widget references', () => {
    const offenders = flatten(
      (locale as unknown as { plcDashboard: Tree }).plcDashboard
    )
      .filter(
        ([k, v]) => !k.startsWith('home.quickCreate.quiz.') && word.test(v)
      )
      .filter(([k]) => !WIDGET_KEYS.has(k))
      .map(([k]) => k);
    expect(offenders).toEqual([]);
  });
});
