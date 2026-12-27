import { describe, expect, it } from 'vitest';
import { quizItemRows } from '@/hooks/gradebook/useItemAnalysis';
import type { QuizQuestion, QuizResponse } from '@/types';

const mc: QuizQuestion = {
  id: 'q1',
  type: 'MC',
  text: 'Pick one',
  correctAnswer: 'a',
  incorrectAnswers: ['b'],
  timeLimit: 0,
  points: 1,
};

const response = (
  uid: string,
  answers: QuizResponse['answers'],
  status: QuizResponse['status'] = 'completed'
): QuizResponse => ({
  studentUid: uid,
  _responseKey: uid,
  joinedAt: 1,
  status,
  answers,
  score: null,
  submittedAt: 2,
});

describe('quizItemRows', () => {
  it('counts a submitted blank as wrong and leaves out one still in progress', () => {
    const blank = {
      questionId: 'q1',
      answer: '',
      answeredAt: 1,
      unresponded: 'passed' as const,
    };
    const rows = quizItemRows(
      [mc],
      [
        response('a', [{ questionId: 'q1', answer: 'a', answeredAt: 1 }]),
        response('b', [blank]),
        response('c', [blank], 'in-progress'),
      ]
    );
    expect(rows[0].pct).toBe(50);
  });
});
