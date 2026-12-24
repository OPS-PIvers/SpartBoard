import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { signInAnonymously } from 'firebase/auth';
import { QuizPasswordRequiredError } from '@/utils/quizPasswords';

const { mockAuth, mockJoinQuizSession, mockLookupSession } = vi.hoisted(() => {
  type MockUser = {
    uid: string;
    isAnonymous: boolean;
    getIdTokenResult: () => Promise<{ claims: Record<string, unknown> }>;
  };
  return {
    mockAuth: {
      onAuthStateChanged: vi.fn(),
      signInWithPopup: vi.fn(),
      signOut: vi.fn(),
      authStateReady: vi.fn().mockResolvedValue(undefined),
      currentUser: null as MockUser | null,
    },
    mockJoinQuizSession: vi.fn(),
    mockLookupSession: vi.fn(),
  };
});

vi.mock('@/hooks/useStudentAssignmentPointer', () => ({
  useStudentAssignmentPointer: () => null,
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

vi.mock('@/hooks/useQuizSession', () => {
  class MockSessionEndedError extends Error {
    constructor() {
      super('This quiz session has already ended.');
      this.name = 'SessionEndedError';
    }
  }
  class MockAttemptLimitReachedError extends Error {
    constructor() {
      super('Attempt limit reached.');
      this.name = 'AttemptLimitReachedError';
    }
  }
  return {
    useQuizSessionStudent: () => ({
      session: null,
      myResponse: null,
      loading: false,
      error: null,
      sessionIdRef: { current: null },
      lookupSession: mockLookupSession,
      joinQuizSession: mockJoinQuizSession,
      subscribeForReview: vi.fn(),
      submitAnswer: vi.fn(),
      completeQuiz: vi.fn(),
      reportTabSwitch: vi.fn(),
      setServedQuestionIds: vi.fn(),
      warningCount: 0,
    }),
    normalizeAnswer: (s: string) => s,
    SessionEndedError: MockSessionEndedError,
    AttemptLimitReachedError: MockAttemptLimitReachedError,
  };
});

import { QuizStudentApp } from '@/components/quiz/QuizStudentApp';

function mintUser(opts: {
  uid: string;
  isAnonymous: boolean;
  studentRole: boolean;
}): {
  uid: string;
  isAnonymous: boolean;
  getIdTokenResult: () => Promise<{ claims: Record<string, unknown> }>;
} {
  return {
    uid: opts.uid,
    isAnonymous: opts.isAnonymous,
    getIdTokenResult: () =>
      Promise.resolve({ claims: { studentRole: opts.studentRole } }),
  };
}

function setSearch(search: string): void {
  window.history.replaceState({}, '', `/quiz${search}`);
}

describe('QuizStudentApp — SSO studentRole auto-join', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockJoinQuizSession.mockReset();
    mockLookupSession.mockReset();
    mockJoinQuizSession.mockResolvedValue('session-1');
    mockAuth.authStateReady.mockReset().mockResolvedValue(undefined);
    mockAuth.currentUser = null;
    setSearch('');
  });

  it('waits for authStateReady before signing in anonymously — preserves SSO user that hydrates from IndexedDB after mount', async () => {
    mockAuth.currentUser = null;
    mockAuth.authStateReady.mockReset().mockImplementation(() => {
      mockAuth.currentUser = mintUser({
        uid: 'sso-uid-hydrated',
        isAnonymous: false,
        studentRole: true,
      });
      return Promise.resolve();
    });
    setSearch('?code=ABC123');

    render(<QuizStudentApp />);

    await waitFor(() => {
      expect(mockJoinQuizSession).toHaveBeenCalledWith(
        'ABC123',
        undefined,
        undefined,
        undefined
      );
    });

    expect(vi.mocked(signInAnonymously)).not.toHaveBeenCalled();
    expect(screen.queryByText(/Join Quiz/i)).not.toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Join Quiz · SpartBoard'));
  });

  it('treats authStateReady rejection as a hard auth failure — does NOT silently demote to anonymous', async () => {
    mockAuth.currentUser = null;
    mockAuth.authStateReady
      .mockReset()
      .mockRejectedValue(new Error('IndexedDB blocked'));

    setSearch('?code=ABC123');

    render(<QuizStudentApp />);

    expect(await screen.findByText(/Unable to connect/i)).toBeInTheDocument();

    expect(vi.mocked(signInAnonymously)).not.toHaveBeenCalled();
    expect(mockJoinQuizSession).not.toHaveBeenCalled();
  });

  it('auto-joins on mount with (urlCode, undefined, undefined) and never shows the period picker', async () => {
    mockAuth.currentUser = mintUser({
      uid: 'sso-uid-1',
      isAnonymous: false,
      studentRole: true,
    });
    setSearch('?code=ABC123');

    render(<QuizStudentApp />);

    await waitFor(() => {
      expect(mockJoinQuizSession).toHaveBeenCalledWith(
        'ABC123',
        undefined,
        undefined,
        undefined
      );
    });

    expect(screen.queryByText(/Select Your Class/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Which class period/i)).not.toBeInTheDocument();

    expect(mockLookupSession).toHaveBeenCalledWith('ABC123', undefined);
  });

  it("joins only the Schoology link teacher's session when the launch names one", async () => {
    mockAuth.currentUser = mintUser({
      uid: 'sso-uid-1',
      isAnonymous: false,
      studentRole: true,
    });
    setSearch('?code=ABC123&teacher=t-1');

    render(<QuizStudentApp />);

    await waitFor(() => {
      expect(mockJoinQuizSession).toHaveBeenCalledWith(
        'ABC123',
        undefined,
        undefined,
        't-1'
      );
    });
    expect(mockLookupSession).toHaveBeenCalledWith('ABC123', 't-1');
  });

  it('does not auto-join when the user is anonymous (anon PIN flow renders the join form instead)', async () => {
    mockAuth.currentUser = mintUser({
      uid: 'anon-uid-1',
      isAnonymous: true,
      studentRole: false,
    });
    setSearch('?code=ABC123');

    render(<QuizStudentApp />);

    expect(await screen.findByText(/Join Quiz/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Quiz Code/i)).toBeInTheDocument();

    expect(mockJoinQuizSession).not.toHaveBeenCalled();
  });

  it('opens a view-only link for an anonymous visitor without asking for a PIN', async () => {
    mockAuth.currentUser = mintUser({
      uid: 'anon-uid-1',
      isAnonymous: true,
      studentRole: false,
    });
    mockLookupSession.mockResolvedValue({
      periodNames: [],
      classIds: [],
      sessionId: 'session-1',
      anonymousJoinBlocked: false,
      staffAudience: false,
      viewOnly: true,
    });
    setSearch('?code=ABC123');

    render(<QuizStudentApp />);

    await waitFor(() => {
      expect(mockJoinQuizSession).toHaveBeenCalledWith(
        'ABC123',
        undefined,
        undefined,
        undefined
      );
    });
    expect(mockJoinQuizSession).toHaveBeenCalledTimes(1);
    expect(screen.queryByPlaceholderText(/PIN/i)).not.toBeInTheDocument();
  });

  it.each([
    [
      'shows the PIN card when the view-only join fails',
      new Error('No active quiz found with that code.'),
      () => screen.findByPlaceholderText(/PIN/i),
    ],
    [
      'shows the password screen when the view-only quiz has a password',
      new QuizPasswordRequiredError('session-1'),
      () =>
        waitFor(() => {
          const field = document.querySelector(
            '[data-tour="student.quiz.password"]'
          );
          if (!field) throw new Error('no password field');
          return field;
        }),
    ],
  ])('%s', async (_name, failure, find) => {
    mockAuth.currentUser = mintUser({
      uid: 'anon-uid-1',
      isAnonymous: true,
      studentRole: false,
    });
    mockLookupSession.mockResolvedValue({
      periodNames: [],
      classIds: [],
      sessionId: 'session-1',
      anonymousJoinBlocked: false,
      staffAudience: false,
      viewOnly: true,
    });
    mockJoinQuizSession.mockRejectedValue(failure);
    setSearch('?code=ABC123');

    render(<QuizStudentApp />);

    expect(await find()).toBeTruthy();
    expect(mockJoinQuizSession).toHaveBeenCalledTimes(1);
  });

  it('still asks an anonymous visitor for a PIN on a graded quiz link', async () => {
    mockAuth.currentUser = mintUser({
      uid: 'anon-uid-1',
      isAnonymous: true,
      studentRole: false,
    });
    mockLookupSession.mockResolvedValue({
      periodNames: [],
      classIds: [],
      sessionId: 'session-1',
      anonymousJoinBlocked: false,
      staffAudience: false,
      viewOnly: false,
    });
    setSearch('?code=ABC123');

    render(<QuizStudentApp />);

    expect(await screen.findByPlaceholderText(/PIN/i)).toBeInTheDocument();
    expect(mockJoinQuizSession).not.toHaveBeenCalled();
  });

  it('does not auto-join when isStudentRole is false even if a code is in the URL', async () => {
    mockAuth.currentUser = mintUser({
      uid: 'teacher-uid-1',
      isAnonymous: false,
      studentRole: false,
    });
    setSearch('?code=ABC123');

    render(<QuizStudentApp />);

    expect(await screen.findByText(/Join Quiz/i)).toBeInTheDocument();
    expect(mockJoinQuizSession).not.toHaveBeenCalled();
  });

  it('does not auto-join when the URL is missing the ?code param', async () => {
    mockAuth.currentUser = mintUser({
      uid: 'sso-uid-2',
      isAnonymous: false,
      studentRole: true,
    });
    setSearch('');

    render(<QuizStudentApp />);

    expect(await screen.findByText(/Joining quiz…/i)).toBeInTheDocument();

    expect(mockJoinQuizSession).not.toHaveBeenCalled();
  });

  it('fires exactly once under StrictMode (ssoAutoJoinStartedRef guard)', async () => {
    mockAuth.currentUser = mintUser({
      uid: 'sso-uid-3',
      isAnonymous: false,
      studentRole: true,
    });
    setSearch('?code=ABC123');

    render(
      <StrictMode>
        <QuizStudentApp />
      </StrictMode>
    );

    await waitFor(() => {
      expect(mockJoinQuizSession).toHaveBeenCalledTimes(1);
    });

    await new Promise((r) => setTimeout(r, 50));
    expect(mockJoinQuizSession).toHaveBeenCalledTimes(1);
  });

  it('surfaces an error message in the UI when joinQuizSession rejects', async () => {
    mockAuth.currentUser = mintUser({
      uid: 'sso-uid-4',
      isAnonymous: false,
      studentRole: true,
    });
    setSearch('?code=ABC123');

    mockJoinQuizSession.mockRejectedValueOnce(
      new Error('Backend unavailable.')
    );

    render(<QuizStudentApp />);

    expect(
      await screen.findByText(/Backend unavailable\./i)
    ).toBeInTheDocument();

    expect(screen.queryByText(/Joining quiz…/i)).not.toBeInTheDocument();
  });

  it('preview-mode short-circuits to a static lobby — no signInAnonymously, no auto-join, banner visible', async () => {
    mockAuth.currentUser = mintUser({
      uid: 'teacher-uid-preview',
      isAnonymous: false,
      studentRole: false,
    });
    setSearch('?code=ABC123&preview=1');

    render(<QuizStudentApp />);

    expect(await screen.findByText(/Teacher preview/i)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /Join Quiz/i })
    ).toBeInTheDocument();

    expect(vi.mocked(signInAnonymously)).not.toHaveBeenCalled();
    expect(mockJoinQuizSession).not.toHaveBeenCalled();
    expect(mockLookupSession).not.toHaveBeenCalled();

    expect(window.location.search).toBe('?code=ABC123');
  });

  it('uses a generic fallback message when the rejected value is not an Error', async () => {
    mockAuth.currentUser = mintUser({
      uid: 'sso-uid-5',
      isAnonymous: false,
      studentRole: true,
    });
    setSearch('?code=ABC123');

    mockJoinQuizSession.mockRejectedValueOnce('not-an-error-object');

    render(<QuizStudentApp />);

    expect(
      await screen.findByText(/We couldn't load your quiz/i)
    ).toBeInTheDocument();
  });
});
