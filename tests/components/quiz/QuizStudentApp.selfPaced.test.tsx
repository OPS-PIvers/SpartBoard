import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import type { QuizSession, QuizResponse, QuizPublicQuestion } from '@/types';
import i18n from '@/i18n';
import es from '@/locales/es.json';

const {
  mockAuth,
  mockJoinQuizSession,
  mockLookupSession,
  mockSubmitAnswer,
  mockCompleteQuiz,
  mockShowConfirm,
  hookState,
  registerRefresher,
  triggerRefresh,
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
      authStateReady: vi.fn().mockResolvedValue(undefined),
      currentUser: null as MockUser | null,
    },
    mockJoinQuizSession: vi.fn(),
    mockLookupSession: vi.fn(),
    mockSubmitAnswer: vi.fn(),
    mockCompleteQuiz: vi.fn(),
    mockShowConfirm: vi.fn(),
    hookState: state,
    registerRefresher: (fn: Refresher) => {
      refreshers.add(fn);
      return () => {
        refreshers.delete(fn);
      };
    },
    triggerRefresh: () => {
      refreshers.forEach((fn) => fn());
    },
  };
});

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showAlert: vi.fn().mockResolvedValue(undefined),
    showConfirm: mockShowConfirm,
    showPrompt: vi.fn().mockResolvedValue(null),
  }),
}));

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
import { reviewStateKey } from '@/utils/quizReviewMarksStore';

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

