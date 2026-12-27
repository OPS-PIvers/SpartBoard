import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { QuizPublicQuestion, QuizSession } from '@/types';

const h = vi.hoisted(() => ({
  session: null as QuizSession | null,
  submitAnswer: vi.fn(),
  completeQuiz: vi.fn(),
  auth: {
    onAuthStateChanged: vi.fn(),
    authStateReady: vi.fn().mockResolvedValue(undefined),
    currentUser: {
      uid: 'viewer-1',
      isAnonymous: false,
      getIdTokenResult: () =>
        Promise.resolve({ claims: { studentRole: true } }),
    },
  },
}));

vi.mock('@/hooks/useStudentAssignmentPointer', () => ({
  useStudentAssignmentPointer: () => null,
}));
vi.mock('@/config/firebase', () => ({
  isConfigured: false,
  isAuthBypass: false,
  app: {},
  db: {},
  auth: h.auth,
  storage: {},
  functions: {},
  GOOGLE_OAUTH_SCOPES: [] as string[],
  googleProvider: {},
}));
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  collection: vi.fn(() => ({})),
  addDoc: vi.fn().mockResolvedValue({}),
}));
vi.mock('firebase/auth', () => ({
  signInAnonymously: vi.fn().mockResolvedValue(undefined),
  onAuthStateChanged: vi.fn(() => () => undefined),
}));
const response = {
  studentUid: 'viewer-1',
  joinedAt: 1,
  status: 'joined',
  answers: [],
  score: null,
  submittedAt: null,
  completedAttempts: 0,
};
vi.mock('@/hooks/useQuizSession', () => ({
  useQuizSessionStudent: () => ({
    session: h.session,
    myResponse: response,
    loading: false,
    error: null,
    sessionIdRef: { current: 'session-1' },
    lookupSession: vi.fn(),
    joinQuizSession: vi.fn().mockResolvedValue('session-1'),
    submitAnswer: h.submitAnswer,
    completeQuiz: h.completeQuiz,
    reportTabSwitch: vi.fn(),
    setServedQuestionIds: vi.fn(),
    warningCount: 0,
  }),
  normalizeAnswer: (s: string) => s,
}));

import { QuizStudentApp } from '@/components/quiz/QuizStudentApp';

const show = (last: QuizPublicQuestion, over: Partial<QuizSession> = {}) => {
  h.session = {
    id: 'session-1',
    assignmentId: 'asn-1',
    quizId: 'quiz-1',
    quizTitle: 'Test quiz',
    teacherUid: 'teacher-1',
    mode: 'view-only',
    status: 'paused',
    sessionMode: 'teacher',
    currentQuestionIndex: -1,
    startedAt: null,
    endedAt: null,
    code: 'ABC123',
    totalQuestions: 2,
    publicQuestions: [
      {
        id: 'q1',
        type: 'MC',
        text: 'What is 2 + 2?',
        timeLimit: 30,
        choices: ['3', '4'],
      },
      last,
    ],
    shuffleAnswerOptions: false,
    ...over,
  } satisfies QuizSession;
  render(<QuizStudentApp />);
};
const LAST: QuizPublicQuestion[] = [
  {
    id: 'q2',
    type: 'MC',
    text: 'Last one',
    timeLimit: 0,
    choices: ['a', 'b'],
  },
  { id: 'q2', type: 'FIB', text: 'Last one', timeLimit: 0 },
  {
    id: 'q2',
    type: 'Ordering',
    text: 'Last one',
    timeLimit: 0,
    orderingItems: ['a', 'b'],
  },
  { id: 'q2', type: 'free-response', text: 'Last one', timeLimit: 0 },
];

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  window.history.replaceState({}, '', '/quiz?code=ABC123');
});

describe('a view-only quiz share', () => {
  it.each(LAST.map((q) => [q.type, q] as const))(
    'opens while paused and can be read to a last %s question, with nothing to submit',
    async (_type, last) => {
      show(last);
      await waitFor(
        () => expect(screen.getByText('What is 2 + 2?')).toBeInTheDocument(),
        { timeout: 4000 }
      );
      expect(screen.queryByRole('timer')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /3/ }));
      fireEvent.click(screen.getByRole('button', { name: /^next$/i }));
      expect(await screen.findByText('Last one')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /submit/i })).toBeNull();
      const blank = screen.queryByRole('textbox');
      if (blank instanceof HTMLInputElement) {
        fireEvent.change(blank, { target: { value: 'word' } });
        fireEvent.keyDown(blank, { key: 'Enter' });
        expect(screen.queryByRole('dialog')).toBeNull();
      }
      fireEvent.click(
        screen.getByRole('button', { name: 'Previous question' })
      );
      expect(screen.getByText('What is 2 + 2?')).toBeInTheDocument();
      expect(h.submitAnswer).not.toHaveBeenCalled();
      expect(h.completeQuiz).not.toHaveBeenCalled();
    }
  );
});
