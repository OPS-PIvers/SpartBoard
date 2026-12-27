import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuizAssignment, QuizData, QuizMetadata } from '@/types';
import { endKeptListeners } from '@/utils/keptListeners';
import { useQuizAssignedRows } from '@/components/widgets/QuizWidget/components/QuizAssignedTab';

const listeners = vi.hoisted(() => new Map<string, (snap: unknown) => void>());
const failures = vi.hoisted(() => new Map<string, (err: Error) => void>());
const opened = vi.hoisted((): string[] => []);
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ featurePermissions: [], canAccessFeature: () => false }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('firebase/firestore', () => {
  const path = (_db: unknown, ...parts: string[]) => parts.join('/');
  return {
    collection: vi.fn(path),
    doc: vi.fn(path),
    updateDoc: vi.fn(),
    writeBatch: vi.fn(),
    FieldPath: vi.fn(),
    onSnapshot: vi.fn(
      (
        ref: string,
        next: (snap: unknown) => void,
        error: (err: Error) => void
      ) => {
        opened.push(ref);
        listeners.set(ref, next);
        failures.set(ref, error);
        return () => {
          listeners.delete(ref);
          failures.delete(ref);
        };
      }
    ),
  };
});

const RESPONSES = 'quiz_sessions/a1/responses';
const GRADES = 'quiz_sessions/a1/grades';
const assignments = [
  {
    id: 'a1',
    quizId: 'quiz-1',
    quizTitle: 'Fractions',
    status: 'active',
    sessionMode: 'student',
  } as QuizAssignment,
];
const quizzes = [{ id: 'quiz-1', updatedAt: 1 } as QuizMetadata];
const load = {
  loadQuizFile: () =>
    Promise.resolve({
      questions: [{ id: 'q1', type: 'free-response', text: 'Why?' }],
    } as unknown as QuizData),
};
const rows = () =>
  renderHook(() => useQuizAssignedRows(assignments, quizzes, load, []));

describe('Assigned rows opened again soon after', () => {
  beforeEach(() => {
    endKeptListeners();
    listeners.clear();
    failures.clear();
    opened.length = 0;
  });

  it('shows the same counts without opening the listeners again', async () => {
    const first = rows();
    act(() =>
      listeners.get(RESPONSES)?.({
        docs: [
          {
            id: 's1',
            data: () => ({
              studentUid: 's1',
              status: 'completed',
              answers: [{ questionId: 'q1', answer: 'B', answeredAt: 1 }],
            }),
          },
        ],
      })
    );
    await waitFor(() =>
      expect(first.result.current.rows[0].needsGrading).toBe(1)
    );
    const before = first.result.current.rows[0];
    first.unmount();

    const second = rows();
    await waitFor(() =>
      expect(second.result.current.rows[0].needsGrading).toBe(1)
    );
    const after = second.result.current.rows[0];
    expect(after.responseCount).toBe(before.responseCount);
    expect(after.status).toEqual(before.status);
    expect(opened).toEqual([RESPONSES, GRADES]);
  });

  it('keeps the last grades when the grades listener fails', async () => {
    const view = rows();
    act(() =>
      listeners.get(RESPONSES)?.({
        docs: [
          {
            id: 's1',
            data: () => ({
              studentUid: 's1',
              status: 'completed',
              answers: [{ questionId: 'q1', answer: 'B', answeredAt: 1 }],
            }),
          },
        ],
      })
    );
    await waitFor(() =>
      expect(view.result.current.rows[0].needsGrading).toBe(1)
    );
    act(() =>
      listeners.get(GRADES)?.({
        docs: [
          {
            id: 's1',
            data: () => ({
              attempt: 0,
              grading: { q1: { pointsAwarded: 1, gradedBy: 't', gradedAt: 2 } },
              updatedAt: 2,
            }),
          },
        ],
      })
    );
    await waitFor(() =>
      expect(view.result.current.rows[0].needsGrading).toBe(0)
    );
    act(() => failures.get(GRADES)?.(new Error('denied')));
    expect(view.result.current.rows[0].needsGrading).toBe(0);
  });
});
