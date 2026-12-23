import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { getDoc, getDocs } from 'firebase/firestore';
import { useItemAnalysis } from '@/hooks/gradebook/useItemAnalysis';
import { AuthContext } from '@/context/AuthContextValue';
import type { AuthContextType } from '@/context/AuthContextValue';
import type { QuizQuestion } from '@/types';

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db: unknown, ...path: string[]) => path.join('/')),
  doc: vi.fn((_db: unknown, ...path: string[]) => path.join('/')),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
}));
vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/utils/quizDriveService', () => ({ QuizDriveService: class {} }));
vi.mock('@/hooks/useVideoActivityKeyQuestions', () => ({
  useVideoActivityKeyQuestions: () => ({
    loading: false,
    failed: false,
    questions: [],
  }),
}));

const essay: QuizQuestion = {
  id: 'e1',
  text: 'Explain',
  timeLimit: 0,
  type: 'free-response',
  correctAnswer: '',
  incorrectAnswers: [],
  points: 4,
};
vi.mock('@/utils/quizAssignBankDraw', () => ({
  assignmentFrozenFileId: () => 'file-1',
  keyFixOptionsFor: () => ({}),
  loadAssignmentAnswerKeyQuiz: () => Promise.resolve({ questions: [essay] }),
}));

const response = {
  studentUid: 'u1',
  status: 'completed',
  completedAttempts: 1,
  submittedAt: 1,
  answers: [{ questionId: 'e1', answer: 'because', answeredAt: 1 }],
};
const gradeDoc = {
  grading: { e1: { pointsAwarded: 3, gradedBy: 't', gradedAt: 2 } },
  attempt: 1,
  updatedAt: 2,
};
const docsOf = (data: object) => ({
  docs: [{ id: 'r1', data: () => data }],
});

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(
    AuthContext.Provider,
    { value: { googleAccessToken: 'token' } as AuthContextType },
    children
  );

const rows = async () => {
  const { result } = renderHook(
    () => useItemAnalysis('quiz', 's1', 'teacher', ['u1']),
    { wrapper }
  );
  await waitFor(() => expect(result.current).not.toBeNull());
  return result.current;
};

beforeEach(() => {
  vi.mocked(getDoc).mockResolvedValue({
    data: () => ({ quizDriveFileId: 'file-1' }),
  } as unknown as Awaited<ReturnType<typeof getDoc>>);
});

const serve = (grades: () => Promise<unknown>) =>
  vi
    .mocked(getDocs)
    .mockImplementation(((path: string) =>
      path.endsWith('/grades')
        ? grades()
        : Promise.resolve(docsOf(response))) as unknown as typeof getDocs);

describe('useItemAnalysis with grade docs', () => {
  it('scores a written answer marked only on the grade doc', async () => {
    serve(() => Promise.resolve(docsOf(gradeDoc)));
    expect(await rows()).toEqual([expect.objectContaining({ pct: 75 })]);
  });

  it('keeps the response rows when the grades read fails', async () => {
    serve(() => Promise.reject(new Error('permission-denied')));
    expect(await rows()).toEqual([expect.objectContaining({ pct: null })]);
  });
});
