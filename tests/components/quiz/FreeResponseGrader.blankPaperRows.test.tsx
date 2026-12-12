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

const authWith = (paperScan: boolean) =>
  ({
    canAccessFeature: (id: string) => id !== 'grader-paper-scan' || paperScan,
    canAccessQuizMediaResponse: () => false,
  }) as unknown as AuthContextType;

const renderGrader = (paperScan: boolean) =>
  render(
    <AuthContext.Provider value={authWith(paperScan)}>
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
  it('lists the student when the paper scan flag is on', () => {
    renderGrader(true);
    expect(screen.getAllByText('Ada Lovelace').length).toBeGreaterThan(0);
  });

  it('lists no one when the paper scan flag is off', () => {
    renderGrader(false);
    expect(screen.queryByText('Ada Lovelace')).toBeNull();
  });
});
