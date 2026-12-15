import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn().mockResolvedValue(true) }),
}));
vi.mock('@/utils/paperBatchStore', () => ({
  getPaperBatch: vi.fn(() => Promise.resolve(null)),
}));

import { FreeResponseGrader } from '@/components/widgets/QuizWidget/components/FreeResponseGrader';
import { AuthContext } from '@/context/AuthContextValue';
import type { AuthContextType } from '@/context/AuthContextValue';
import type { QuizData, QuizResponse } from '@/types';

const quiz: QuizData = {
  id: 'quiz-1',
  title: 'Quiz',
  createdAt: 0,
  updatedAt: 0,
  questions: [
    {
      id: 'q1',
      type: 'MC',
      text: 'Pick one.',
      timeLimit: 0,
      correctAnswer: 'A',
      incorrectAnswers: ['B', 'C'],
      points: 1,
    },
  ],
};

const blankPaper: QuizResponse = {
  studentUid: 'ada',
  _responseKey: 'ada',
  answers: [],
  status: 'completed',
  joinedAt: 0,
  submittedAt: 0,
  score: 0,
  tabSwitchWarnings: 0,
  completedAttempts: 1,
  paperBatchId: 'batch1',
  paperSeat: 3,
};

const auth = {
  canAccessFeature: () => true,
  canAccessQuizMediaResponse: () => false,
} as unknown as AuthContextType;

const renderGrader = () =>
  render(
    <AuthContext.Provider value={auth}>
      <FreeResponseGrader
        quiz={quiz}
        responses={[blankPaper]}
        displayNameByResponseKey={new Map([['ada', 'Ada Lovelace']])}
        teacherUid="t1"
        sessionId="s1"
        overrideAutoScores
        onSaveGrade={vi.fn().mockResolvedValue(undefined)}
        onClose={vi.fn()}
      />
    </AuthContext.Provider>
  );

describe('blank paper rows in the grader', () => {
  it('lists the student so the scan can be checked', () => {
    renderGrader();
    expect(screen.getAllByText('Ada Lovelace').length).toBeGreaterThan(0);
  });
});
