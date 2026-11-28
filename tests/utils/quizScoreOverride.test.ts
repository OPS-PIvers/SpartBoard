import { describe, it, expect } from 'vitest';
import type { QuizQuestion, QuizResponse } from '@/types';
import { getResponseScore } from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import { computeStudentDrilldown } from '@/utils/quizStudentDrilldown';
import { scoringGradeFor } from '@/utils/mediaGrading';
import { makeQuizGradeFn } from '@/utils/quizDriveService';

const mc = (id: string): QuizQuestion => ({
  id,
  type: 'MC',
  text: id,
  correctAnswer: 'A',
  incorrectAnswers: ['B'],
  timeLimit: 0,
  points: 2,
});

const questions = [mc('q1'), mc('q2')];

const response = (grading?: QuizResponse['grading']): QuizResponse =>
  ({
    studentUid: 's1',
    status: 'completed',
    submittedAt: 1,
    answers: [
      { questionId: 'q1', answer: 'A', answeredAt: 1 },
      { questionId: 'q2', answer: 'B', answeredAt: 2 },
    ],
    ...(grading ? { grading } : {}),
  }) as unknown as QuizResponse;

const override = {
  pointsAwarded: 1,
  override: true as const,
  gradedBy: 't',
  gradedAt: 1,
};

describe('score override reaches every client total (D6, D17)', () => {
  it('Results, exports and the drill-down use the override', () => {
    expect(getResponseScore(response(), questions)).toBe(50);
    const r = response({ q2: override });
    expect(getResponseScore(r, questions)).toBe(75);
    expect(makeQuizGradeFn()(questions[1], 'B', r).pointsEarned).toBe(1);
    const line = computeStudentDrilldown(questions, r).lines[1];
    expect(line).toMatchObject({
      pointsEarned: 1,
      autoPointsEarned: 0,
      mark: 'partial',
    });
  });

  it('ignores a stored grade without the marker on an auto-scored question', () => {
    const plain = { pointsAwarded: 2, gradedBy: 't', gradedAt: 1 };
    expect(scoringGradeFor({ q2: plain }, questions[1])).toBeUndefined();
    expect(getResponseScore(response({ q2: plain }), questions)).toBe(50);
  });
});
