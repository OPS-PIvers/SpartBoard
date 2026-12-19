import { describe, expect, it } from 'vitest';
import type { QuizData, QuizQuestion } from '@/types';
import { parseCsvRecords } from './csv';
import {
  buildQuizExportCsv,
  buildQuizExportHtml,
  quizExportItems,
  quizExportQuestion,
} from './quizExport';

const NO_FILES = { images: {}, pages: {} };

const q = (over: Partial<QuizQuestion>): QuizQuestion => ({
  id: 'q',
  timeLimit: 0,
  text: 'Question',
  type: 'MC',
  correctAnswer: '',
  incorrectAnswers: [],
  ...over,
});

const quiz: QuizData = {
  id: 'quiz-1',
  title: 'Cells',
  createdAt: 0,
  updatedAt: 0,
  stimuli: [
    {
      id: 'passage',
      type: 'text',
      url: '',
      label: 'Passage',
      tabLabel: 'Cell parts',
      text: 'The nucleus holds DNA.',
    },
  ],
  sections: [{ id: 's1', title: 'Part 1', directions: 'Read first.' }],
  bankSlots: [
    {
      id: 'slot',
      bankId: 'b',
      bankTitle: 'Organelles',
      mode: 'random',
      count: 3,
    },
  ],
  order: [
    { kind: 'section', id: 's1' },
    { kind: 'question', id: 'mc' },
    { kind: 'question', id: 'fib' },
    { kind: 'slot', id: 'slot' },
    { kind: 'question', id: 'fr' },
  ],
  questions: [
    q({
      id: 'mc',
      text: 'What holds DNA?',
      correctAnswer: 'Nucleus',
      incorrectAnswers: ['Ribosome', 'Membrane', 'Vacuole'],
      explanation: 'The passage says so.',
      stimulusIds: ['passage'],
    }),
    q({
      id: 'fib',
      type: 'FIB',
      text: 'The ____ makes energy.',
      correctAnswer: 'mitochondria',
      alternateAnswers: ['mitochondrion'],
      stimulusIds: ['passage'],
    }),
    q({ id: 'fr', type: 'free-response', text: 'Explain osmosis.' }),
  ],
};

describe('quizExportQuestion', () => {
  it('letters multiple choice without always putting the answer first', () => {
    const out = quizExportQuestion(quiz.questions[0], 1);
    expect(out.choices).toHaveLength(4);
    const letter = 'ABCD'[out.choices.indexOf('Nucleus')];
    expect(out.answer).toBe(`${letter}. Nucleus`);
  });

  it('pairs matching terms with lettered matches', () => {
    const out = quizExportQuestion(
      q({
        type: 'Matching',
        correctAnswer: 'Cell:Unit of life|Atom:Smallest unit',
      }),
      2
    );
    expect(out.terms).toEqual(['Cell', 'Atom']);
    const a = 'AB'[out.choices.indexOf('Unit of life')];
    expect(out.answer).toContain(`1. Cell = ${a}. Unit of life`);
  });

  it('lists accepted fill in the blank answers', () => {
    expect(quizExportQuestion(quiz.questions[1], 2).answer).toBe(
      'mitochondria or mitochondrion'
    );
  });
});

describe('quizExportItems', () => {
  it('keeps editor order with sections and bank draws', () => {
    const kinds = quizExportItems(quiz).map((i) =>
      i.kind === 'question' ? i.question.id : i.kind
    );
    expect(kinds).toEqual(['section', 'mc', 'fib', 'bank', 'fr']);
  });
});

describe('buildQuizExportHtml', () => {
  it('prints a shared passage once and the key only when asked', () => {
    const withKey = buildQuizExportHtml(quiz, NO_FILES, { answerKey: true });
    expect(withKey.match(/The nucleus holds DNA\./g)).toHaveLength(1);
    expect(withKey).toContain('Use Resource A.');
    expect(withKey).toContain('Answer key');
    expect(withKey).toContain('The passage says so.');
    const without = buildQuizExportHtml(quiz, NO_FILES, { answerKey: false });
    expect(without).not.toContain('Answer key');
    expect(without).not.toContain('The passage says so.');
  });
});

describe('buildQuizExportCsv', () => {
  it('writes one row per question plus bank and resource rows', () => {
    const rows = parseCsvRecords(buildQuizExportCsv(quiz, { answerKey: true }));
    expect(rows[0]).toEqual([
      'Number',
      'Section',
      'Type',
      'Question',
      'Choices',
      'Correct answer',
      'Explanation',
      'Points',
      'Stimulus',
    ]);
    expect(rows[1][0]).toBe('1');
    expect(rows[1][1]).toBe('Part 1');
    expect(rows[1][8]).toBe('Use Resource A.');
    expect(rows[3][2]).toBe('Free response');
    expect(rows.at(-1)?.[0]).toBe('Resource A');
    expect(rows.at(-1)?.[3]).toBe('Cell parts: The nucleus holds DNA.');
  });

  it('leaves the answer columns out without the key', () => {
    const [headers] = parseCsvRecords(
      buildQuizExportCsv(quiz, { answerKey: false })
    );
    expect(headers).not.toContain('Correct answer');
    expect(headers).not.toContain('Explanation');
  });
});
