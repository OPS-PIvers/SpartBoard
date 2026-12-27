import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { QuizAssignment, QuizResponse } from '@/types';
import { QuizAssignedTab } from '@/components/widgets/QuizWidget/components/QuizAssignedTab';
import { AssignedResponsesFixture } from '@/components/widgets/QuizWidget/components/assignedResponsesFixture';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 't1' },
    featurePermissions: [],
    canAccessFeature: () => true,
    globalPermissions: [],
    selectedBuildings: [],
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  updateDoc: vi.fn(),
  writeBatch: vi.fn(),
  FieldPath: vi.fn(),
  onSnapshot: vi.fn(() => () => undefined),
  getCountFromServer: vi.fn(() =>
    Promise.resolve({ data: () => ({ count: 0 }) })
  ),
}));
vi.mock('@/hooks/useQuizClassActions', () => ({
  useQuizClassActions: () => ({}),
}));
vi.mock(
  '@/components/widgets/QuizWidget/components/assignedGradingQuiz',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('@/components/widgets/QuizWidget/components/assignedGradingQuiz')
      >();
    const quiz = {
      unscored: [],
      questions: [
        {
          id: 'q1',
          type: 'free-response',
          text: 'Explain.',
          timeLimit: 0,
          correctAnswer: '',
          incorrectAnswers: [],
          points: 4,
        },
      ],
    };
    return {
      ...actual,
      useGradingQuizzes: () => new Proxy({}, { get: () => quiz }),
    };
  }
);

const paperOnly = {
  _responseKey: 'ada',
  studentUid: 'ada',
  status: 'completed',
  paper: { batchId: 'b1', seat: 1 },
  answers: [],
} as unknown as QuizResponse;

describe('Quiz Assigned tab with answers written on paper', () => {
  it('counts a paper answer no one has marked as needing a grade', () => {
    render(
      <AssignedResponsesFixture.Provider value={{ a1: [paperOnly] }}>
        <QuizAssignedTab
          assignments={[
            {
              id: 'a1',
              quizId: 'quiz-1',
              quizTitle: 'Fractions',
              teacherUid: 't1',
              status: 'active',
              sessionMode: 'student',
              createdAt: 0,
              updatedAt: 0,
              paperWrittenQuestionIds: ['q1'],
              periodAccess: {
                p1: {
                  state: 'closed',
                  openAt: null,
                  closeAt: null,
                  bellPeriodId: null,
                  verified: true,
                  label: 'P1',
                  rosterId: 'p1',
                  closedAt: 1,
                },
              },
            } as unknown as QuizAssignment,
          ]}
          loading={false}
          quizzes={[]}
          rosters={[]}
          lifecycle={{
            pauseAssignment: vi.fn(),
            resumeAssignment: vi.fn(),
            deactivateAssignment: vi.fn(),
            reopenAssignment: vi.fn(),
          }}
          emptyTitle="Nothing active"
          emptySub="Assign a quiz from the Library."
          onMonitor={vi.fn()}
          onResults={vi.fn()}
          legacyPrimary={() => null}
          menu={() => []}
        />
      </AssignedResponsesFixture.Provider>
    );
    expect(document.body.textContent).toContain('Grade (1)');
  });
});
