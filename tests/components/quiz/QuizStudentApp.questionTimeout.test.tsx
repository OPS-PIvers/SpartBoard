/**
 * A per-question timer running out submits what the student picked, and on
 * the last question also turns the quiz in, same as pressing Submit.
 * wiring; the range arithmetic itself is covered in `utils/wordLimit.test.ts`.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { QuizSession, QuizResponse, QuizPublicQuestion } from '@/types';

const {
  mockAuth,
  mockJoinQuizSession,
  mockLookupSession,
  mockSubmitAnswer,
  mockCompleteQuiz,
  hookState,
  registerRefresher,
} = vi.hoisted(() => {
  type MockUser = {
    uid: string;
    isAnonymous: boolean;
    getIdTokenResult: () => Promise<{ claims: Record<string, unknown> }>;
  };
  type Refresher = () => void;
  const refreshers = new Set<Refresher>();
  const state: {
    session: import('@/types').QuizSession | null;
    myResponse: import('@/types').QuizResponse | null;
    raceMode: boolean;
  } = {
    session: null,
    myResponse: null,
    raceMode: false,
  };
  return {
    mockAuth: {
      onAuthStateChanged: vi.fn(),
      signInWithPopup: vi.fn(),
      signOut: vi.fn(),
      // QuizStudentApp awaits this before checking `currentUser` to avoid
      // racing Firebase Auth's IndexedDB hydration. Tests control
      // `currentUser` synchronously, so resolving immediately is correct.
      authStateReady: vi.fn().mockResolvedValue(undefined),
      currentUser: null as MockUser | null,
    },
    mockJoinQuizSession: vi.fn(),
    mockLookupSession: vi.fn(),
    mockSubmitAnswer: vi.fn(),
    mockCompleteQuiz: vi.fn(),
    hookState: state,
    registerRefresher: (fn: Refresher) => {
      refreshers.add(fn);
      return () => {
        refreshers.delete(fn);
      };
    },
  };
});

// M17 C3 — no per-student pointer in these tests (untargeted assignment).
vi.mock('@/hooks/useQuizRecordingNoticeSettings', () => ({
  useQuizRecordingNoticeSettings: () => ({
    settings: { enabled: true },
    loaded: true,
  }),
}));

// The pre-quiz mic check has its own suite; these tests start past it.
vi.mock('@/components/quiz/recording/MicrophoneGate', async () => {
  const { useEffect } = await import('react');
  return {
    MicrophoneGate: ({ onReady }: { onReady: () => void }) => {
      useEffect(onReady, [onReady]);
      return null;
    },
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

// Stateful hook mock. Each call subscribes via `registerRefresher` so tests
// can force a re-render after mutating `hookState.myResponse` — that's how we
// simulate the SSO listener firing synchronously inside `submitAnswer`.
vi.mock('@/hooks/useQuizSession', () => ({
  useQuizSessionStudent: () => {
    const [, setTick] = React.useState(0);
    React.useEffect(() => {
      const unsub = registerRefresher(() => setTick((n) => n + 1));
      return unsub;
    }, []);
    return {
      session: hookState.session,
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
    };
  },
  normalizeAnswer: (s: string) => s,
}));

import { QuizStudentApp } from '@/components/quiz/QuizStudentApp';
import { registerActiveTake } from '@/components/quiz/recording/activeTake';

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

function buildSession(question: QuizPublicQuestion): QuizSession {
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
    totalQuestions: 1,
    publicQuestions: [question],
  };
}

function buildResponse(answer: string): QuizResponse {
  return {
    studentUid: 'sso-uid-1',
    joinedAt: Date.now(),
    status: 'in-progress',
    answers: [
      { questionId: 'q1', answer, answeredAt: Date.now(), status: 'draft' },
    ],
    score: null,
    submittedAt: null,
    completedAttempts: 0,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  hookState.raceMode = false;
  mockAuth.currentUser = mintUser({
    uid: 'sso-uid-1',
    isAnonymous: false,
    studentRole: true,
  });
  mockJoinQuizSession.mockResolvedValue('session-1');
  mockSubmitAnswer.mockResolvedValue(undefined);
  mockCompleteQuiz.mockResolvedValue(undefined);
  setSearch('?code=ABC123');
});

const mcQuestion = (id: string, text: string): QuizPublicQuestion => ({
  id,
  type: 'MC',
  text,
  timeLimit: 1,
  choices: ['Alpha', 'Beta'],
});

const startQuiz = (questions: QuizPublicQuestion[]) => {
  hookState.session = {
    ...buildSession(questions[0]),
    totalQuestions: questions.length,
    publicQuestions: questions,
  };
  hookState.myResponse = { ...buildResponse(''), answers: [] };
};

describe('QuizStudentApp — question timer runs out', () => {
  it('submits the picked answer and turns the quiz in on the last question', async () => {
    startQuiz([mcQuestion('q1', 'Pick one')]);
    render(<QuizStudentApp />);
    await screen.findByText(/Pick one/i);
    fireEvent.click(screen.getByRole('button', { name: /Beta/ }));

    await waitFor(() => expect(mockCompleteQuiz).toHaveBeenCalledTimes(1), {
      timeout: 4000,
    });
    expect(mockSubmitAnswer).toHaveBeenCalledWith('q1', 'Beta', 0, {
      timedOut: true,
    });
  }, 10000);

  it('does not turn the quiz in when time runs out before the last question', async () => {
    startQuiz([mcQuestion('q1', 'Pick one'), mcQuestion('q2', 'Pick two')]);
    render(<QuizStudentApp />);
    await screen.findByText(/Pick one/i);
    fireEvent.click(screen.getByRole('button', { name: /Beta/ }));

    await waitFor(
      () =>
        expect(mockSubmitAnswer).toHaveBeenCalledWith('q1', 'Beta', 0, {
          timedOut: true,
        }),
      { timeout: 4000 }
    );
    expect(mockCompleteQuiz).not.toHaveBeenCalled();
  }, 10000);

  it('turns the quiz in when the timer ends even with an earlier recording slot open', async () => {
    const recordingQ: QuizPublicQuestion = {
      id: 'q0',
      type: 'free-response',
      text: 'Say it out loud',
      timeLimit: 0,
      recording: {
        prepSeconds: 30,
        limitSeconds: 60,
        prepExpiry: 'armed',
        takeLimit: null,
      },
    };
    const questions = [recordingQ, mcQuestion('q1', 'Pick one')];
    hookState.session = {
      ...buildSession(recordingQ),
      totalQuestions: questions.length,
      publicQuestions: questions,
      mediaResponseEnabled: true,
    };
    hookState.myResponse = {
      ...buildResponse(''),
      answers: [],
      recordingNoticeAckedAt: 1700000000000,
    };
    const order: string[] = [];
    mockCompleteQuiz.mockImplementation(() => {
      order.push('complete');
      return Promise.resolve();
    });
    render(<QuizStudentApp />);
    fireEvent.click(await screen.findByRole('button', { name: /^Next$/ }));
    await screen.findByText(/Pick one/i);
    const unregister = registerActiveTake({
      commitNow: () => {
        order.push('commit');
        return Promise.resolve();
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /Beta/ }));

    await waitFor(() => expect(mockCompleteQuiz).toHaveBeenCalledTimes(1), {
      timeout: 4000,
    });
    unregister();
    expect(order).toEqual(['commit', 'complete']);
    expect(mockSubmitAnswer).toHaveBeenCalledWith('q1', 'Beta', 0, {
      timedOut: true,
    });
  }, 10000);

  it('shows a retry banner instead of failing silently when the timed-out save rejects', async () => {
    mockSubmitAnswer.mockImplementation(
      (_q: string, _a: string, _b?: number, opts?: { isDraft?: boolean }) =>
        opts?.isDraft ? Promise.resolve() : Promise.reject(new Error('offline'))
    );
    const consoleSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    startQuiz([mcQuestion('q1', 'Pick one')]);
    render(<QuizStudentApp />);
    await screen.findByText(/Pick one/i);
    fireEvent.click(screen.getByRole('button', { name: /Beta/ }));

    expect(
      await screen.findByText(
        /Couldn't save your answer/i,
        {},
        { timeout: 4000 }
      )
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry Submit/i })).toBeEnabled();
    // A reload must retry the save, not come up locked with nothing saved.
    expect(
      window.sessionStorage.getItem('sb_quiz_question_timer:session-1::0:q1')
    ).toBe('1');
    expect(screen.queryByText('Quiz complete!')).not.toBeInTheDocument();
    expect(mockCompleteQuiz).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  }, 10000);

  it('keeps NEXT QUESTION when a blank mid-quiz timeout fails to save', async () => {
    mockSubmitAnswer.mockImplementation(
      (_q: string, _a: string, _b?: number, opts?: { isDraft?: boolean }) =>
        opts?.isDraft ? Promise.resolve() : Promise.reject(new Error('offline'))
    );
    const consoleSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    startQuiz([mcQuestion('q1', 'Pick one'), mcQuestion('q2', 'Pick two')]);
    render(<QuizStudentApp />);
    await screen.findByText(/Pick one/i);

    expect(
      await screen.findByRole(
        'button',
        { name: /NEXT QUESTION/ },
        { timeout: 4000 }
      )
    ).toBeEnabled();
    await waitFor(() =>
      expect(consoleSpy).toHaveBeenCalledWith(
        '[QuizStudentApp] auto-submit failed:',
        expect.any(Error)
      )
    );
    expect(screen.getByRole('button', { name: /NEXT QUESTION/ })).toBeEnabled();
    expect(
      screen.queryByText(/Couldn't save your answer/i)
    ).not.toBeInTheDocument();
    consoleSpy.mockRestore();
  }, 10000);
});

describe('QuizStudentApp — question timer locks the answer', () => {
  const untimed = (id: string, text: string): QuizPublicQuestion => ({
    ...mcQuestion(id, text),
    timeLimit: 0,
  });

  it('moves to the next question once time runs out', async () => {
    startQuiz([mcQuestion('q1', 'Pick one'), untimed('q2', 'Pick two')]);
    render(<QuizStudentApp />);
    await screen.findByText(/Pick one/i);
    fireEvent.click(screen.getByRole('button', { name: /Beta/ }));

    await screen.findByText(/Pick two/i, {}, { timeout: 4000 });
    expect(mockSubmitAnswer).toHaveBeenCalledWith('q1', 'Beta', 0, {
      timedOut: true,
    });
    // Spent only once the timed-out answer is saved.
    expect(
      window.sessionStorage.getItem('sb_quiz_question_timer:session-1::0:q1')
    ).toBe('0');
  }, 10000);

  it('shows a timed-out question read-only with the pick on a revisit', async () => {
    startQuiz([mcQuestion('q1', 'Pick one'), untimed('q2', 'Pick two')]);
    hookState.myResponse = {
      ...buildResponse(''),
      answers: [
        {
          questionId: 'q1',
          answer: 'Beta',
          answeredAt: Date.now(),
          timedOut: true,
        },
      ],
    };
    render(<QuizStudentApp />);
    await screen.findByText(/Pick one/i);

    expect(screen.getByRole('button', { name: /Alpha/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Beta/ })).toBeDisabled();
    expect(screen.getByText('Time is up')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /NEXT QUESTION/ }));
    await screen.findByText(/Pick two/i);
    expect(mockSubmitAnswer).not.toHaveBeenCalled();
  }, 10000);

  it('lets a student answer a timed question an older timeout left blank', async () => {
    startQuiz([mcQuestion('q1', 'Pick one'), untimed('q2', 'Pick two')]);
    hookState.myResponse = {
      ...buildResponse(''),
      answers: [{ questionId: 'q1', answer: '', answeredAt: Date.now() }],
    };
    render(<QuizStudentApp />);
    await screen.findByText(/Pick one/i);

    expect(screen.getByRole('button', { name: /Alpha/ })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: /Beta/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Next/i }));
    await waitFor(() =>
      expect(mockSubmitAnswer).toHaveBeenCalledWith(
        'q1',
        'Beta',
        undefined,
        undefined
      )
    );
  }, 10000);

  it("ignores another student's spent countdown in the same tab", async () => {
    window.sessionStorage.setItem(
      'sb_quiz_question_timer:session-1:other-student:0:q1',
      '0'
    );
    startQuiz([
      { ...mcQuestion('q1', 'Pick one'), timeLimit: 60 },
      untimed('q2', 'Pick two'),
    ]);
    render(<QuizStudentApp />);
    await screen.findByText(/Pick one/i);

    expect(screen.getByRole('timer')).toHaveTextContent('60s');
    expect(screen.getByRole('button', { name: /Alpha/ })).toBeEnabled();
  }, 10000);

  it('resumes the countdown where this tab left it', async () => {
    window.sessionStorage.setItem(
      'sb_quiz_question_timer:session-1::0:q1',
      '7'
    );
    startQuiz([
      { ...mcQuestion('q1', 'Pick one'), timeLimit: 60 },
      untimed('q2', 'Pick two'),
    ]);
    render(<QuizStudentApp />);
    await screen.findByText(/Pick one/i);

    expect(screen.getByRole('timer')).toHaveTextContent('7s');
  }, 10000);
});

describe('QuizStudentApp — question timer with the review step', () => {
  const withReview = (questions: QuizPublicQuestion[]) => {
    startQuiz(questions);
    hookState.session = {
      ...(hookState.session as QuizSession),
      reviewStep: true,
    };
    // Echo each save onto the response, as the live listener would.
    mockSubmitAnswer.mockImplementation(
      (questionId: string, answer: string) => {
        const prev = hookState.myResponse as QuizResponse;
        hookState.myResponse = {
          ...prev,
          answers: [
            ...prev.answers.filter((a) => a.questionId !== questionId),
            { questionId, answer, answeredAt: Date.now() },
          ],
        };
        return Promise.resolve();
      }
    );
  };

  it('opens the review screen instead of turning the quiz in on the last question', async () => {
    withReview([mcQuestion('q1', 'Pick one')]);
    render(<QuizStudentApp />);
    await screen.findByText(/Pick one/i);
    fireEvent.click(screen.getByRole('button', { name: /Beta/ }));

    expect(
      await screen.findByRole(
        'heading',
        { name: /Review before you submit/i },
        { timeout: 4000 }
      )
    ).toBeInTheDocument();
    expect(mockSubmitAnswer).toHaveBeenCalledWith('q1', 'Beta', 0, {
      timedOut: true,
    });
    expect(mockCompleteQuiz).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /SUBMIT QUIZ/i }));
    await waitFor(() => expect(mockCompleteQuiz).toHaveBeenCalledTimes(1));
  }, 10000);

  it('sends a timed-out question reached from the review screen back to it', async () => {
    const untimed: QuizPublicQuestion = {
      ...mcQuestion('q2', 'Pick two'),
      timeLimit: 0,
    };
    withReview([mcQuestion('q1', 'Pick one'), untimed]);
    render(<QuizStudentApp />);
    await screen.findByText(/Pick one/i);
    fireEvent.click(screen.getByRole('button', { name: /Beta/ }));

    // The mid-quiz timeout keeps its usual NEXT QUESTION before any review visit.
    fireEvent.click(
      await screen.findByRole(
        'button',
        { name: /NEXT QUESTION/ },
        { timeout: 4000 }
      )
    );
    await screen.findByText(/Pick two/i);
    fireEvent.click(screen.getByRole('button', { name: /Beta/ }));
    fireEvent.click(screen.getByRole('button', { name: /^REVIEW/ }));
    fireEvent.click(
      await screen.findByRole('button', { name: /^Question 1,/ })
    );
    await screen.findByText(/Pick one/i);

    fireEvent.click(
      await screen.findByRole('button', { name: /^REVIEW/ }, { timeout: 4000 })
    );
    expect(
      await screen.findByRole('heading', { name: /Review before you submit/i })
    ).toBeInTheDocument();
    // The question view is gone; the review list still names each question.
    expect(
      screen.queryByRole('button', { name: /Beta/ })
    ).not.toBeInTheDocument();
    expect(mockCompleteQuiz).not.toHaveBeenCalled();
  }, 15000);
});