const QUESTIONS: QuizPublicQuestion[] = [
  {
    id: 'q1',
    type: 'MC',
    text: 'What is 2 + 2?',
    timeLimit: 0,
    choices: ['3', '4', '5', '22'],
  },
  {
    id: 'q2',
    type: 'MC',
    text: 'Capital of France?',
    timeLimit: 0,
    choices: ['London', 'Paris', 'Berlin', 'Madrid'],
  },
  {
    id: 'q3',
    type: 'MC',
    text: 'Color of the sky?',
    timeLimit: 0,
    choices: ['Green', 'Red', 'Blue', 'Yellow'],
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

function appendAnswer(questionId: string, answer: string): void {
  const prev = hookState.myResponse?.answers ?? [];
  hookState.myResponse = {
    ...(hookState.myResponse ?? buildResponse()),
    answers: [
      ...prev.filter((a) => a.questionId !== questionId),
      { questionId, answer, answeredAt: Date.now() },
    ],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  mockShowConfirm.mockResolvedValue(true);
  hookState.session = buildSession();
  hookState.myResponse = buildResponse();
  hookState.raceMode = false;
  mockAuth.currentUser = mintUser({
    uid: 'sso-uid-1',
    isAnonymous: false,
    studentRole: true,
  });
  mockJoinQuizSession.mockResolvedValue('session-1');

  mockSubmitAnswer.mockImplementation(
    async (questionId: string, answer: string) => {
      if (hookState.raceMode) {
        appendAnswer(questionId, answer);
        triggerRefresh();
        await new Promise((resolve) => setTimeout(resolve, 0));
      } else {
        appendAnswer(questionId, answer);
        triggerRefresh();
      }
    }
  );
  mockCompleteQuiz.mockImplementation(() => {
    if (hookState.myResponse) {
      hookState.myResponse = {
        ...hookState.myResponse,
        status: 'completed',
        submittedAt: Date.now(),
      };
      triggerRefresh();
    }
    return Promise.resolve();
  });

  setSearch('?code=ABC123');
});

describe('QuizStudentApp — self-paced flow', () => {
  it('advances to the next question on a single NEXT click (SSO listener-fast race)', async () => {
    const user = userEvent.setup();
    hookState.raceMode = true;

    render(<QuizStudentApp />);

    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '4' }));
    const nextBtn = screen.getByRole('button', { name: /^NEXT/i });
    await user.click(nextBtn);

    await waitFor(() => {
      expect(screen.getByText(/Capital of France/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/What is 2 \+ 2/i)).not.toBeInTheDocument();

    expect(mockSubmitAnswer).toHaveBeenCalledTimes(1);
    expect(mockSubmitAnswer).toHaveBeenCalledWith(
      'q1',
      '4',
      undefined,
      undefined
    );
  });

  it('jumps to any question from the question list and forward arrow', async () => {
    const user = userEvent.setup();
    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Question 1 of 3/i }));
    await user.click(
      await screen.findByRole('menuitem', { name: /Question 3/ })
    );
    expect(await screen.findByText(/Color of the sky/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Go to the next question' })
    ).toBeDisabled();

    await user.click(
      screen.getByRole('button', { name: /Previous question/i })
    );
    expect(await screen.findByText(/Capital of France/i)).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Go to the next question' })
    );
    expect(await screen.findByText(/Color of the sky/i)).toBeInTheDocument();
    expect(mockSubmitAnswer).not.toHaveBeenCalled();
  });

  it('shows a back button when self-paced and not on the first question', async () => {
    const user = userEvent.setup();
    render(<QuizStudentApp />);

    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Previous question/i })
    ).toBeDisabled();

    await user.click(screen.getByRole('button', { name: '4' }));
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(await screen.findByText(/Capital of France/i)).toBeInTheDocument();

    expect(
      screen.getByRole('button', { name: /Previous question/i })
    ).toBeEnabled();
  });

  it('hydrates the saved MC answer when the student navigates back', async () => {
    const user = userEvent.setup();
    render(<QuizStudentApp />);

    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '4' }));
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(await screen.findByText(/Capital of France/i)).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /Previous question/i })
    );
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    const choice = screen.getByRole('button', { name: '4' });
    expect(choice.className).toContain('border-brand-blue-primary');
    expect(choice.className).not.toContain('border-emerald-500');
  });

  it('overwrites the saved answer when re-submitting from a revisit', async () => {
    const user = userEvent.setup();
    render(<QuizStudentApp />);

    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '4' }));
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(await screen.findByText(/Capital of France/i)).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: /Previous question/i })
    );
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '5' }));
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));

    expect(mockSubmitAnswer).toHaveBeenCalledTimes(2);
    expect(mockSubmitAnswer).toHaveBeenLastCalledWith(
      'q1',
      '5',
      undefined,
      undefined
    );
  });

  it('hydrates the saved answer when myResponse arrives after the initial mount (page refresh mid-quiz)', async () => {
    hookState.myResponse = buildResponse({ answers: [] });
    render(<QuizStudentApp />);

    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '4' }).className).not.toContain(
      'border-brand-blue-primary'
    );

    act(() => {
      appendAnswer('q1', '4');
      triggerRefresh();
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '4' }).className).toContain(
        'border-brand-blue-primary'
      );
    });

    const nextBtn = screen.getByRole('button', { name: /^NEXT/i });
    expect(nextBtn).not.toBeDisabled();
  });

  it('moves to the next question when the timer expires without an answer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      hookState.session = buildSession({
        publicQuestions: [
          { ...QUESTIONS[0], timeLimit: 5 },
          QUESTIONS[1],
          QUESTIONS[2],
        ],
      });

      render(<QuizStudentApp />);
      expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });

      expect(mockSubmitAnswer).toHaveBeenCalledWith('q1', '', 0, {
        timedOut: true,
      });
      expect(screen.getByText(/Capital of France/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserves partial Matching placements when the timer auto-submits', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({
        advanceTimers: vi.advanceTimersByTime,
      });
      const matching: QuizPublicQuestion = {
        id: 'qm-timer',
        type: 'Matching',
        text: 'Match the capitals',
        timeLimit: 5,
        matchingLeft: ['France', 'Germany'],
        matchingRight: ['Paris', 'Berlin'],
      };
      hookState.session = buildSession({
        publicQuestions: [matching, QUESTIONS[1]],
        totalQuestions: 2,
      });

      render(<QuizStudentApp />);
      expect(
        await screen.findByText(/Match the capitals/i)
      ).toBeInTheDocument();

      await user.click(
        screen.getByRole('button', { name: /Paris, in word bank/ })
      );
      await user.click(
        screen.getByRole('button', { name: /Drop zone for France/ })
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });

      expect(mockSubmitAnswer).toHaveBeenCalledWith(
        'qm-timer',
        'France:Paris|Germany:',
        0,
        { timedOut: true }
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserves partial Ordering placements when the timer auto-submits', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({
        advanceTimers: vi.advanceTimersByTime,
      });
      const ordering: QuizPublicQuestion = {
        id: 'qo-timer',
        type: 'Ordering',
        text: 'Put these in order',
        timeLimit: 5,
        orderingItems: ['First', 'Second', 'Third'],
      };
      hookState.session = buildSession({
        publicQuestions: [ordering, QUESTIONS[1]],
        totalQuestions: 2,
      });

      render(<QuizStudentApp />);
      expect(
        await screen.findByText(/Put these in order/i)
      ).toBeInTheDocument();

      await user.click(
        screen.getByRole('button', { name: /First, in word bank/ })
      );
      await user.click(
        screen.getByRole('button', { name: /Empty drop zone, position 1/ })
      );
      await user.click(
        screen.getByRole('button', { name: /Second, in word bank/ })
      );
      await user.click(
        screen.getByRole('button', { name: /Empty drop zone, position 2/ })
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });

      expect(mockSubmitAnswer).toHaveBeenCalledWith(
        'qo-timer',
        'First|Second|',
        0,
        { timedOut: true }
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['MC', 'MA'] as const)(
    'keeps each %s picture on its own option through the per-student shuffle',
    async (type) => {
      const six = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];
      hookState.session = buildSession({
        publicQuestions: [
          {
            id: 'q1',
            type,
            text: 'What is 2 + 2?',
            timeLimit: 0,
            choices: six,
            choiceImages: six.map((label) =>
              label === 'charlie' ? 'https://img/charlie' : ''
            ),
          },
        ],
      });
      hookState.myResponse = buildResponse({ studentUid: 'student-aaa' });
      render(<QuizStudentApp />);
      expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
      const pictured = document.querySelectorAll(
        'img[src="https://img/charlie"]'
      );
      expect(pictured).toHaveLength(1);
      expect(pictured[0].closest('button')?.textContent).toContain('charlie');
    }
  );

  it('renders MC choices in a per-student order so neighbours diverge', async () => {
    const six = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];
    const sixChoiceQ: QuizPublicQuestion = {
      id: 'q1',
      type: 'MC',
      text: 'What is 2 + 2?',
      timeLimit: 0,
      choices: six,
    };
    hookState.session = buildSession({ publicQuestions: [sixChoiceQ] });

    hookState.myResponse = buildResponse({ studentUid: 'student-aaa' });
    const { unmount } = render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    const orderA = six.map((label) =>
      screen.getAllByRole('button').findIndex((b) => b.textContent === label)
    );
    unmount();

    hookState.myResponse = buildResponse({ studentUid: 'student-bbb' });
    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    const orderB = six.map((label) =>
      screen.getAllByRole('button').findIndex((b) => b.textContent === label)
    );

    expect(orderA).not.toEqual(orderB);
    expect(orderA.slice().sort()).toEqual(orderB.slice().sort());
  });

  it('keeps a single student on the same MC order across back-navigation', async () => {
    const user = userEvent.setup();
    const six: QuizPublicQuestion[] = [
      {
        id: 'q1',
        type: 'MC',
        text: 'What is 2 + 2?',
        timeLimit: 0,
        choices: ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'],
      },
      QUESTIONS[1],
    ];
    hookState.session = buildSession({
      publicQuestions: six,
      totalQuestions: 2,
    });

    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    const beforeOrder = screen
      .getAllByRole('button')
      .filter((b) =>
        ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'].includes(
          b.textContent ?? ''
        )
      )
      .map((b) => b.textContent);

    await user.click(screen.getByRole('button', { name: 'alpha' }));
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(await screen.findByText(/Capital of France/i)).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: /Previous question/i })
    );
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    const afterOrder = screen
      .getAllByRole('button')
      .filter((b) =>
        ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'].includes(
          b.textContent ?? ''
        )
      )
      .map((b) => b.textContent);

    expect(afterOrder).toEqual(beforeOrder);
  });

  it('hydrates Matching placements from a saved answer on revisit', async () => {
    const user = userEvent.setup();
    const matching: QuizPublicQuestion = {
      id: 'qm',
      type: 'Matching',
      text: 'Match the capitals',
      timeLimit: 0,
      matchingLeft: ['France', 'Germany', 'Spain'],
      matchingRight: ['Paris', 'Berlin', 'Madrid'],
    };
    hookState.session = buildSession({
      publicQuestions: [matching, QUESTIONS[1]],
      totalQuestions: 2,
    });

    appendAnswer('qm', 'France:Paris|Germany:Berlin|Spain:Madrid');

    render(<QuizStudentApp />);
    expect(await screen.findByText(/Match the capitals/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(mockSubmitAnswer).toHaveBeenLastCalledWith(
      'qm',
      'France:Paris|Germany:Berlin|Spain:Madrid',
      undefined,
      undefined
    );
  });

  it('hydrates Ordering arrangement from a saved answer on revisit', async () => {
    const user = userEvent.setup();
    const ordering: QuizPublicQuestion = {
      id: 'qo',
      type: 'Ordering',
      text: 'Put these in order',
      timeLimit: 0,
      orderingItems: ['First', 'Second', 'Third', 'Fourth'],
    };
    hookState.session = buildSession({
      publicQuestions: [ordering, QUESTIONS[1]],
      totalQuestions: 2,
    });

    appendAnswer('qo', 'Fourth|Third|Second|First');

    render(<QuizStudentApp />);
    expect(await screen.findByText(/Put these in order/i)).toBeInTheDocument();

    const slotChips = screen
      .getAllByRole('button')
      .filter((b) =>
        ['First', 'Second', 'Third', 'Fourth'].includes(b.textContent ?? '')
      )
      .map((b) => b.textContent);
    expect(slotChips).toEqual(['Fourth', 'Third', 'Second', 'First']);

    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(mockSubmitAnswer).toHaveBeenLastCalledWith(
      'qo',
      'Fourth|Third|Second|First',
      undefined,
      undefined
    );
  });
});

