import { describe, it, expect, vi } from 'vitest';
import type { QuizQuestion, QuizResponse } from '@/types';

vi.mock('@/hooks/useQuizSession', () => ({
  gradeAnswer: (
    question: { correctAnswer: string; type: string; points?: number },
    answer: string
  ) => {
    const norm = (s: string) => s.trim().toLowerCase();
    const isCorrect = norm(question.correctAnswer) === norm(answer);
    const max = question.points ?? 1;
    return {
      isCorrect,
      pointsEarned: isCorrect ? max : 0,
      pointsMax: max,
      state: 'scored',
    };
  },
}));
vi.mock('@/config/scoreboard', () => ({
  SCOREBOARD_COLORS: ['bg-blue-500'],
}));

import { buildQuizClassroomGradeEntries } from '@/utils/classroomGradePush';

describe('buildQuizClassroomGradeEntries — duplicate question id, differing points', () => {
  it('does not inflate the pushed grade when a duplicate question id carries a different points value', () => {
    const questions: QuizQuestion[] = [
      {
        id: 'q0',
        type: 'MC',
        text: 'Q0',
        correctAnswer: 'a',
        incorrectAnswers: ['b', 'c', 'd'],
        timeLimit: 30,
        points: 1,
      },
      {
        id: 'q0',
        type: 'MC',
        text: 'Q0',
        correctAnswer: 'a',
        incorrectAnswers: ['b', 'c', 'd'],
        timeLimit: 30,
        points: 4,
      },
      {
        id: 'q1',
        type: 'MC',
        text: 'Q1',
        correctAnswer: 'a',
        incorrectAnswers: ['b', 'c', 'd'],
        timeLimit: 30,
        points: 1,
      },
    ] as unknown as QuizQuestion[];

    const response = {
      studentUid: 'u1',
      status: 'completed',
      answers: [
        { questionId: 'q0', answer: 'a', answeredAt: 1 },
        { questionId: 'q1', answer: 'wrong', answeredAt: 2 },
      ],
    } as unknown as QuizResponse;

    const maxPoints = 2;

    const grades = buildQuizClassroomGradeEntries(
      [response],
      questions,
      maxPoints
    );

    expect(grades).toEqual([{ pseudonymUid: 'u1', pointsEarned: 1 }]);
  });
});
