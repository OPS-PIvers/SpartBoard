import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { QuizQuestion } from '@/types';
import { gradeAnswer } from '@/hooks/quizSession/grading';
import { toPublicQuestion } from '@/hooks/quizSession/publicQuestion';
import {
  toCanonicalAnswer,
  toDisplayAnswer,
} from '@/utils/quizLocalizedAnswer';
import { shuffleQuestionForStudent } from '@/utils/quizShuffle';
import {
  categoriesOf,
  scoreCategorize,
} from '@/functions/src/shared/quizCategorize';

const question: QuizQuestion = {
  id: 'c',
  type: 'Categorize',
  text: 'Sort the phrases.',
  timeLimit: 0,
  correctAnswer:
    'hot sun:Literal|cold ice:Literal|heart of gold:Figurative|busy bee:Figurative|odd one:',
  categories: ['Literal', 'Figurative'],
  incorrectAnswers: [],
  points: 4,
};

const grade = (answer: string, extra: Partial<QuizQuestion> = {}) =>
  gradeAnswer({ ...question, ...extra }, answer).pointsEarned;

describe('categorize scoring', () => {
  const right =
    'hot sun:Literal|cold ice:Literal|heart of gold:Figurative|busy bee:Figurative';

  it('matches the shared server cases', () => {
    const cases = JSON.parse(
      readFileSync(
        join(process.cwd(), 'functions/src/quizResponseTotal.cases.json'),
        'utf8'
      )
    ) as {
      name: string;
      questions: QuizQuestion[];
      answers: { answer: string }[];
      expect: { earned: number };
    }[];
    const own = cases.filter((c) => c.name.startsWith('categorize'));
    expect(own.length).toBeGreaterThan(4);
    for (const c of own)
      expect(
        gradeAnswer(c.questions[0], c.answers[0].answer).pointsEarned,
        c.name
      ).toBe(c.expect.earned);
  });

  it('counts a repeated card once', () => {
    expect(
      grade('hot sun:Literal|hot sun:Figurative', { allowPartialCredit: true })
    ).toBe(1);
  });

  it('never drops below zero', () => {
    expect(grade('odd one:Literal', { allowPartialCredit: true })).toBe(0);
  });

  it('gives nothing when the key has no cards', () => {
    expect(scoreCategorize('', right, (s) => s).exact).toBe(false);
  });

  it('reports a blank answer as not attempted', () => {
    expect(gradeAnswer(question, '').state).toBe('not-attempted');
  });
});

describe('categorize for students', () => {
  const tr = {
    es: {
      text: 'Ordena',
      categories: ['Literal ES', 'Figurado'],
      categoryCards: ['sol', 'hielo', 'oro', 'abeja', 'raro'],
    },
  };
  const pub = toPublicQuestion(question, tr);

  it('publishes cards and categories without the key', () => {
    expect(pub.categories).toEqual(['Literal', 'Figurative']);
    expect([...(pub.categoryCards ?? [])].sort()).toEqual(
      ['busy bee', 'cold ice', 'heart of gold', 'hot sun', 'odd one'].sort()
    );
    expect(JSON.stringify(pub)).not.toContain('hot sun:');
    expect(pub).not.toHaveProperty('correctAnswer');
  });

  it('round-trips a translated answer after a shuffle', () => {
    const shuffled = shuffleQuestionForStudent(pub, 'student-1');
    const shown = toDisplayAnswer(shuffled, 'es', 'hot sun:Literal');
    expect(shown).toBe('sol:Literal ES');
    expect(toCanonicalAnswer(shuffled, 'es', shown)).toBe('hot sun:Literal');
  });

  it('falls back to the key for the category order', () => {
    expect(categoriesOf({ correctAnswer: question.correctAnswer })).toEqual([
      'Literal',
      'Figurative',
    ]);
  });
});