describe('QuizStudentApp — one-list Ordering', () => {
  const ordering: QuizPublicQuestion = {
    id: 'qo',
    type: 'Ordering',
    text: 'Put these in order',
    timeLimit: 0,
    orderingItems: ['First', 'Second', 'Third'],
  };

  const openList = async () => {
    hookState.session = {
      ...buildSession({
        publicQuestions: [ordering, QUESTIONS[1]],
        totalQuestions: 2,
      }),
      orderingList: true,
    };
    render(<QuizStudentApp />);
    expect(await screen.findByText(/Put these in order/i)).toBeInTheDocument();
    return () =>
      screen
        .getAllByRole('listitem')
        .map((li) =>
          ['First', 'Second', 'Third'].find((w) => li.textContent?.includes(w))
        )
        .join('|');
  };

  it('leaves an untouched list unanswered, on screen and after Next', async () => {
    const user = userEvent.setup();
    await openList();
    expect(screen.queryByText('Word Bank')).not.toBeInTheDocument();
    await act(() => new Promise((r) => setTimeout(r, 900)));
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(await screen.findByText(/Capital of France/i)).toBeInTheDocument();
    expect(mockSubmitAnswer).not.toHaveBeenCalled();
  });

  it('answers with the order shown once the student keeps it', async () => {
    const user = userEvent.setup();
    const shown = await openList();
    const start = shown();
    const keep = () => screen.getByRole('button', { name: 'Keep this order' });
    expect(keep()).toHaveAttribute('aria-pressed', 'false');
    expect(keep()).toHaveClass('border-slate-300', 'bg-white');
    await user.click(keep());
    expect(keep()).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(mockSubmitAnswer).toHaveBeenLastCalledWith(
      'qo',
      start,
      undefined,
      undefined
    );
  });

  it('drops the kept state once an item is moved', async () => {
    const user = userEvent.setup();
    await openList();
    await user.click(screen.getByRole('button', { name: 'Keep this order' }));
    await user.click(
      screen.getByRole('button', { name: 'Move position 1 down' })
    );
    expect(
      screen.queryByRole('button', { name: 'Keep this order' })
    ).toBeNull();
  });

  it('saves and submits the order shown once an item was moved', async () => {
    const user = userEvent.setup();
    const shown = await openList();
    await user.click(
      screen.getByRole('button', { name: 'Move position 2 up' })
    );
    const moved = shown();
    await waitFor(
      () =>
        expect(mockSubmitAnswer).toHaveBeenCalledWith('qo', moved, undefined, {
          isDraft: true,
        }),
      { timeout: 3000 }
    );
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(mockSubmitAnswer).toHaveBeenLastCalledWith(
      'qo',
      moved,
      undefined,
      undefined
    );
  });

  it('restores a saved order and submits a move', async () => {
    const user = userEvent.setup();
    hookState.session = {
      ...buildSession({
        publicQuestions: [ordering, QUESTIONS[1]],
        totalQuestions: 2,
      }),
      orderingList: true,
    };
    appendAnswer('qo', 'Third|Second|First');

    render(<QuizStudentApp />);
    expect(await screen.findByText(/Put these in order/i)).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Move position 3 up' })
    );
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(mockSubmitAnswer).toHaveBeenLastCalledWith(
      'qo',
      'Third|First|Second',
      undefined,
      undefined
    );
  });
});

