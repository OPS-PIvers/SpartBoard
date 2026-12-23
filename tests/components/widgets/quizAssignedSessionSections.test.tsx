import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuizAssignment, QuizData, QuizMetadata } from '@/types';
import { useQuizAssignedRows } from '@/components/widgets/QuizWidget/components/QuizAssignedTab';

const listeners = vi.hoisted(() => new Map<string, (snap: unknown) => void>());
const access = vi.hoisted(() => ({ sectionScoring: true }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    featurePermissions: [],
    canAccessFeature: () => access.sectionScoring,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => {
  const path = (_db: unknown, ...parts: string[]) => parts.join('/');
  return {
    collection: vi.fn(path),
    doc: vi.fn(path),
    updateDoc: vi.fn(),
    writeBatch: vi.fn(),
    FieldPath: vi.fn(),
    onSnapshot: vi.fn((ref: string, next: (snap: unknown) => void) => {
      listeners.set(ref, next);
      return () => listeners.delete(ref);
    }),
  };
});

const RESPONSES = 'quiz_sessions/a1/responses';
const SESSION = 'quiz_sessions/a1';
const section = { id: 's', title: 'Survey', questionIds: ['q1'] };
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
const load = () =>
  Promise.resolve({
    questions: [{ id: 'q1', type: 'free-response', text: 'Why?' }],
    sections: [{ id: 's', title: 'Survey' }],
    order: [
      { kind: 'section', id: 's' },
      { kind: 'question', id: 'q1' },
    ],
  } as unknown as QuizData);

const emit = (path: string, snap: unknown) =>
  act(() => listeners.get(path)?.(snap));
const emitSections = (sections: object[]) =>
  emit(SESSION, { exists: () => true, data: () => ({ sections }) });

describe('Assigned rows with session sections', () => {
  beforeEach(() => {
    listeners.clear();
    access.sectionScoring = true;
  });

  const submitOne = () =>
    emit(RESPONSES, {
      docs: [
        {
          data: () => ({
            studentUid: 's1',
            status: 'completed',
            answers: [{ questionId: 'q1', answer: 'Because', answeredAt: 1 }],
          }),
        },
      ],
    });

  it('opens no session listener without section scoring', async () => {
    access.sectionScoring = false;
    const { result } = renderHook(() =>
      useQuizAssignedRows(assignments, quizzes, load, [])
    );
    submitOne();
    await waitFor(() => expect(result.current.rows[0].needsGrading).toBe(1));
    expect(listeners.has(SESSION)).toBe(false);
  });

  it('counts grading by the sections the assignment was given', async () => {
    const { result } = renderHook(() =>
      useQuizAssignedRows(assignments, quizzes, load, [])
    );
    expect(listeners.has(SESSION)).toBe(false);
    submitOne();
    const needs = () => result.current.rows[0].needsGrading;
    await waitFor(() => expect(needs()).toBe(1));
    emitSections([{ ...section, notScored: true }]);
    expect(needs()).toBe(0);
    emitSections([section]);
    expect(needs()).toBe(1);
  });
});
