import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { QuizSession, QuizResponse, QuizPublicQuestion } from '@/types';

const {
  mockAuth,
  mockJoinQuizSession,
  mockLookupSession,
  mockSubmitAnswer,
  mockCompleteQuiz,
  hookState,
  mockGetServerNow,
} = vi.hoisted(() => {
  type MockUser = {
    uid: string;
    isAnonymous: boolean;
    getIdTokenResult: () => Promise<{ claims: Record<string, unknown> }>;
  };
  const state: {
    session: import('@/types').QuizSession | null;
    myResponse: import('@/types').QuizResponse | null;
    pointer: import('@/types').StudentAssignmentPointer | null;
  } = {
    session: null,
    myResponse: null,
    pointer: null,
  };
  return {
    mockAuth: {
      onAuthStateChanged: vi.fn(),
      authStateReady: vi.fn().mockResolvedValue(undefined),
      currentUser: null as MockUser | null,
    },
    mockJoinQuizSession: vi.fn(),
    mockLookupSession: vi.fn(),
    mockSubmitAnswer: vi.fn(),
    mockCompleteQuiz: vi.fn(),
    hookState: state,
    mockGetServerNow: vi.fn(() => Date.now()),
  };
});

vi.mock('@/hooks/useStudentAssignmentPointer', () => ({
  useStudentAssignmentPointer: () => hookState.pointer,
}));

vi.mock('@/config/firebase', () => ({
  isConfigured: false,
  isAuthBypass: false,
  app: {},
  db: {},
  auth: mockAuth,
  storage: {},
  functions: {},
  GOOGLE_OAUTH_SCOPES: [] as string[],
  googleProvider: {},
}));

vi.mock('firebase/auth', () => ({
  signInAnonymously: vi.fn().mockResolvedValue(undefined),
  onAuthStateChanged: vi.fn(() => () => undefined),
}));

vi.mock('@/utils/serverTime', () => ({
  getServerNow: () => mockGetServerNow(),
  syncServerTime: vi.fn(),
}));

vi.mock('@/hooks/useQuizSession', () => ({
  useQuizSessionStudent: () => ({
    session: hookState.session,
    periodKeys: Object.keys(hookState.session?.periodAccess ?? {}),
    myResponse: hookState.myResponse,
    loading: false,
    error: null,
    sessionIdRef: { current: 'session-1' },
    lookupSession: mockLookupSession,
    joinQuizSession: mockJoinQuizSession,
    submitAnswer: mockSubmitAnswer,
    completeQuiz: mockCompleteQuiz,
    reportTabSwitch: vi.fn(),
    setServedQuestionIds: vi.fn(),
    warningCount: 0,
  }),
  normalizeAnswer: (s: string) => s,
}));

import { QuizStudentApp } from '@/components/quiz/QuizStudentApp';

function mintUser(): {
  uid: string;
  isAnonymous: boolean;
  getIdTokenResult: () => Promise<{ claims: Record<string, unknown> }>;
} {
  return {
    uid: 'sso-uid-1',
    isAnonymous: false,
    getIdTokenResult: () => Promise.resolve({ claims: { studentRole: true } }),
  };
}

function setSearch(search: string): void {
  window.history.replaceState({}, '', `/quiz${search}`);
}

const QUESTIONS: QuizPublicQuestion[] = [
  {
    id: 'q1',
    type: 'MC',
    text: 'What is 2 + 2?',
    timeLimit: 0,
    choices: ['3', '4'],
  },
  {
    id: 'q2',
    type: 'MC',
    text: 'Capital of France?',
    timeLimit: 0,
    choices: ['Paris', 'London'],
  },
];

function buildSession(overrides: Partial<QuizSession> = {}): QuizSession {
  return {
    id: 'session-1',
    assignmentId: 'asn-1',
    quizId: 'quiz-1',
    quizTitle: 'Test quiz',
    teacherUid: 'teacher-1',
    status: 'active',
    sessionMode: 'student',
    currentQuestionIndex: 0,
    startedAt: Date.now(),
    endedAt: null,
    code: 'ABC123',
    totalQuestions: QUESTIONS.length,
    publicQuestions: QUESTIONS,
    ...overrides,
  };
}

function buildResponse(overrides: Partial<QuizResponse> = {}): QuizResponse {
  return {
    studentUid: 'sso-uid-1',
    joinedAt: Date.now(),
    status: 'in-progress',
    answers: [],
    score: null,
    submittedAt: null,
    completedAttempts: 0,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  hookState.session = buildSession();
  hookState.myResponse = buildResponse();
  hookState.pointer = null;
  mockAuth.currentUser = mintUser();
  mockJoinQuizSession.mockResolvedValue('session-1');
  mockGetServerNow.mockImplementation(() => Date.now());
  mockCompleteQuiz.mockResolvedValue(undefined);
  setSearch('?code=ABC123');
});