describe('QuizStudentApp — in-memory answer cache', () => {
  it('preserves the locally-selected MC option across Next → Back even when Firestore never echoes the submit', async () => {
    mockSubmitAnswer.mockImplementation(async () => {
      // No-op: don't update hookState, don't trigger refresh.
    });
    const user = userEvent.setup();

    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '4' }));
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(await screen.findByText(/Capital of France/i)).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /Previous question/i })
    );
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    const choice = screen.getByRole('button', { name: '4' });
    expect(choice.className).toContain('border-brand-blue-primary');
  });

  it('does not clobber a locally-selected option when a snapshot with empty answers fires after the click', async () => {
    const user = userEvent.setup();

    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '4' }));
    expect(screen.getByRole('button', { name: '4' }).className).toContain(
      'border-brand-blue-primary'
    );

    act(() => {
      hookState.myResponse = buildResponse({ answers: [] });
      triggerRefresh();
    });

    expect(screen.getByRole('button', { name: '4' }).className).toContain(
      'border-brand-blue-primary'
    );
  });

  it('does not write a stale seed over a newer snapshot value (untouched question)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mockSubmitAnswer.mockImplementation(async () => {
        // No-op: keep writes out of `myResponse` so we can assert exactly
        // what the autosave did (and didn't) attempt to persist.
      });
      hookState.myResponse = buildResponse({
        answers: [
          {
            questionId: 'q1',
            answer: '4',
            answeredAt: Date.now(),
            status: 'draft',
          },
        ],
      });

      render(<QuizStudentApp />);
      expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

      act(() => {
        hookState.myResponse = buildResponse({
          answers: [
            {
              questionId: 'q1',
              answer: '5',
              answeredAt: Date.now() + 1,
              status: 'draft',
            },
          ],
        });
        triggerRefresh();
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(800);
      });

      expect(screen.getByRole('button', { name: '5' }).className).toContain(
        'border-brand-blue-primary'
      );
      expect(mockSubmitAnswer).not.toHaveBeenCalledWith('q1', '4', undefined, {
        isDraft: true,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('back-nav to a saved Matching question keeps it seed-tracked (no stale draft write after a resync)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const matching: QuizPublicQuestion = {
        id: 'qm',
        type: 'Matching',
        text: 'Match the capitals',
        timeLimit: 0,
        matchingLeft: ['France', 'Germany'],
        matchingRight: ['Paris', 'Berlin'],
      };
      hookState.session = buildSession({
        publicQuestions: [QUESTIONS[0], matching],
        totalQuestions: 2,
      });
      hookState.myResponse = buildResponse({
        answers: [
          {
            questionId: 'qm',
            answer: 'France:Paris|Germany:Berlin',
            answeredAt: Date.now(),
            status: 'draft',
          },
        ],
      });

      render(<QuizStudentApp />);
      expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: '4' }));
      await user.click(screen.getByRole('button', { name: /^NEXT/i }));
      expect(
        await screen.findByText(/Match the capitals/i)
      ).toBeInTheDocument();

      await user.click(
        screen.getByRole('button', { name: /Previous question/i })
      );
      expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /^NEXT/i }));
      expect(
        await screen.findByText(/Match the capitals/i)
      ).toBeInTheDocument();

      act(() => {
        hookState.myResponse = buildResponse({
          answers: [
            { questionId: 'q1', answer: '4', answeredAt: Date.now() },
            {
              questionId: 'qm',
              answer: 'France:Paris|Germany:Madrid',
              answeredAt: Date.now() + 1,
              status: 'draft',
            },
          ],
        });
        triggerRefresh();
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(800);
      });

      expect(mockSubmitAnswer).not.toHaveBeenCalledWith(
        'qm',
        'France:Paris|Germany:Berlin',
        undefined,
        { isDraft: true }
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('QuizStudentApp — current-answer ref + submit gating', () => {
  it('auto-submits the cached MC selection on timeout (reads currentAnswerRef)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      hookState.session = buildSession({
        publicQuestions: [
          { ...QUESTIONS[0], timeLimit: 5 },
          QUESTIONS[1],
          QUESTIONS[2],
        ],
      });

      render(<QuizStudentApp />);
      expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: '4' }));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });

      expect(mockSubmitAnswer).toHaveBeenCalledWith('q1', '4', 0, {
        timedOut: true,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("flushes the current question's cached draft on visibilitychange→hidden (reads currentAnswerRef)", async () => {
    const user = userEvent.setup();
    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '4' }));

    try {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });

      await waitFor(() => {
        expect(mockSubmitAnswer).toHaveBeenCalledWith('q1', '4', undefined, {
          isDraft: true,
        });
      });
    } finally {
      Reflect.deleteProperty(document, 'visibilityState');
    }
  });

  it('never saves a choice the student changed back before leaving with the back arrow', async () => {
    const user = userEvent.setup();
    hookState.session = buildSession({
      publicQuestions: [
        QUESTIONS[0],
        { ...QUESTIONS[0], id: 'q1b', text: 'Now what is 1 + 3?' },
      ],
      totalQuestions: 2,
    });
    hookState.myResponse = buildResponse({
      answers: ['q1', 'q1b'].map((questionId) => ({
        questionId,
        answer: '4',
        answeredAt: Date.now(),
        status: 'draft' as const,
      })),
    });
    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(await screen.findByText(/Now what is 1 \+ 3/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '5' }));
    await user.click(screen.getByRole('button', { name: '4' }));
    await user.click(
      screen.getByRole('button', { name: /Previous question/i })
    );
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    expect(
      mockSubmitAnswer.mock.calls.filter(([, answer]) => answer === '5')
    ).toEqual([]);
  });

  it('skips an unanswered question on NEXT without saving anything', async () => {
    const user = userEvent.setup();
    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    const next = screen.getByRole('button', { name: /^NEXT/i });
    expect(next).toBeEnabled();
    await user.click(next);
    expect(await screen.findByText(/Capital of France/i)).toBeInTheDocument();
    expect(
      mockSubmitAnswer.mock.calls.some((c: unknown[]) => c[0] === 'q1')
    ).toBe(false);
  });
});

