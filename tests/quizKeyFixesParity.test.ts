import { describe, expect, it } from 'vitest';
import type { QuizData, QuizQuestion } from '@/types';
import {
  ANSWER_KEY_FIELDS,
  applyCurrentAnswerKeys,
} from '@/utils/quizAssignBankDraw';
import type { BankContent } from '@/utils/questionBanks';
import {
  ANSWER_KEY_FIELDS as SERVER_KEY_FIELDS,
  withCurrentKeys,
} from '@/functions/src/quizKeyFixes';

const q = (id: string, over: Partial<QuizQuestion> = {}): QuizQuestion => ({
  id,
  type: 'MC',
  text: `Text ${id}`,
  timeLimit: 0,
  correctAnswer: 'a',
  incorrectAnswers: ['b', 'c'],
  ...over,
});

const PAIRS: [string, Partial<QuizQuestion>, Partial<QuizQuestion>][] = [
  ['same', {}, {}],
  ['swapped', {}, { correctAnswer: 'B ', incorrectAnswers: ['a', 'c'] }],
  ['new choice', {}, { incorrectAnswers: ['b', 'd'] }],
  ['new text', {}, { text: 'Other', correctAnswer: 'b' }],
  ['points', { points: 2 }, { points: 5 }],
  ['points removed', { points: 2 }, {}],
  ['type', {}, { type: 'MA' }],
  [
    'choose all',
    { type: 'MA', correctAnswer: 'a|b', incorrectAnswers: ['c'] },
    { type: 'MA', correctAnswer: 'a', incorrectAnswers: ['b', 'c'] },
  ],
  [
    'ordering',
    { type: 'Ordering', correctAnswer: 'a|b|c', orderingCredit: 'position' },
    { type: 'Ordering', correctAnswer: 'c|b|a' },
  ],
  [
    'matching',
    { type: 'Matching', correctAnswer: 'x:1|y:2' },
    { type: 'Matching', correctAnswer: 'x:2|y:1' },
  ],
  [
    'matching distractor',
    { type: 'Matching', correctAnswer: 'x:1', matchingDistractors: ['2'] },
    { type: 'Matching', correctAnswer: 'x:2', matchingDistractors: ['3'] },
  ],
  [
    'categorize',
    { type: 'Categorize', correctAnswer: 'a:1|b:2', categories: ['1', '2'] },
    { type: 'Categorize', correctAnswer: 'a:2|b:1', categories: ['1', '2'] },
  ],
  [
    'blank',
    { type: 'FIB', correctAnswer: 'x', alternateAnswers: ['y'] },
    { type: 'FIB', correctAnswer: 'z', allowPartialCredit: true },
  ],
  [
    'blank count',
    { type: 'FIB', correctAnswer: 'x' },
    { type: 'FIB', correctAnswer: 'x\u001Fy' },
  ],
  [
    'many blanks',
    {
      type: 'FIB',
      correctAnswer: 'x\u001Fy',
      blankAlternates: [{ answers: ['1'] }, { answers: [] }],
    },
    {
      type: 'FIB',
      correctAnswer: 'x\u001Fz',
      blankAlternates: [{ answers: ['1', '2'] }, { answers: ['3'] }],
    },
  ],
  [
    'written',
    { type: 'free-response', correctAnswer: '', points: 3 },
    { type: 'free-response', correctAnswer: 'k', points: 4 },
  ],
];

const frozen: QuizData = {
  id: 'f',
  title: 'F',
  createdAt: 0,
  updatedAt: 0,
  questions: [...PAIRS.map(([id, was]) => q(id, was)), q('gone')],
};
const current = PAIRS.map(([id, , now], i) =>
  q(id, {
    dok: ((i % 3) + 1) as QuizQuestion['dok'],
    targets: [{ id: `t${i % 2}`, label: 'T' }] as QuizQuestion['targets'],
    ...now,
  })
);
const slot = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  bankId: 'b1',
  bankTitle: 'B',
  mode: 'random' as const,
  count: 1,
  ...over,
});
const bank = {
  id: 'b1',
  title: 'B',
  questions: current,
  targets: [{ id: 'all', label: 'All' }],
} as BankContent;

describe('answer key fixes on the server', () => {
  it('copy the same fields as the app', () => {
    expect(SERVER_KEY_FIELDS).toEqual(ANSWER_KEY_FIELDS);
  });

  const cases: [string, Partial<QuizData>][] = [
    ['quiz questions', { questions: current }],
    ['a whole bank', { bankSlots: [slot()] }],
    [
      'a filtered bank',
      { bankSlots: [slot({ targetFilter: ['t1'], dokFilter: [1, 2] })] },
    ],
    [
      'a bank with its own target',
      { bankSlots: [slot({ targetFilter: ['all'] })] },
    ],
    [
      'picked questions of a shared bank',
      { bankSlots: [slot({ syncGroupId: 'g1', questionIds: ['swapped'] })] },
    ],
    [
      'a slot copied into the quiz',
      { bankSlots: [slot({ mode: 'selected' })] },
    ],
    [
      'a bank listed before the same question',
      {
        questions: [q('points', { points: 9, correctAnswer: 'c' })],
        bankSlots: [slot()],
        order: [
          { kind: 'slot', id: 's1' },
          { kind: 'question', id: 'points' },
        ],
      },
    ],
  ];

  for (const [name, over] of cases)
    for (const sameTextOnly of [true, false])
      it(`match the app for ${name}, same text only: ${sameTextOnly}`, () => {
        const library = { ...frozen, questions: [], ...over };
        const banks = new Map([
          ['b1', bank],
          ['g1', bank],
        ]);
        expect(
          withCurrentKeys(
            frozen.questions,
            library,
            banks as unknown as Parameters<typeof withCurrentKeys>[2],
            sameTextOnly
          )
        ).toEqual(
          applyCurrentAnswerKeys(frozen, library, banks, { sameTextOnly })
            .questions
        );
      });
});
