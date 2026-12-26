import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { QuizAssignment } from '@/types';
import { QuizAssignedTab } from '@/components/widgets/QuizWidget/components/QuizAssignedTab';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import {
  DashboardContext,
  type DashboardContextValue,
} from '@/context/DashboardContextValue';

const responses = vi.hoisted(() => ({
  next: (_snap: { docs: unknown[] }): void => undefined,
  error: (_err: Error): void => undefined,
}));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...segs: string[]) => segs.join('/'),
  doc: (_db: unknown, ...segs: string[]) => segs.join('/'),
  updateDoc: vi.fn(),
  writeBatch: vi.fn(),
  FieldPath: vi.fn(),
  onSnapshot: (
    path: string,
    next: typeof responses.next,
    error: typeof responses.error
  ) => {
    if (path === 'quiz_sessions/a1/responses') {
      responses.next = next;
      responses.error = error;
    }
    return () => undefined;
  },
  getCountFromServer: vi.fn(() =>
    Promise.resolve({ data: () => ({ count: 0 }) })
  ),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 't1' },
    featurePermissions: [],
    canAccessFeature: () => false,
    globalPermissions: [],
    selectedBuildings: [],
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/hooks/useQuizClassActions', () => ({
  useQuizClassActions: () => ({}),
}));
vi.mock('@/hooks/usePeriodRunner', () => ({
  usePeriodRunner: () => (fn: () => Promise<unknown>) => fn(),
}));

const assignment = {
  id: 'a1',
  quizId: 'quiz-1',
  quizTitle: 'Fractions',
  teacherUid: 't1',
  status: 'active',
  sessionMode: 'student',
  createdAt: Date.now() - 86_400_000,
  updatedAt: Date.now(),
} as QuizAssignment;

describe('QuizAssignedTab student-work listener error', () => {
  it('drops the counts it had', () => {
    render(
      <AuthContext.Provider value={{} as AuthContextType}>
        <DashboardContext.Provider value={{} as DashboardContextValue}>
          <QuizAssignedTab
            assignments={[assignment]}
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
        </DashboardContext.Provider>
      </AuthContext.Provider>
    );
    act(() =>
      responses.next({
        docs: [{ id: 'r1', data: () => ({ status: 'completed' }) }],
      })
    );
    expect(screen.getByText(/\d+ (of \d+ )?submitted/)).toBeTruthy();
    act(() => responses.error(new Error('denied')));
    expect(screen.queryByText(/\d+ (of \d+ )?submitted/)).toBeNull();
  });
});