describe('QuizStudentApp — written blank-overwrite guard', () => {
  const ESSAY: QuizPublicQuestion = {
    id: 'qe',
    type: 'free-response',
    text: 'Describe your summer',
    timeLimit: 0,
  };

  it('advances a blank, unseeded essay WITHOUT writing a blank (self-paced)', async () => {
    const user = userEvent.setup();
    hookState.session = buildSession({
      publicQuestions: [ESSAY, QUESTIONS[1]],
      totalQuestions: 2,
    });

    render(<QuizStudentApp />);
    expect(
      await screen.findByText(/Describe your summer/i)
    ).toBeInTheDocument();
    await screen.findByRole('textbox', { name: /Your response/i });

    await user.click(screen.getByRole('button', { name: /^NEXT/i }));

    expect(await screen.findByText(/Capital of France/i)).toBeInTheDocument();
    expect(mockSubmitAnswer).not.toHaveBeenCalled();
  });

  it('disables teacher-paced essay Submit while the editor is unseeded', async () => {
    hookState.session = buildSession({
      sessionMode: 'teacher',
      publicQuestions: [ESSAY, QUESTIONS[1]],
      totalQuestions: 2,
    });

    render(<QuizStudentApp />);
    expect(
      await screen.findByText(/Describe your summer/i)
    ).toBeInTheDocument();
    await screen.findByRole('textbox', { name: /Your response/i });

    expect(
      screen.getByRole('button', { name: /Submit Response/i })
    ).toBeDisabled();
  });
});

describe('QuizStudentApp — cross out choices', () => {
  const crossOutToggleFor = (choice: string | RegExp) => {
    const row = screen.getByRole('button', { name: choice }).parentElement;
    if (!row) throw new Error('choice row not found');
    return within(row).getByRole('button', { name: /^Cross out choice/ });
  };

  beforeEach(() => {
    window.localStorage.clear();
  });

  it('shows no cross-out buttons unless the session allows it', async () => {
    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Cross out choice/i })
    ).not.toBeInTheDocument();
  });

  it('crosses out a choice without answering, and keeps it after a reload', async () => {
    const user = userEvent.setup();
    hookState.session = buildSession({ allowCrossOut: true });
    const { unmount } = render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    const toggle = crossOutToggleFor('3');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('button', { name: /^3\s*\(crossed out\)$/ })
    ).toBeInTheDocument();
    expect(mockSubmitAnswer).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^NEXT/i })).toBeEnabled();

    unmount();
    render(<QuizStudentApp />);
    expect(
      await screen.findByRole('button', { name: /^3\s*\(crossed out\)$/ })
    ).toBeInTheDocument();
  });

  it('brings a crossed-out choice back when the student picks it', async () => {
    const user = userEvent.setup();
    hookState.session = buildSession({ allowCrossOut: true });
    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    await user.click(crossOutToggleFor('4'));
    await user.click(
      screen.getByRole('button', { name: /^4\s*\(crossed out\)$/ })
    );

    expect(crossOutToggleFor('4')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /^NEXT/i })).toBeEnabled();
    expect(crossOutToggleFor('4')).toBeDisabled();
  });

  it('starts clean when the student rejoins after being removed', async () => {
    const user = userEvent.setup();
    hookState.session = buildSession({ allowCrossOut: true });
    hookState.myResponse = buildResponse({ joinedAt: 1000 });
    const { unmount } = render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    await user.click(crossOutToggleFor('3'));
    unmount();

    hookState.myResponse = buildResponse({ joinedAt: 2000 });
    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /crossed out/ })
    ).not.toBeInTheDocument();
  });

  it('keeps cross-outs per question', async () => {
    const user = userEvent.setup();
    hookState.session = buildSession({ allowCrossOut: true });
    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();

    await user.click(crossOutToggleFor('3'));
    await user.click(screen.getByRole('button', { name: '4' }));
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(await screen.findByText(/Capital of France/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /crossed out/ })
    ).not.toBeInTheDocument();
  });
});

