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
const vaKeyState = vi.hoisted(() => ({
  value: {
    loading: false,
    failed: false,
    questions: [{ id: 'v1', type: 'SA', text: 'Why?', points: 4 }],
  },
}));
vi.mock('@/hooks/useVideoActivityKeyQuestions', () => ({
  useVideoActivityKeyQuestions: () => vaKeyState.value,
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
const keyQuiz = vi.hoisted(() => ({ questions: [] as QuizQuestion[] }));
vi.mock('@/utils/quizAssignBankDraw', () => ({
  assignmentFrozenFileId: () => 'file-1',
  keyFixOptionsFor: () => ({}),
  loadAssignmentAnswerKeyQuiz: () =>
    Promise.resolve({ questions: keyQuiz.questions }),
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
  keyQuiz.questions = [essay];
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

describe('useItemAnalysis with a choose-N section', () => {
  it('leaves a question the student did not choose out of the percent', async () => {
    const mc = (id: string): QuizQuestion => ({
      id,
      text: `Pick ${id}`,
      timeLimit: 0,
      type: 'MC',
      correctAnswer: 'a',
      incorrectAnswers: ['b'],
      points: 1,
    });
    keyQuiz.questions = [mc('m1'), mc('m2'), mc('m3')];
    vi.mocked(getDoc).mockResolvedValue({
      data: () => ({
        quizDriveFileId: 'file-1',
        sections: [
          {
            id: 's1',
            title: 'Answer 2 of 3',
            chooseCount: 2,
            questionIds: ['m1', 'm2', 'm3'],
          },
        ],
      }),
    } as unknown as Awaited<ReturnType<typeof getDoc>>);
    vi.mocked(getDocs).mockImplementation(((path: string) =>
      path.endsWith('/grades')
        ? Promise.resolve({ docs: [] })
        : Promise.resolve(
            docsOf({
              ...response,
              answers: [
                { questionId: 'm1', answer: 'a', answeredAt: 1 },
                { questionId: 'm2', answer: 'a', answeredAt: 1 },
              ],
            })
          )) as unknown as typeof getDocs);
    expect(await rows()).toEqual([
      expect.objectContaining({ id: 'm1', pct: 100 }),
      expect.objectContaining({ id: 'm2', pct: 100 }),
      expect.objectContaining({ id: 'm3', pct: null }),
    ]);
  });
});

describe('useItemAnalysis with video grade docs', () => {
  const answered = {
    studentUid: 'u1',
    completedAt: 1,
    completedAttempts: 1,
    answers: [{ questionId: 'v1', answer: 'because', answeredAt: 1 }],
  };
  const mark = { pointsAwarded: 3, gradedBy: 't', gradedAt: 2 };

  const videoRows = async (own: object, grades: () => Promise<unknown>) => {
    vi.mocked(getDoc).mockResolvedValue({
      id: 's1',
      exists: () => true,
      data: () => ({ questions: [] }),
    } as unknown as Awaited<ReturnType<typeof getDoc>>);
    vi.mocked(getDocs).mockImplementation(((path: string) =>
      path.endsWith('/grades')
        ? grades()
        : Promise.resolve(docsOf(own))) as unknown as typeof getDocs);
    const { result } = renderHook(
      () => useItemAnalysis('video-activity', 's1', 'teacher', ['u1']),
      { wrapper }
    );
    await waitFor(() => expect(result.current).not.toBeNull());
    return result.current;
  };

  it('reads old-shape and new-shape responses alike', async () => {
    const oldShape = await videoRows(
      { ...answered, grading: { v1: mark } },
      () => Promise.resolve({ docs: [] })
    );
    const newShape = await videoRows(answered, () =>
      Promise.resolve(
        docsOf({ grading: { v1: mark }, attempt: 1, updatedAt: 2 })
      )
    );
    expect(oldShape).toEqual([expect.objectContaining({ pct: 75 })]);
    expect(newShape).toEqual(oldShape);
  });

  it('keeps the response rows when the grades read fails', async () => {
    const failed = await videoRows(answered, () =>
      Promise.reject(new Error('permission-denied'))
    );
    expect(failed).toEqual([expect.objectContaining({ pct: null })]);
  });
});

describe('useItemAnalysis with a paced quiz that ended early', () => {
  it('reads the order from the content doc and leaves the unshown question out', async () => {
    const mc = (id: string): QuizQuestion => ({
      id,
      text: `Pick ${id}`,
      timeLimit: 0,
      type: 'MC',
      correctAnswer: 'a',
      incorrectAnswers: ['b'],
      points: 1,
    });
    keyQuiz.questions = [mc('m1'), mc('m2')];
    const docs: Record<string, object> = {
      'users/teacher/quiz_assignments/s1': {
        quizDriveFileId: 'file-1',
        sessionMode: 'teacher',
      },
      'quiz_sessions/s1': {
        status: 'ended',
        sessionMode: 'teacher',
        currentQuestionIndex: 0,
        questionsInContent: true,
        publicQuestions: [],
      },
      'quiz_sessions/s1/content/questions': {
        publicQuestions: [{ id: 'm1' }, { id: 'm2' }],
      },
    };
    vi.mocked(getDoc).mockImplementation(((path: string) =>
      Promise.resolve({
        data: () => docs[path],
      })) as unknown as typeof getDoc);
    vi.mocked(getDocs).mockImplementation(((path: string) =>
      path.endsWith('/grades')
        ? Promise.resolve({ docs: [] })
        : Promise.resolve(
            docsOf({
              ...response,
              answers: [
                { questionId: 'm1', answer: 'a', answeredAt: 1 },
                {
                  questionId: 'm2',
                  answer: '',
                  answeredAt: 1,
                  unresponded: 'abandoned',
                },
              ],
            })
          )) as unknown as typeof getDocs);
    expect(await rows()).toEqual([
      expect.objectContaining({ id: 'm1', pct: 100 }),
      expect.objectContaining({ id: 'm2', pct: null }),
    ]);
  });
});
