import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  QuizData,
  QuizQuestion,
  QuizResponse,
  QuizSessionSection,
} from '@/types';
import { getEarnedPoints } from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import {
  buildResponseGradingContext,
  gradeResponseForPublish,
} from '@/hooks/quizAssignments/publishGrading';
import {
  computeQuestionStats,
  makeQuestionGradeFn,
} from '@/utils/quizQuestionStats';
import { shufflePublicQuestions } from '@/utils/quizShuffle';
import { withNotChosen } from '@/utils/quizSections';
import { partLetters } from '@/utils/quizPartGroups';

interface GateCase {
  name: string;
  questions: QuizQuestion[];
  answers: QuizResponse['answers'];
  sections?: QuizSessionSection[];
  servedQuestionIds?: string[];
  manualGrades?: Record<string, { pointsAwarded: number; override?: true }>;
  expect: { earned: number; max: number };
}

const cases = (
  JSON.parse(
    readFileSync(
      resolve(__dirname, '../../functions/src/quizResponseTotal.cases.json'),
      'utf8'
    )
  ) as GateCase[]
).filter((c) => c.questions.some((q) => q.partGroup ?? q.type === 'Ordering'));

const responseOf = (c: GateCase): QuizResponse =>
  withNotChosen(
    [
      {
        studentUid: 's1',
        status: 'completed',
        completedAttempts: 0,
        answers: c.answers,
        ...(c.servedQuestionIds
          ? { servedQuestionIds: c.servedQuestionIds }
          : {}),
        grading: c.manualGrades ?? {},
      } as unknown as QuizResponse,
    ],
    c.sections
  )[0];

describe('client scoring agrees with the shared part cases', () => {
  it('covers the part cases', () => {
    expect(cases.length).toBeGreaterThanOrEqual(10);
  });

  it.each(cases)('scoreboard: $name', (c) => {
    expect(getEarnedPoints(responseOf(c), c.questions)).toBe(c.expect.earned);
  });

  it.each(cases)('published: $name', (c) => {
    const quiz = {
      id: 'q',
      title: 'Q',
      questions: c.questions,
    } as unknown as QuizData;
    const graded = gradeResponseForPublish(
      responseOf(c),
      {
        ...buildResponseGradingContext(quiz, { answerPoints: true }),
        sections: c.sections,
      },
      's1'
    );
    const earned = graded.answers.reduce(
      (sum, a) => sum + (a.earnedPoints ?? 0),
      0
    );
    expect(earned).toBe(c.expect.earned);
  });

  it.each(cases)('question results: $name', (c) => {
    const stats = computeQuestionStats(
      c.questions,
      [responseOf(c)],
      makeQuestionGradeFn({ questions: c.questions })
    );
    const earned = c.questions.reduce(
      (sum, q) => sum + (stats.get(q.id)?.ratioSum ?? 0) * (q.points ?? 1),
      0
    );
    expect(earned).toBe(c.expect.earned);
  });
});

describe('parts stay together', () => {
  const plain = (id: string, partGroup?: string) => ({ id, partGroup });
  const list = [
    plain('q1'),
    plain('a', 'g'),
    plain('b', 'g'),
    plain('q2'),
    plain('q3'),
    plain('q4'),
  ];

  it('keeps part order and adjacency through a shuffle', () => {
    for (let seed = 0; seed < 50; seed++) {
      const ids = shufflePublicQuestions(list, `s${seed}`).map((q) => q.id);
      expect(ids.indexOf('b')).toBe(ids.indexOf('a') + 1);
      expect([...ids].sort()).toEqual(list.map((q) => q.id).sort());
    }
  });

  it('letters linked questions only', () => {
    expect([...partLetters([...list, plain('lone', 'z')])]).toEqual([
      ['a', 'A'],
      ['b', 'B'],
    ]);
  });
});