describe('QuizStudentApp — review before submit', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  const answerAll = async (user: ReturnType<typeof userEvent.setup>) => {
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '4' }));
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(await screen.findByText(/Capital of France/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Paris' }));
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(await screen.findByText(/Color of the sky/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Blue' }));
  };

  it('submits on the last answer without the stamp, as before', async () => {
    const user = userEvent.setup();
    render(<QuizStudentApp />);
    await answerAll(user);
    expect(
      screen.queryByRole('button', { name: /Mark for review/i })
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^SUBMIT/i }));
    await waitFor(() => expect(mockCompleteQuiz).toHaveBeenCalledTimes(1));
  });

  it('asks before the final submit and stays put on cancel', async () => {
    const user = userEvent.setup();
    mockShowConfirm.mockResolvedValue(false);
    render(<QuizStudentApp />);
    await answerAll(user);
    await user.click(screen.getByRole('button', { name: /^SUBMIT/i }));
    await waitFor(() => expect(mockShowConfirm).toHaveBeenCalledTimes(1));
    expect(mockCompleteQuiz).not.toHaveBeenCalled();
    expect(screen.getByText(/Color of the sky/i)).toBeInTheDocument();
  });

  it('submits once the final confirm is accepted', async () => {
    const user = userEvent.setup();
    render(<QuizStudentApp />);
    await answerAll(user);
    await user.click(screen.getByRole('button', { name: /^SUBMIT/i }));
    await waitFor(() => expect(mockCompleteQuiz).toHaveBeenCalledTimes(1));
    expect(mockShowConfirm).toHaveBeenCalledTimes(1);
  });

  it('shows the blank count in the final confirm', async () => {
    const user = userEvent.setup();
    mockShowConfirm.mockResolvedValue(false);
    hookState.myResponse = buildResponse({ _responseKey: 'sso-uid-1' });
    appendAnswer('q1', '4');
    window.sessionStorage.setItem(
      `${reviewStateKey('session-1', 'sso-uid-1', 0)}:at`,
      'q3'
    );
    render(<QuizStudentApp />);
    expect(await screen.findByText(/Color of the sky/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Blue' }));
    await user.click(screen.getByRole('button', { name: /^SUBMIT/i }));
    await waitFor(() => expect(mockShowConfirm).toHaveBeenCalledTimes(1));
    expect(String(mockShowConfirm.mock.calls[0][0])).toContain('1');
  });

  it('stays on the finished screen after submit bumps the attempt count', async () => {
    const user = userEvent.setup();
    hookState.myResponse = buildResponse({ _responseKey: 'sso-uid-1' });
    appendAnswer('q1', '4');
    window.sessionStorage.setItem(
      `${reviewStateKey('session-1', 'sso-uid-1', 0)}:at`,
      'q3'
    );
    mockCompleteQuiz.mockImplementation(() => {
      hookState.myResponse = {
        ...(hookState.myResponse ?? buildResponse()),
        status: 'completed',
        submittedAt: Date.now(),
        completedAttempts: 1,
      };
      act(() => triggerRefresh());
      return Promise.resolve();
    });
    render(<QuizStudentApp />);
    expect(await screen.findByText(/Color of the sky/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Blue' }));
    await user.click(screen.getByRole('button', { name: /^SUBMIT/i }));
    await waitFor(() => expect(mockCompleteQuiz).toHaveBeenCalledTimes(1));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(screen.queryByText(/Capital of France/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/What is 2 \+ 2/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Quiz Submitted!/i)).toBeInTheDocument();
  });

  it('resumes at the first unanswered question', async () => {
    hookState.myResponse = buildResponse({ _responseKey: 'sso-uid-1' });
    appendAnswer('q1', '4');
    render(<QuizStudentApp />);
    expect(await screen.findByText(/Capital of France/i)).toBeInTheDocument();
    expect(screen.queryByText(/What is 2 \+ 2/i)).not.toBeInTheDocument();
  });

  it('resumes at the saved question', async () => {
    const response = buildResponse({ _responseKey: 'sso-uid-1' });
    hookState.myResponse = response;
    const key = reviewStateKey(
      'session-1',
      response._responseKey,
      response.completedAttempts ?? 0
    );
    window.sessionStorage.setItem(`${key}:at`, 'q2');
    render(<QuizStudentApp />);
    expect(await screen.findByText(/Capital of France/i)).toBeInTheDocument();
  });

  it('starts a new attempt at question 1', async () => {
    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
  });

  it('puts the question type beside Mark for review on phones', async () => {
    hookState.session = { ...buildSession(), reviewStep: true };
    render(<QuizStudentApp />);
    const mark = await screen.findByRole('button', {
      name: /Mark for review/i,
    });
    const [inHeader, besideMark] = screen.getAllByText('Multiple Choice');
    expect(inHeader.parentElement).toHaveClass('max-sm:hidden');
    expect(besideMark.parentElement).toHaveClass('sm:hidden');
    expect(besideMark.parentElement?.parentElement).toContainElement(mark);
  });

  it('opens the review screen on the last answer and submits only from it', async () => {
    const user = userEvent.setup();
    hookState.session = { ...buildSession(), reviewStep: true };
    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Mark for review/i }));
    await answerAll(user);
    await user.click(screen.getByRole('button', { name: /^REVIEW/i }));

    expect(
      await screen.findByRole('heading', { name: /Review before you submit/i })
    ).toBeInTheDocument();
    expect(mockCompleteQuiz).not.toHaveBeenCalled();
    expect(mockSubmitAnswer).toHaveBeenCalledWith(
      'q3',
      'Blue',
      undefined,
      undefined
    );
    expect(
      screen.getByRole('button', {
        name: 'Question 1, Answered, marked for review',
      })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /SUBMIT QUIZ/i }));
    await waitFor(() => expect(mockCompleteQuiz).toHaveBeenCalledTimes(1));
  });

  it('warns about blanks on the review Submit and lets the student submit anyway', async () => {
    const user = userEvent.setup();
    mockShowConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    hookState.session = { ...buildSession(), reviewStep: true };
    hookState.myResponse = buildResponse({ _responseKey: 'sso-uid-1' });
    appendAnswer('q1', '4');
    appendAnswer('q3', 'Blue');
    window.sessionStorage.setItem(
      reviewStateKey('session-1', 'sso-uid-1', 0) ?? '',
      JSON.stringify({ marked: [], open: true, returnTo: false })
    );
    render(<QuizStudentApp />);
    expect(
      await screen.findByRole('heading', { name: /Review before you submit/i })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /SUBMIT QUIZ/i }));
    await waitFor(() => expect(mockShowConfirm).toHaveBeenCalledTimes(1));
    expect(String(mockShowConfirm.mock.calls[0][0])).toMatch(
      /1 question has no answer/
    );
    expect(mockCompleteQuiz).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', { name: /Review before you submit/i })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /SUBMIT QUIZ/i }));
    await waitFor(() => expect(mockCompleteQuiz).toHaveBeenCalledTimes(1));
  });

  it('jumps back to a question and returns to the review screen after it', async () => {
    const user = userEvent.setup();
    hookState.session = { ...buildSession(), reviewStep: true };
    render(<QuizStudentApp />);
    await answerAll(user);
    await user.click(screen.getByRole('button', { name: /^REVIEW/i }));
    await user.click(
      await screen.findByRole('button', { name: 'Question 2, Answered' })
    );
    expect(await screen.findByText(/Capital of France/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Berlin' }));
    await user.click(screen.getByRole('button', { name: /^REVIEW/i }));
    expect(
      await screen.findByRole('heading', { name: /Review before you submit/i })
    ).toBeInTheDocument();
    expect(mockSubmitAnswer).toHaveBeenLastCalledWith(
      'q2',
      'Berlin',
      undefined,
      undefined
    );
    expect(mockCompleteQuiz).not.toHaveBeenCalled();
  });

  it('offers REVIEW, never Quiz complete, back on the last question after the review screen', async () => {
    const user = userEvent.setup();
    hookState.session = { ...buildSession(), reviewStep: true };
    render(<QuizStudentApp />);
    await answerAll(user);
    await user.click(screen.getByRole('button', { name: /^REVIEW/i }));
    await user.click(
      await screen.findByRole('button', { name: /Back to the last question/i })
    );
    expect(await screen.findByText(/Color of the sky/i)).toBeInTheDocument();
    expect(screen.queryByText('Quiz complete!')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^REVIEW/i })).toBeEnabled();
  });

  it('shows an answered Matching question reached from the review screen as editable', async () => {
    const user = userEvent.setup();
    const matching: QuizPublicQuestion = {
      id: 'qm',
      type: 'Matching',
      text: 'Match the sound',
      timeLimit: 0,
      matchingLeft: ['Cat'],
      matchingRight: ['Meow'],
    };
    hookState.session = {
      ...buildSession({
        publicQuestions: [matching, QUESTIONS[1]],
        totalQuestions: 2,
      }),
      reviewStep: true,
    };
    render(<QuizStudentApp />);
    expect(await screen.findByText(/Match the sound/i)).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Meow, in word bank' })
    );
    await user.click(screen.getByRole('button', { name: 'Drop zone for Cat' }));
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(await screen.findByText(/Capital of France/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Paris' }));
    await user.click(screen.getByRole('button', { name: /^REVIEW/i }));
    await user.click(
      await screen.findByRole('button', { name: 'Question 1, Answered' })
    );
    expect(await screen.findByText(/Match the sound/i)).toBeInTheDocument();
    expect(screen.queryByText('Quiz complete!')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^REVIEW/i })
    ).toBeInTheDocument();
    expect(mockCompleteQuiz).not.toHaveBeenCalled();
  });

  it('keeps marks and the open review screen across a reload, and clears them on submit', async () => {
    const user = userEvent.setup();
    hookState.session = { ...buildSession(), reviewStep: true };
    hookState.myResponse = buildResponse({ _responseKey: 'sso-uid-1' });
    mockCompleteQuiz.mockImplementation(() => {
      if (hookState.myResponse) {
        hookState.myResponse = {
          ...hookState.myResponse,
          status: 'completed',
          submittedAt: Date.now(),
          completedAttempts: (hookState.myResponse.completedAttempts ?? 0) + 1,
        };
        triggerRefresh();
      }
      return Promise.resolve();
    });
    const first = render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Mark for review/i }));
    await answerAll(user);
    await user.click(screen.getByRole('button', { name: /^REVIEW/i }));
    await screen.findByRole('heading', { name: /Review before you submit/i });
    first.unmount();

    render(<QuizStudentApp />);
    expect(
      await screen.findByRole('heading', { name: /Review before you submit/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Question 1, Answered, marked for review',
      })
    ).toBeInTheDocument();
    expect(screen.queryByText('Quiz complete!')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /SUBMIT QUIZ/i }));
    await waitFor(() => expect(mockCompleteQuiz).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(
        Object.keys(window.sessionStorage).filter((k) =>
          k.startsWith('spartboard:quiz-review:')
        )
      ).toEqual([])
    );

    act(() => {
      hookState.myResponse = {
        ...(hookState.myResponse ?? buildResponse()),
        status: 'in-progress',
        submittedAt: null,
        completedAttempts: 0,
      };
      triggerRefresh();
    });
    expect(
      screen.queryByRole('heading', { name: /Review before you submit/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Marked for review/i })
    ).not.toBeInTheDocument();
  });

  it('ignores the stamp on a teacher-paced session', () => {
    hookState.session = {
      ...buildSession({ sessionMode: 'teacher' }),
      reviewStep: true,
    };
    render(<QuizStudentApp />);
    expect(
      screen.queryByRole('button', { name: /Mark for review/i })
    ).not.toBeInTheDocument();
  });
});

