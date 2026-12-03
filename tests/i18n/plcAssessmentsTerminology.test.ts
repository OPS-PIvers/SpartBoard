import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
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
  'assessmentsTypes.quizzes',
  'trash.type.quiz',
  'resources.kindBadge.quiz',
  'resources.kind.quiz',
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
      .filter(([, v]) => word.test(v))
      .filter(([k]) => !WIDGET_KEYS.has(k))
      .map(([k]) => k);
    expect(offenders).toEqual([]);
  });
});

const ROOT = join(__dirname, '..', '..');
const SOURCES = ['components/plc', 'hooks'];
// Item-type labels stay Quiz(zes); strings that still name the Quiz widget, its library or editor, or the Gradebook modal.
const ALLOWED =
  /^'Quiz(zes)?'\s*$|^'Quiz · |Quiz widget|Quiz library|quiz library|quiz editor|Make one in the Quiz|from Google Drive/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    const inScope = /\.(ts|tsx)$/.test(n) && !/\.test\./.test(n);
    const plcHook = !p.includes(`${join(ROOT, 'hooks')}/`) || /usePlc/.test(n);
    return inScope && plcHook ? [p] : [];
  });
}

describe('plcDashboard inline fallbacks', () => {
  it('say assessment, not quiz', () => {
    const re =
      /(?:defaultValue(?:_other)?|Default|labelDefault):\s*((?:'(?:[^'\\]|\\.)*'\s*)+)/g;
    const offenders: string[] = [];
    for (const dir of SOURCES) {
      for (const f of sourceFiles(join(ROOT, dir))) {
        for (const m of readFileSync(f, 'utf8').matchAll(re)) {
          if (/\bquiz(zes)?\b/i.test(m[1]) && !ALLOWED.test(m[1].trim())) {
            offenders.push(`${f.replace(ROOT, '')}: ${m[1].trim()}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
