import { describe, expect, it } from 'vitest';
import type { QuizData, QuizQuestion } from '@/types';
import {
  analyzePaperQuiz,
  paperBlankLetters,
  paperGroupOrder,
  paperGroupRowOptions,
  paperGroupShape,
  printsBlankBubbles,
} from './paperSheetPlan';
import { groupAnswerText, groupRowBubbles } from './paperImportPlan';
import { FIB_BLANK_SEP } from './quizFibBlanks';
import {
  isPaperBlankStimulus,
  withPaperBlankStimuli,
} from './paperBlankChoices';
import { paperPrintWords } from './paperPrintWords';
import { buildPaperTestHtml } from './paperTestPrint';

const EN = paperPrintWords();

const fib = (extra: Partial<QuizQuestion>): QuizQuestion => ({
  id: 'q1',
  timeLimit: 0,
  text: 'Ice ____ when it is ____.',
  type: 'FIB',
  correctAnswer: `melts${FIB_BLANK_SEP}heated`,
  incorrectAnswers: [],
  ...extra,
});

const dropdown = fib({
  blankType: 'dropdown',
  blankChoices: [
    { choices: ['melts', 'freezes'] },
    { choices: ['heated', 'cooled', 'Melts'] },
  ],
});

const drag = fib({
  blankType: 'drag',
  wordBank: ['melts', 'heated', 'cooled', 'boils'],
});

const quizOf = (questions: QuizQuestion[]): QuizData =>
  ({ id: 'z', title: 'Z', questions }) as unknown as QuizData;

describe('choice blanks as bubble rows', () => {
  it('prints one row per blank, each with its own drop-down choices', () => {
    expect(paperGroupShape(dropdown)).toEqual({
      group: 'blank',
      parts: 2,
      choices: 3,
      partChoices: [2, 3],
    });
    const order = paperGroupOrder(dropdown);
    expect(order).toEqual(['melts', 'freezes', 'heated', 'cooled', 'Melts']);
    expect(paperGroupRowOptions(order, 1, [2, 3])).toEqual([
      'heated',
      'cooled',
      'Melts',
    ]);
    expect(paperBlankLetters(dropdown)).toEqual(['a', 'b']);
    expect(paperBlankLetters(fib({ correctAnswer: 'x' }))).toEqual(['']);
  });

  it('mixes a word bank in the same order on every print', () => {
    const order = paperGroupOrder(drag);
    expect([...order].sort()).toEqual(['boils', 'cooled', 'heated', 'melts']);
    expect(
      paperGroupOrder({
        ...drag,
        wordBank: ['boils', 'cooled', 'heated', 'melts'],
      })
    ).toEqual(order);
  });

  it('bubbles only when asked, and leaves typed blanks as lines', () => {
    const quiz = quizOf([dropdown, fib({ id: 'q2' })]);
    const on = analyzePaperQuiz(quiz, {
      written: true,
      fib: true,
      groups: true,
      blanks: true,
    });
    expect(on.groups.map((g) => [g.questionId, g.group])).toEqual([
      ['q1', 'blank'],
    ]);
    expect(on.written.map((w) => w.questionId)).toEqual(['q2']);
    const off = analyzePaperQuiz(quiz, {
      written: true,
      fib: true,
      groups: true,
    });
    expect(off.groups).toEqual([]);
    expect(off.written.map((w) => w.questionId)).toEqual(['q1', 'q2']);
  });

  it('falls back to lines when the list is too long for a row', () => {
    const long = fib({
      correctAnswer: 'w0',
      blankType: 'drag',
      wordBank: Array.from({ length: 24 }, (_, i) => `w${i + 1}`),
    });
    expect(printsBlankBubbles(long)).toBe(false);
    const quiz = withPaperBlankStimuli(quizOf([long, dropdown]), EN, {
      bubbles: true,
    });
    expect(quiz.questions.map((q) => (q.stimulusIds ?? []).length > 0)).toEqual(
      [true, false]
    );
    expect(quiz.stimuli?.filter(isPaperBlankStimulus)).toHaveLength(1);
  });

  it('reads the bubbles back as the typed answer, blank by blank', () => {
    const options = paperGroupOrder(dropdown);
    const answer = groupAnswerText(
      dropdown,
      options,
      'blank',
      [
        { part: 1, choice: 0 },
        { part: 0, choice: 0 },
      ],
      true,
      [2, 3]
    );
    expect(answer).toBe(`melts${FIB_BLANK_SEP}heated`);
    expect(
      groupAnswerText(
        dropdown,
        options,
        'blank',
        [
          { part: 0, choice: null },
          { part: 1, choice: 1 },
        ],
        true,
        [2, 3]
      )
    ).toBe(`${FIB_BLANK_SEP}cooled`);
    expect(
      groupAnswerText(
        dropdown,
        options,
        'blank',
        [{ part: 0, choice: null }],
        true
      )
    ).toBe('');
    expect(
      groupRowBubbles(dropdown, options, 'blank', 0, true, answer, [2, 3])
    ).toBe(0);
    expect(
      groupRowBubbles(dropdown, options, 'blank', 1, true, answer, [2, 3])
    ).toBe(0);
    expect(
      groupRowBubbles(dropdown, options, 'blank', 0, true, `${FIB_BLANK_SEP}x`)
    ).toBeNull();
  });

  it('names each blank on the test paper', () => {
    const html = buildPaperTestHtml({
      quizTitle: 'Z',
      questions: [
        {
          row: 3,
          text: 'Ice ____ (a) when it is ____ (b).',
          choices: paperGroupOrder(dropdown),
          group: 'blank',
          terms: ['a', 'b'],
          partChoices: [2, 3],
        },
      ],
    });
    expect(html).toContain('Bubble one letter for each blank.');
    expect(html).not.toContain('Some letters are not used.');
    const blankB = html.slice(html.indexOf('Blank b'));
    expect(blankB).toContain('heated');
    expect(blankB).not.toContain('freezes');
    expect(html).toContain('3.2');
  });

  it('words a single blank in every language', () => {
    expect(
      EN.groupInstruction('blank', {
        across: true,
        unusedLetters: true,
        parts: 1,
      })
    ).toBe('Bubble one letter for the blank.');
    expect(EN.blankTerm()).toBe('Blank');
    for (const lang of ['es', 'so', 'hmn', 'ru']) {
      const w = paperPrintWords(lang);
      expect(w.groupTitle('blank')).not.toBe(EN.groupTitle('blank'));
      expect(w.blankTerm('a')).toMatch(/ a$/);
    }
  });
});