describe('QuizStudentApp — dropdown blanks (quiz-blank-types)', () => {
  it('submits the picked choice like a typed answer', async () => {
    const user = userEvent.setup();
    const dropdown: QuizPublicQuestion = {
      id: 'qf',
      type: 'FIB',
      text: 'Ice ___ when heated.',
      timeLimit: 0,
      blankType: 'dropdown',
      blankChoices: [{ choices: ['freezes', 'melts'] }],
    };
    hookState.session = buildSession({
      publicQuestions: [dropdown, QUESTIONS[1]],
      totalQuestions: 2,
    });
    render(<QuizStudentApp />);
    expect(await screen.findByText(/Ice ___ when heated/i)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Your answer' }),
      'melts'
    );
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(mockSubmitAnswer).toHaveBeenLastCalledWith(
      'qf',
      'melts',
      undefined,
      undefined
    );
  });
});

describe('QuizStudentApp — touch, focus and offline', () => {
  it('shows an offline banner until the connection returns', async () => {
    const spy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      render(<QuizStudentApp />);
      expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
      expect(screen.getByText(/You're offline/i)).toBeInTheDocument();
      spy.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event('online'));
      });
      await waitFor(() => {
        expect(screen.queryByText(/You're offline/i)).not.toBeInTheDocument();
      });
    } finally {
      spy.mockRestore();
    }
  });

  it('moves focus to the new question prompt after NEXT', async () => {
    const user = userEvent.setup();
    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '4' }));
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    const prompt = await screen.findByText(/Capital of France/i);
    await waitFor(() => {
      expect(document.activeElement).toContainElement(prompt);
    });
  });

  it('exposes the question countdown as a timer', async () => {
    hookState.session = buildSession({
      publicQuestions: [{ ...QUESTIONS[0], timeLimit: 30 }, QUESTIONS[1]],
      totalQuestions: 2,
    });
    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    expect(screen.getByRole('timer')).toHaveAttribute(
      'aria-label',
      expect.stringMatching(/seconds left/)
    );
  });

  it('gives the previous-question button a 44px target', async () => {
    const user = userEvent.setup();
    render(<QuizStudentApp />);
    expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '4' }));
    await user.click(screen.getByRole('button', { name: /^NEXT/i }));
    expect(await screen.findByText(/Capital of France/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Previous question/i }).className
    ).toContain('h-11');
  });

  describe('with a Spanish language accommodation', () => {
    afterEach(async () => {
      await i18n.changeLanguage('en');
    });

    it('shows the advance button in Spanish, not English', async () => {
      await i18n.changeLanguage('es');
      render(<QuizStudentApp />);
      expect(await screen.findByText(/What is 2 \+ 2/i)).toBeInTheDocument();
      expect(es.quizStudent.nav.next).not.toBe('NEXT');
      expect(
        screen.getByRole('button', { name: es.quizStudent.nav.next })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /^NEXT/i })
      ).not.toBeInTheDocument();
    });
  });
});
