import { describe, it, expect, vi } from 'vitest';
import type { QuizData, QuizResponse } from '@/types';

vi.mock('firebase/firestore', () => ({
  deleteField: () => '__delete__',
}));

import {
  buildResponseGradingContext,
  gradeResponseForPublish,
} from '@/hooks/quizAssignments/publishGrading';

const q = (id: string, answer: string) => ({
  id,
  timeLimit: 0,
  text: id,
  type: 'MC' as const,
  correctAnswer: answer,
  incorrectAnswers: ['x', 'y'],
});
const quiz = {
  id: 'quiz',
  title: 'Q',
  questions: [q('q0', 'a'), q('q1', 'b'), q('q2', 'c')],
  createdAt: 0,
  updatedAt: 0,
} as unknown as QuizData;

const data = {
  studentUid: 's1',
  status: 'completed',
  completedAttempts: 1,
  answers: [
    { questionId: 'q0', answer: 'a', answeredAt: 1 },
    { questionId: 'q1', answer: 'b', answeredAt: 2 },
    { questionId: 'q2', answer: 'c', answeredAt: 3 },
  ],
} as unknown as QuizResponse;

const sections = [
  { id: 's1', title: 'Pick one', chooseCount: 1, questionIds: ['q1', 'q2'] },
];

describe('per-question points on publish', () => {
  it('writes no points unless the assignment opted in', () => {
    const ctx = buildResponseGradingContext(quiz, undefined);
    const graded = gradeResponseForPublish(data, ctx, 'k');
    expect(graded.answers[0]).not.toHaveProperty('earnedPoints');
    expect(graded.answers[0].isCorrect).toBe(true);
  });

  it('writes points only on counted questions', () => {
    const ctx = {
      ...buildResponseGradingContext(quiz, { answerPoints: true }),
      sections,
    };
    const byId = new Map(
      gradeResponseForPublish(data, ctx, 'k').answers.map((a) => [
        a.questionId,
        a,
      ])
    );
    expect(byId.get('q0')).toMatchObject({
      earnedPoints: 1,
      possiblePoints: 1,
    });
    expect(byId.get('q1')).toMatchObject({ earnedPoints: 1 });
    expect(byId.get('q2')).not.toHaveProperty('earnedPoints');
  });
});
