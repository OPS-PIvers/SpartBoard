import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn().mockResolvedValue(true) }),
}));

import { FreeResponseGrader } from '@/components/widgets/QuizWidget/components/FreeResponseGrader';
import type { QuizData, QuizResponse } from '@/types';

const quiz: QuizData = {
  id: 'quiz-1',
  title: 'Quiz',
  createdAt: 0,
  updatedAt: 0,
  questions: [
    {
      id: 'q1',
      type: 'free-response',
      teacherScored: true,
      text: 'Reads the passage aloud.',
      timeLimit: 0,
      correctAnswer: '',
      incorrectAnswers: [],
      points: 6,
    },
  ],
};

const response = (
  studentUid: string,
  status: QuizResponse['status']
): QuizResponse => ({
  studentUid,
  _responseKey: studentUid,
  answers: [],
  status,
  joinedAt: 0,
  submittedAt: status === 'completed' ? 1 : null,
  score: null,
  tabSwitchWarnings: 0,
  completedAttempts: 1,
});

describe('FreeResponseGrader with a teacher-scored question', () => {
  it('queues submitted students with no answer and nobody else', () => {
    render(
      <FreeResponseGrader
        quiz={quiz}
        responses={[response('a', 'completed'), response('b', 'in-progress')]}
        displayNameByResponseKey={
          new Map([
            ['a', 'Ada'],
            ['b', 'Grace'],
          ])
        }
        teacherUid="teacher-1"
        onSaveGrade={vi.fn().mockResolvedValue(undefined)}
        onClose={vi.fn()}
        autoAdvance={false}
      />
    );
    expect(screen.getByText('You score this question.')).toBeTruthy();
    expect(screen.getAllByText(/Ada/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Grace/)).toBeNull();
  });
});
