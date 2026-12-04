import { describe, expect, it } from 'vitest';
import type { QuizQuestion, QuizStimulus } from '@/types';
import {
  isPaperBlankStimulus,
  paperBlankBanks,
  paperBlankTestStimuli,
  publicPaperBlankBanks,
  withPaperBlankStimuli,
} from './paperBlankChoices';
import { paperPrintWords } from './paperPrintWords';
import { attachPaperTestStimuli } from './paperTestStimuli';
import { buildPaperTestHtml } from './paperTestPrint';

const EN = paperPrintWords();

const fib = (extra: Partial<QuizQuestion>): QuizQuestion => ({
  id: 'q1',
  timeLimit: 0,
  text: 'The ____ controls the cell.',
  type: 'FIB',
  correctAnswer: 'nucleus',
  incorrectAnswers: [],
  ...extra,
});

describe('paperBlankBanks', () => {
  it('prints a single drop-down blank as one list of choices', () => {
    const q = fib({
      blankType: 'dropdown',
      blankChoices: [{ choices: ['vacuole', 'nucleus', ' ', 'Nucleus'] }],
    });
    expect(paperBlankBanks(q, EN)).toEqual([
      { title: 'Choices', words: ['vacuole', 'nucleus'] },
    ]);
  });

  it('names each blank of a multi-blank drop-down by its write-in letter', () => {
    const q = fib({
      text: 'Food in the ____, water in the ____.',
      correctAnswer: 'chloroplast\u001Fvacuole',
      blankType: 'dropdown',
      blankChoices: [
        { choices: ['chloroplast', 'ribosome'] },
        { choices: ['vacuole', 'nucleus'] },
      ],
    });
    expect(paperBlankBanks(q, EN).map((b) => b.title)).toEqual([
      'Choices for blank a',
      'Choices for blank b',
    ]);
    expect(paperBlankBanks(q, paperPrintWords('es'))[1].title).toBe(
      'Opciones para el espacio b'
    );
  });

  it('prints the drag word bank in the same mixed order on every print', () => {
    const q = fib({
      text: '____ then ____ then ____',
      correctAnswer: 'one\u001Ftwo\u001Fthree',
      blankType: 'drag',
      wordBank: ['one', 'two', 'three', 'four', 'five'],
    });
    const [bank] = paperBlankBanks(q, EN);
    expect(bank.title).toBe('Word bank');
    expect([...bank.words].sort()).toEqual([
      'five',
      'four',
      'one',
      'three',
      'two',
    ]);
    expect(paperBlankBanks(q, EN)[0].words).toEqual(bank.words);
    // Shuffled the same whatever order the teacher typed the words in.
    const reordered = fib({
      ...q,
      wordBank: [...(q.wordBank ?? [])].reverse(),
    });
    expect(paperBlankBanks(reordered, EN)[0].words).toEqual(bank.words);
  });

  it('prints nothing for a typed blank or a drop-down with an empty list', () => {
    expect(paperBlankBanks(fib({}), EN)).toEqual([]);
    expect(
      paperBlankBanks(
        fib({ blankType: 'dropdown', blankChoices: [{ choices: [] }] }),
        EN
      )
    ).toEqual([]);
  });

  it('reads a student copy of the question, which has no answer key', () => {
    expect(
      publicPaperBlankBanks(
        {
          type: 'FIB',
          blankType: 'drag',
          wordBank: ['b', 'a'],
        },
        EN
      )
    ).toEqual([{ title: 'Word bank', words: ['b', 'a'] }]);
  });
});

describe('withPaperBlankStimuli', () => {
  it('leaves a quiz with no drop-down or drag blanks untouched', () => {
    const quiz = { questions: [fib({})] };
    expect(withPaperBlankStimuli(quiz, EN)).toBe(quiz);
  });

  it('adds each bank as a word bank printed inside its question', () => {
    const quiz = withPaperBlankStimuli(
      {
        questions: [
          fib({
            stimulusIds: ['passage'],
            blankType: 'dropdown',
            blankChoices: [{ choices: ['wall', 'nucleus'] }],
          }),
        ],
        stimuli: [
          { id: 'passage', type: 'text', url: '', label: 'P', text: 'Read.' },
        ],
      },
      EN
    );
    const bank = quiz.stimuli?.find(isPaperBlankStimulus);
    expect(bank).toMatchObject({
      type: 'word-bank',
      tabLabel: 'Choices',
      text: 'wall\nnucleus',
      paperPlacement: 'question',
    });
    expect(quiz.questions[0].stimulusIds).toEqual(['passage', bank?.id]);

    const placed = attachPaperTestStimuli(
      [{ questionId: 'q1', row: 1 }],
      new Map(quiz.questions.map((q) => [q.id, q])),
      quiz.stimuli ?? [],
      { images: {}, pages: {} }
    );
    const html = buildPaperTestHtml({
      quizTitle: 'T',
      questions: [
        {
          row: 1,
          text: quiz.questions[0].text,
          choices: [],
          written: true,
          ...placed.questions.get('q1'),
        },
      ],
      ...(placed.resources.length ? { resources: placed.resources } : {}),
    });
    expect(html).toContain('<h3>Choices</h3>');
    expect(html).toContain('<span>nucleus</span>');
  });

  it('rebuilds banks on a quiz that already has them instead of doubling them', () => {
    const quiz: { questions: QuizQuestion[]; stimuli?: QuizStimulus[] } = {
      questions: [
        fib({
          blankType: 'dropdown',
          blankChoices: [{ choices: ['wall', 'nucleus'] }],
        }),
      ],
    };
    const once = withPaperBlankStimuli(quiz, EN);
    const twice = withPaperBlankStimuli(once, EN);
    expect(twice.questions[0].stimulusIds).toEqual(
      once.questions[0].stimulusIds
    );
    expect(twice.stimuli).toEqual(once.stimuli);
  });

  it('turns banks into test paper word banks', () => {
    expect(
      paperBlankTestStimuli([{ title: 'Word bank', words: ['a', 'b'] }])
    ).toEqual([
      {
        kind: 'word-bank',
        title: 'Word bank',
        groups: [['a', 'b']],
        columns: 2,
      },
    ]);
  });
});
