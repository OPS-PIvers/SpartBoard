import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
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
  callOrder,
  trackerArgs,
  mockReportTabSwitch,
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
    callOrder: [] as string[],
    trackerArgs: {
      current: null as null | {
        onLeave: () => Promise<boolean>;
        onAwayTooLong: () => void;
      },
    },
    mockReportTabSwitch: vi.fn(),
  };
});

vi.mock('@/components/quiz/recording/activeTake', () => ({
  commitActiveTake: vi.fn(() => {
    callOrder.push('commit');
    return Promise.resolve();
  }),
  lastCutoffLeftTakeUnsaved: () => false,
}));

vi.mock('@/hooks/useTabAwayTracker', () => ({
  useTabAwayTracker: (args: {
    onLeave: () => Promise<boolean>;
    onAwayTooLong: () => void;
  }) => {
    trackerArgs.current = args;
    return { away: null, release: () => undefined };
  },
}));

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
    myResponse: hookState.myResponse,
    loading: false,
    error: null,
    sessionIdRef: { current: 'session-1' },
    lookupSession: mockLookupSession,
    joinQuizSession: mockJoinQuizSession,
    submitAnswer: mockSubmitAnswer,
    completeQuiz: mockCompleteQuiz,
    reportTabSwitch: mockReportTabSwitch,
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
  mockCompleteQuiz.mockImplementation(() => {
    callOrder.push('complete');
    return Promise.resolve();
  });
  callOrder.length = 0;
  trackerArgs.current = null;
  setSearch('?code=ABC123');
});

describe('QuizStudentApp — teacher reopen vs unlock', () => {
  it('a reopened attempt keeps working after the student leaves the tab', async () => {
    hookState.myResponse = buildResponse({
      unlocked: true,
      unlockKind: 'reopen',
      completedAttempts: 0,
    });
    mockReportTabSwitch.mockResolvedValue(1);
    render(<QuizStudentApp />);
    expect(
      await screen.findByText('Your teacher reopened your quiz')
    ).toBeInTheDocument();
    expect(screen.queryByText(/submits right away/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Keep working'));
    expect(
      screen.queryByText(/Leaving this tab once more/)
    ).not.toBeInTheDocument();

    await act(async () => {
      await trackerArgs.current?.onLeave();
    });
    await new Promise((r) => setTimeout(r, 150));
    expect(mockCompleteQuiz).not.toHaveBeenCalled();
  });

  it('the unlocked message takes focus, survives keys in flight and keeps Tab', async () => {
    hookState.myResponse = buildResponse({ unlocked: true });
    render(<QuizStudentApp />);
    const alert = await screen.findByRole('alertdialog', {
      name: 'Attempt Unlocked',
    });
    await waitFor(() => expect(alert).toHaveFocus());
    fireEvent.keyDown(alert, { key: 'Enter' });
    fireEvent.keyDown(alert, { key: ' ' });
    expect(alert).toBeInTheDocument();
    fireEvent.keyDown(alert, { key: 'Tab', shiftKey: true });
    const resume = screen.getByText('Resume Quiz');
    expect(resume).toHaveFocus();
    expect(fireEvent.keyDown(resume, { key: 'Tab' })).toBe(false);
    expect(resume).toHaveFocus();
  });

  it('keeps focus on the unlocked message when the teacher moves to the next question', async () => {
    hookState.session = buildSession({ sessionMode: 'teacher' });
    hookState.myResponse = buildResponse({ unlocked: true });
    const { rerender } = render(<QuizStudentApp />);
    const alert = await screen.findByRole('alertdialog', {
      name: 'Attempt Unlocked',
    });
    hookState.session = buildSession({
      sessionMode: 'teacher',
      currentQuestionIndex: 1,
    });
    rerender(<QuizStudentApp />);
    expect(await screen.findByText('Capital of France?')).toBeInTheDocument();
    expect(alert).toHaveFocus();
  });

  it('a reopened attempt is not submitted at the close time', async () => {
    hookState.session = buildSession({ closeAt: Date.now() - 1000 });
    hookState.myResponse = buildResponse({
      unlocked: true,
      unlockKind: 'reopen',
    });
    render(<QuizStudentApp />);
    expect(
      await screen.findByText('Your teacher reopened your quiz')
    ).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(mockCompleteQuiz).not.toHaveBeenCalled();
  });

  it('an attempt unlocked after the close time keeps working', async () => {
    const closeAt = Date.now() - 60_000;
    hookState.session = buildSession({ closeAt });
    hookState.myResponse = buildResponse({
      unlocked: true,
      unlockedAt: closeAt + 30_000,
    });
    render(<QuizStudentApp />);
    expect(await screen.findByText('Attempt Unlocked')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(mockCompleteQuiz).not.toHaveBeenCalled();
  });

  it('an attempt unlocked before the close time still submits at the close', async () => {
    const closeAt = Date.now() - 1000;
    hookState.session = buildSession({ closeAt });
    hookState.myResponse = buildResponse({
      unlocked: true,
      unlockedAt: closeAt - 60_000,
    });
    render(<QuizStudentApp />);
    await waitFor(() => expect(mockCompleteQuiz).toHaveBeenCalled());
  });

  it('a Let in pass past the close keeps the attempt open', async () => {
    const closeAt = Date.now() - 60_000;
    hookState.session = buildSession({
      closeAt,
      studentAccess: { 'sso-uid-1': Date.now() + 30 * 60_000 },
    });
    hookState.myResponse = buildResponse();
    render(<QuizStudentApp />);
    await new Promise((r) => setTimeout(r, 50));
    expect(mockCompleteQuiz).not.toHaveBeenCalled();
  });

  it('an unlocked attempt still submits on the next exit', async () => {
    hookState.myResponse = buildResponse({ unlocked: true });
    mockReportTabSwitch.mockResolvedValue(1);
    render(<QuizStudentApp />);
    expect(await screen.findByText('Attempt Unlocked')).toBeInTheDocument();

    await act(async () => {
      await trackerArgs.current?.onLeave();
    });
    await waitFor(() => expect(mockCompleteQuiz).toHaveBeenCalled());
  });
});