describe('QuizStudentApp — mid-attempt window close', () => {
  it('auto-submits and shows a non-blocking notice once closeAt passes', async () => {
    hookState.session = buildSession({ closeAt: Date.now() - 5_000 });
    mockGetServerNow.mockImplementation(() => Date.now());

    render(<QuizStudentApp />);

    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(mockCompleteQuiz).toHaveBeenCalledTimes(1);
    });
    expect(
      screen.getByText(/assignment closed\. Your answers were submitted/i)
    ).toBeInTheDocument();
  });

  it('does not auto-submit while closeAt is in the future', async () => {
    hookState.session = buildSession({ closeAt: Date.now() + 60_000 });

    render(<QuizStudentApp />);

    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    expect(mockCompleteQuiz).not.toHaveBeenCalled();
    expect(
      screen.queryByText(/assignment closed\. Your answers were submitted/i)
    ).not.toBeInTheDocument();
  });

  it('does not re-trigger once the response is already completed', async () => {
    hookState.session = buildSession({ closeAt: Date.now() - 5_000 });
    hookState.myResponse = buildResponse({ status: 'completed' });

    render(<QuizStudentApp />);

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mockCompleteQuiz).not.toHaveBeenCalled();
  });

  it('shows a retry error (not a false success) when the auto-submit write rejects', async () => {
    hookState.session = buildSession({ closeAt: Date.now() - 5_000 });
    mockCompleteQuiz.mockRejectedValueOnce(new Error('offline'));

    render(<QuizStudentApp />);

    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(mockCompleteQuiz).toHaveBeenCalledTimes(1);
    });

    expect(
      await screen.findByText(/couldn.t submit\. Check your connection/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/assignment closed\. Your answers were submitted/i)
    ).not.toBeInTheDocument();

    mockCompleteQuiz.mockResolvedValueOnce(undefined);
    const retryButton = screen.getByRole('button', { name: /retry/i });
    retryButton.click();

    await waitFor(() => {
      expect(mockCompleteQuiz).toHaveBeenCalledTimes(2);
    });
    expect(
      await screen.findByText(
        /assignment closed\. Your answers were submitted/i
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/couldn.t submit\. Check your connection/i)
    ).not.toBeInTheDocument();
  });

  it('shows the honest retry error when the tab was suspended past the grace window (permission-denied)', async () => {
    hookState.session = buildSession({ closeAt: Date.now() - 5_000 });
    const permissionDenied = Object.assign(new Error('Missing permissions'), {
      code: 'permission-denied',
    });
    mockCompleteQuiz.mockRejectedValueOnce(permissionDenied);

    render(<QuizStudentApp />);

    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(mockCompleteQuiz).toHaveBeenCalledTimes(1);
    });

    expect(
      await screen.findByText(/couldn.t submit\. Check your connection/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/ask your teacher/i)).toBeInTheDocument();
    expect(
      screen.queryByText(/assignment closed\. Your answers were submitted/i)
    ).not.toBeInTheDocument();
  });
});

describe('QuizStudentApp — per-student window shift', () => {
  function buildPointer(
    closeAt: number
  ): import('@/types').StudentAssignmentPointer {
    return {
      kind: 'quiz',
      sessionId: 'session-1',
      teacherUid: 'teacher-1',
      classId: 'class-1',
      closeAt,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  it('does not auto-submit an extended student after the session close', async () => {
    hookState.session = buildSession({ closeAt: Date.now() - 5_000 });
    hookState.pointer = buildPointer(Date.now() + 60_000);

    render(<QuizStudentApp />);

    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    expect(mockCompleteQuiz).not.toHaveBeenCalled();
    expect(
      screen.queryByText(/assignment closed\. Your answers were submitted/i)
    ).not.toBeInTheDocument();
  });

  it('ignores the own Closes after the teacher removed the own times', async () => {
    const own = { openAt: Date.now() - 60_000, closeAt: Date.now() - 5_000 };
    hookState.session = buildSession({
      classIds: ['class-1'],
      ownTimesTaken: { 'sso-uid-1': own.openAt },
      periodAccess: {
        'class-1': {
          state: 'open',
          openAt: null,
          closeAt: null,
          bellPeriodId: null,
          verified: true,
          label: 'P1',
        },
      },
    });
    hookState.pointer = { ...buildPointer(own.closeAt), ...own, override: own };

    render(<QuizStudentApp />);

    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    expect(mockCompleteQuiz).not.toHaveBeenCalled();
  });

  it.each([
    ['that runs on student times', { studentTimes: true }],
    ['assigned before the marks', {}],
  ])('keeps the own Closes on a quiz %s', async (_, over) => {
    const own = { openAt: Date.now() - 60_000, closeAt: Date.now() - 5_000 };
    hookState.session = buildSession({
      classIds: ['class-1'],
      ...over,
      periodAccess: {
        'class-1': {
          state: 'open',
          openAt: null,
          closeAt: null,
          bellPeriodId: null,
          verified: true,
          label: 'P1',
        },
      },
    });
    hookState.pointer = { ...buildPointer(own.closeAt), ...own, override: own };

    render(<QuizStudentApp />);

    await waitFor(() => {
      expect(mockCompleteQuiz).toHaveBeenCalledTimes(1);
    });
  });

  it('auto-submits at a shortened per-student close before the session close', async () => {
    hookState.session = buildSession({ closeAt: Date.now() + 60_000 });
    hookState.pointer = buildPointer(Date.now() - 5_000);

    render(<QuizStudentApp />);

    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(mockCompleteQuiz).toHaveBeenCalledTimes(1);
    });
    expect(
      screen.getByText(/assignment closed\. Your answers were submitted/i)
    ).toBeInTheDocument();
  });
});
