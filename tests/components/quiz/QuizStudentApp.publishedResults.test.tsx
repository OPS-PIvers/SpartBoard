/**
 * Coverage for the "published results on a still-active session" gate in
 * QuizStudentApp (QuizJoinFlow). A Google Classroom attachment runs self-paced,
 * so the session never transitions to 'ended' — without this gate a completed
 * student is stranded on the "waiting for the teacher to end the quiz" screen
 * and can never see a score the teacher already published.
 *
 * The gate (paraphrased): when status==='active' && myResponse is completed (or
 * at the attempt cap), render PublishedScoreReview iff the teacher has published
 * (scoreVisibility !== 'none') AND the response is actually completed; otherwise
 * fall back to QuizSubmittedWaitScreen.
 *
 * Discriminators: PublishedScoreReview renders <h1>Your Results</h1>;
 * QuizSubmittedWaitScreen renders <h1>Quiz Submitted!</h1>.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { QuizSession, QuizResponse, QuizPublicQuestion } from '@/types';

const {
  mockAuth,
  mockJoinQuizSession,
  mockSubscribeForReview,
  hookState,
  SessionEndedError,
  AttemptLimitReachedError,
} = vi.hoisted(() => {
  type MockUser = {
    uid: string;
    isAnonymous: boolean;
    displayName: string | null;
    getIdTokenResult: () => Promise<{ claims: Record<string, unknown> }>;
  };
  // Real-ish sentinel classes so QuizStudentApp's `err instanceof …` branch
  // in the SSO auto-join catch can discriminate (the mock module below would
  // otherwise leave these `undefined`, throwing on `instanceof`).
  class SessionEndedError extends Error {
    constructor() {
      super('This quiz session has already ended.');
      this.name = 'SessionEndedError';
    }
  }
  class AttemptLimitReachedError extends Error {
    constructor() {
      super('Attempt limit reached.');
      this.name = 'AttemptLimitReachedError';
    }
  }
  return {
    mockAuth: {
      onAuthStateChanged: vi.fn(),
      authStateReady: vi.fn().mockResolvedValue(undefined),
      currentUser: null as MockUser | null,
    },
    mockJoinQuizSession: vi.fn(),
    mockSubscribeForReview: vi.fn(),
    hookState: {
      session: null as QuizSession | null,
      myResponse: null as QuizResponse | null,
    },
    SessionEndedError,
    AttemptLimitReachedError,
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

vi.mock('@/hooks/useQuizSession', () => ({
  useQuizSessionStudent: () => ({
    session: hookState.session,
    myResponse: hookState.myResponse,
    loading: false,
    error: null,
    lookupSession: vi.fn(),
    joinQuizSession: mockJoinQuizSession,
    subscribeForReview: mockSubscribeForReview,
    submitAnswer: vi.fn(),
    completeQuiz: vi.fn(),
    reportTabSwitch: vi.fn(),
    setServedQuestionIds: vi.fn(),
    warningCount: 0,
  }),
  normalizeAnswer: (s: string) => s,
  isWrittenAnswerAwaitingGrade: (_q: unknown, answer: string, grade: unknown) =>
    !grade && answer.trim().length > 0,
  SessionEndedError,
  AttemptLimitReachedError,
}));

import { QuizStudentApp } from '@/components/quiz/QuizStudentApp';
import {
  MyQuizAttemptsLoaderContext,
  type MyQuizAttemptsLoader,
} from '@/hooks/useQuizResponseAttempts';

const QUESTIONS: QuizPublicQuestion[] = [
  { id: 'q1', type: 'MC', text: '2 + 2?', timeLimit: 0, choices: ['3', '4'] },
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
    startedAt: 1,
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
    joinedAt: 1,
    status: 'completed',
    answers: [],
    score: 80,
    submittedAt: 2,
    completedAttempts: 1,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.currentUser = {
    uid: 'sso-uid-1',
    isAnonymous: false,
    displayName: 'Test Student',
    getIdTokenResult: () => Promise.resolve({ claims: { studentRole: true } }),
  };
  mockJoinQuizSession.mockResolvedValue('session-1');
  mockSubscribeForReview.mockResolvedValue(undefined);
  window.history.replaceState({}, '', '/quiz?code=ABC123');
});

describe('QuizStudentApp — published results on an active (self-paced) session', () => {
  it('shows the results review to a completed student once scores are published', async () => {
    hookState.session = buildSession({ scoreVisibility: 'score-only' });
    hookState.myResponse = buildResponse({ status: 'completed' });

    render(<QuizStudentApp />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(screen.queryByText('Quiz Submitted!')).not.toBeInTheDocument();
  });

  it('does not call a recorded answer "no response"', async () => {
    // The take IS the answer; the text slot is empty by design.
    hookState.session = buildSession({
      scoreVisibility: 'score-and-responses',
      mediaResponseEnabled: true,
    });
    hookState.myResponse = buildResponse({
      status: 'completed',
      _responseKey: 'resp-1',
      answers: [
        {
          questionId: 'q1',
          answer: '',
          answeredAt: 3,
          takeIndex: 1,
          artifacts: [
            {
              id: 'artifact-1',
              slot: 'primary',
              kind: 'audio',
              durationMs: 5000,
              uploadState: 'uploaded',
            },
          ],
        },
      ],
      artifactArchive: {
        'artifact-1': { archiveStatus: 'archived', driveFileId: 'drive-1' },
      },
    });

    render(<QuizStudentApp />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(
      screen.getByText(/Your recorded answer|quizMediaResponse.playback.label/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/no response/)).not.toBeInTheDocument();
  });

  it('groups published answer feedback under projected learning targets', async () => {
    hookState.session = buildSession({
      scoreVisibility: 'score-and-responses',
      showLearningTargets: true,
      publicQuestions: [
        {
          ...QUESTIONS[0],
          targets: [
            {
              id: 'lt-1',
              kind: 'plc',
              ownerId: 'plc-1',
              code: 'LT 1',
              label: 'I can explain my reasoning.',
            },
          ],
        },
      ],
    });
    hookState.myResponse = buildResponse({
      answers: [
        {
          questionId: 'q1',
          answer: '4',
          answeredAt: 3,
          isCorrect: true,
        },
      ],
    });

    render(<QuizStudentApp />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(
      screen.getByText('LT 1 · I can explain my reasoning.')
    ).toBeInTheDocument();
    expect(screen.getAllByText('2 + 2?')).toHaveLength(1);
  });

  it('keeps learning-target headings hidden when the assignment toggle is off', async () => {
    hookState.session = buildSession({
      scoreVisibility: 'score-and-responses',
      showLearningTargets: false,
      publicQuestions: [
        {
          ...QUESTIONS[0],
          targets: [
            {
              id: 'lt-1',
              kind: 'personal',
              label: 'Hidden target',
            },
          ],
        },
      ],
    });
    hookState.myResponse = buildResponse();

    render(<QuizStudentApp />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(screen.queryByText('Hidden target')).not.toBeInTheDocument();
  });

  it('omits the "Other questions" heading when the toggle is on but nothing is tagged', async () => {
    hookState.session = buildSession({
      scoreVisibility: 'score-and-responses',
      showLearningTargets: true,
      publicQuestions: [{ ...QUESTIONS[0] }],
    });
    hookState.myResponse = buildResponse();

    render(<QuizStudentApp />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(screen.queryByText('Other questions')).not.toBeInTheDocument();
    expect(screen.getAllByText('2 + 2?')).toHaveLength(1);
  });

  it('keeps the "Other questions" heading when some questions are tagged', async () => {
    hookState.session = buildSession({
      scoreVisibility: 'score-and-responses',
      showLearningTargets: true,
      publicQuestions: [
        {
          ...QUESTIONS[0],
          targets: [
            {
              id: 'lt-1',
              kind: 'plc',
              ownerId: 'plc-1',
              code: 'LT 1',
              label: 'I can explain my reasoning.',
            },
          ],
        },
        {
          id: 'q2',
          type: 'MC',
          text: '3 + 3?',
          timeLimit: 0,
          choices: ['5', '6'],
        },
      ],
    });
    hookState.myResponse = buildResponse();

    render(<QuizStudentApp />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(screen.getByText('Other questions')).toBeInTheDocument();
  });

  it('keeps a completed student on the submitted-wait screen until scores are published', async () => {
    // scoreVisibility absent (defaults to 'none') → not yet published.
    hookState.session = buildSession();
    hookState.myResponse = buildResponse({ status: 'completed' });

    render(<QuizStudentApp />);

    expect(await screen.findByText('Quiz Submitted!')).toBeInTheDocument();
    expect(screen.queryByText('Your Results')).not.toBeInTheDocument();
  });

  it('does NOT show results for an at-cap response that is not actually completed (even if published)', async () => {
    // atCap (1/1 attempts) but the response status is still 'joined' — the gate
    // must require status==='completed' to reveal the published review.
    hookState.session = buildSession({
      scoreVisibility: 'score-only',
      attemptLimit: 1,
    });
    hookState.myResponse = buildResponse({
      status: 'joined',
      completedAttempts: 1,
    });

    render(<QuizStudentApp />);

    expect(await screen.findByText('Quiz Submitted!')).toBeInTheDocument();
    expect(screen.queryByText('Your Results')).not.toBeInTheDocument();
  });

  it('shows published results when SSO auto-join hits the attempt cap on a still-active session', async () => {
    // The Classroom case: the student already completed (attemptLimit 1, at
    // cap) and the teacher published while the session is still 'active'.
    // joinQuizSession rejects with AttemptLimitReachedError; the auto-join must
    // fall back to read-only review so the student reaches PublishedScoreReview
    // — NOT the generic "attempt limit reached" error screen.
    hookState.session = buildSession({
      scoreVisibility: 'score-only',
      attemptLimit: 1,
    });
    hookState.myResponse = buildResponse({
      status: 'completed',
      completedAttempts: 1,
    });
    mockJoinQuizSession.mockRejectedValue(new AttemptLimitReachedError());

    render(<QuizStudentApp />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(mockSubscribeForReview).toHaveBeenCalledWith('ABC123', undefined);
  });

  it('labels the results watermark with watermarkNameOverride (nameless Classroom SSO session)', async () => {
    // The Classroom studentRole session has no displayName, so the add-on
    // passes the roster/userinfo name down. The override must win over the
    // auth displayName ("Test Student" from beforeEach) so the watermark
    // identifies the actual student.
    hookState.session = buildSession({
      scoreVisibility: 'score-only',
      scorePublishedAt: 1717200000000,
      protection: {
        watermarkEnabled: true,
        tabWarningEnabled: false,
        tabWarningThreshold: 3,
      },
    });
    hookState.myResponse = buildResponse({ status: 'completed' });

    render(<QuizStudentApp embedded watermarkNameOverride="Ada Lovelace" />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    // Watermark label is `${name} • ${timestamp}` in an SVG <text> node.
    expect(screen.getByText(/Ada Lovelace/)).toBeInTheDocument();
    expect(screen.queryByText(/Test Student/)).not.toBeInTheDocument();
  });

  it('shows an in-iframe lockout screen (no /my-assignments redirect) when embedded', async () => {
    // A locked-out student inside the Classroom iframe must see an in-iframe
    // "Results locked" message — NOT a redirect to the standalone
    // /my-assignments page, which the partitioned iframe can't host.
    hookState.session = buildSession({
      scoreVisibility: 'score-only',
      protection: {
        watermarkEnabled: false,
        tabWarningEnabled: true,
        tabWarningThreshold: 3,
      },
    });
    hookState.myResponse = buildResponse({
      status: 'completed',
      resultsLockedOut: true,
      resultsTabWarnings: 3,
      _responseKey: 'sso-uid-1',
    });

    render(<QuizStudentApp embedded />);

    expect(await screen.findByText('Results locked')).toBeInTheDocument();
    expect(screen.queryByText('Your Results')).not.toBeInTheDocument();
  });
});

// Brief 3.6 — playback exists only on the published-results screen, and the
// score is marked provisional while a recording still owes a grade.
describe('QuizStudentApp — recorded-answer playback on published results', () => {
  const RECORDING_RESPONSE: Partial<QuizResponse> = {
    status: 'completed',
    _responseKey: 'sso-uid-1',
    answers: [
      {
        questionId: 'q1',
        answer: '',
        answeredAt: 5,
        takeIndex: 1,
        artifacts: [
          {
            id: 'artifact-1',
            slot: 'primary',
            kind: 'audio',
            durationMs: 4000,
            uploadState: 'uploaded',
          },
        ],
      },
    ],
    artifactArchive: {
      'artifact-1': { archiveStatus: 'archived', driveFileId: 'drive-1' },
    },
  };

  it('renders no playback control while results are unpublished', async () => {
    hookState.session = buildSession({ mediaResponseEnabled: true });
    hookState.myResponse = buildResponse(RECORDING_RESPONSE);

    render(<QuizStudentApp />);

    expect(await screen.findByText('Quiz Submitted!')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Play your recording' })
    ).toBeNull();
  });

  it('renders the playback control once the teacher publishes responses', async () => {
    hookState.session = buildSession({
      scoreVisibility: 'score-and-responses',
      mediaResponseEnabled: true,
    });
    hookState.myResponse = buildResponse(RECORDING_RESPONSE);

    render(<QuizStudentApp />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Play your recording' })
    ).toBeInTheDocument();
    // Lazy by design: nothing is fetched until the student presses play.
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('renders no playback control on a session without the media marker', async () => {
    hookState.session = buildSession({
      scoreVisibility: 'score-and-responses',
    });
    hookState.myResponse = buildResponse(RECORDING_RESPONSE);

    render(<QuizStudentApp />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Play your recording' })
    ).toBeNull();
  });

  it('marks the score provisional while a recording has no grade', async () => {
    hookState.session = buildSession({
      scoreVisibility: 'score-and-responses',
      mediaResponseEnabled: true,
    });
    hookState.myResponse = buildResponse(RECORDING_RESPONSE);

    render(<QuizStudentApp />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(screen.getByText(/^Provisional\b/)).toBeInTheDocument();
  });

  it('drops the provisional marker once the recording is graded', async () => {
    hookState.session = buildSession({
      scoreVisibility: 'score-and-responses',
      mediaResponseEnabled: true,
    });
    hookState.myResponse = buildResponse({
      ...RECORDING_RESPONSE,
      grading: { q1: { pointsAwarded: 1, gradedAt: 9, gradedBy: 'teacher-1' } },
    });

    render(<QuizStudentApp />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(screen.queryByText(/^Provisional\b/)).toBeNull();
  });

  // INT-B1: the archive map is authoritative; a swept-up take is a real take.
  it('still offers playback for a take the client marked failed', async () => {
    hookState.session = buildSession({
      scoreVisibility: 'score-and-responses',
      mediaResponseEnabled: true,
    });
    const [recordedAnswer] = RECORDING_RESPONSE.answers ?? [];
    const [recordedArtifact] = recordedAnswer?.artifacts ?? [];
    hookState.myResponse = buildResponse({
      ...RECORDING_RESPONSE,
      answers: [
        {
          ...recordedAnswer,
          artifacts: [{ ...recordedArtifact, uploadState: 'failed' }],
        },
      ],
    });

    render(<QuizStudentApp />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Play your recording' })
    ).toBeInTheDocument();
  });

  // INT-B8: the no-score branch was the last hard-coded English string here.
  it('renders the score-pending copy through i18n when no score exists', async () => {
    hookState.session = buildSession({
      scoreVisibility: 'score-only',
      mediaResponseEnabled: true,
    });
    hookState.myResponse = buildResponse({
      status: 'completed',
      _responseKey: 'sso-uid-1',
      answers: [{ questionId: 'q1', answer: 'a', answeredAt: 5 }],
      score: undefined,
    });

    render(<QuizStudentApp />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(
      screen.getByText('Your score is being prepared. Check back soon.')
    ).toBeInTheDocument();
  });
});

describe('QuizStudentApp — choose-N section with an extra written answer', () => {
  const CHOOSE_QUESTIONS: QuizPublicQuestion[] = [
    { id: 'w1', type: 'free-response', text: 'Essay 1', timeLimit: 0 },
    { id: 'w2', type: 'free-response', text: 'Essay 2', timeLimit: 0 },
  ];

  it('does not call the uncounted extra answer still being graded', async () => {
    hookState.session = buildSession({
      scoreVisibility: 'score-and-responses',
      publicQuestions: CHOOSE_QUESTIONS,
      totalQuestions: 2,
      sections: [
        {
          id: 's1',
          title: 'Pick one',
          chooseCount: 1,
          questionIds: ['w1', 'w2'],
        },
      ],
    });
    hookState.myResponse = buildResponse({
      score: 100,
      answers: [
        { questionId: 'w1', answer: 'First essay', answeredAt: 3 },
        { questionId: 'w2', answer: 'Second essay', answeredAt: 4 },
      ],
      grading: { w1: { pointsAwarded: 1, gradedAt: 9, gradedBy: 'teacher-1' } },
    });

    render(<QuizStudentApp />);

    expect(await screen.findByText('100%')).toBeInTheDocument();
    expect(screen.queryByText(/^Provisional\b/)).toBeNull();
    expect(screen.queryByText(/still being graded/)).toBeNull();
  });

  it('opens an earlier attempt with its own choose-N pick, not the live one', async () => {
    hookState.session = buildSession({
      scoreVisibility: 'score-and-responses',
      publicQuestions: CHOOSE_QUESTIONS,
      totalQuestions: 2,
      sections: [
        { id: 's1', title: 'Pick', chooseCount: 1, questionIds: ['w1', 'w2'] },
      ],
    });
    const answers = [
      { questionId: 'w1', answer: 'First essay', answeredAt: 3 },
      { questionId: 'w2', answer: 'Second essay', answeredAt: 4 },
    ];
    // Attempt 1 picked w2 (graded); the live attempt 2 picked w1, which is also the default.
    hookState.myResponse = {
      ...buildResponse({
        score: 100,
        completedAttempts: 2,
        answers,
        grading: {
          w1: { pointsAwarded: 1, gradedAt: 9, gradedBy: 'teacher-1' },
        },
        countedChoices: { attempt: 2, bySection: { s1: ['w1'] } },
      }),
      _responseKey: 'sso-uid-1',
    };
    const loader: MyQuizAttemptsLoader = () =>
      Promise.resolve({
        attempts: [
          {
            n: 1,
            submittedAt: 1,
            score: 100,
            answers: answers.map((a) => ({ ...a })),
            grading: {
              w2: { pointsAwarded: 1, gradedAt: 9, gradedBy: 'teacher-1' },
            },
            countedChoices: { attempt: 1, bySection: { s1: ['w2'] } },
          },
        ],
      });

    render(
      <MyQuizAttemptsLoaderContext.Provider value={loader}>
        <QuizStudentApp />
      </MyQuizAttemptsLoaderContext.Provider>
    );
    fireEvent.click(await screen.findByRole('button', { name: '1 · 100%' }));

    expect(screen.queryByText(/^Provisional\b/)).toBeNull();
    expect(screen.queryByText(/still being graded/)).toBeNull();
  });
});

describe('QuizStudentApp — published Final score', () => {
  const withRetake =
    (finalScore?: {
      policy: 'highest' | 'average';
      score: number;
    }): MyQuizAttemptsLoader =>
    () =>
      Promise.resolve({
        attempts: [{ n: 1, submittedAt: 1, score: 100 }],
        ...(finalScore ? { finalScore } : {}),
      });
  const setUp = () => {
    hookState.session = buildSession({ scoreVisibility: 'score-only' });
    hookState.myResponse = {
      ...buildResponse({ score: 50, completedAttempts: 2 }),
      _responseKey: 'sso-uid-1',
    };
  };

  it('shows the Final score and which attempt counts', async () => {
    setUp();
    render(
      <MyQuizAttemptsLoaderContext.Provider
        value={withRetake({ policy: 'highest', score: 100 })}
      >
        <QuizStudentApp />
      </MyQuizAttemptsLoaderContext.Provider>
    );
    expect(await screen.findByText('Final score: 100%')).toBeInTheDocument();
    expect(
      screen.getByText('Your highest attempt counts.')
    ).toBeInTheDocument();
  });

  it('shows nothing extra when the latest attempt counts', async () => {
    setUp();
    render(
      <MyQuizAttemptsLoaderContext.Provider value={withRetake()}>
        <QuizStudentApp />
      </MyQuizAttemptsLoaderContext.Provider>
    );
    expect(
      await screen.findByRole('button', { name: '1 · 100%' })
    ).toBeInTheDocument();
    expect(screen.queryByText(/Final score/)).toBeNull();
  });
});

describe('QuizStudentApp — published points', () => {
  it('leads with points earned of points possible, percent underneath', async () => {
    hookState.session = buildSession({ scoreVisibility: 'score-only' });
    hookState.myResponse = buildResponse({
      score: 75,
      scorePoints: { earned: 18, possible: 24, attempt: 1 },
    });

    render(<QuizStudentApp />);

    expect(await screen.findByText('18 out of 24 points')).toBeInTheDocument();
    expect(screen.getByText('75%')).toBeInTheDocument();
  });

  it('falls back to the percent when the points no longer match the score', async () => {
    hookState.session = buildSession({ scoreVisibility: 'score-only' });
    hookState.myResponse = buildResponse({
      score: 80,
      scorePoints: { earned: 18, possible: 24, attempt: 1 },
    });

    render(<QuizStudentApp />);

    expect(await screen.findByText('80%')).toBeInTheDocument();
    expect(screen.queryByText(/out of 24 points/)).toBeNull();
  });
});

describe('QuizStudentApp — per-student results override', () => {
  const wrongAnswer = [
    { questionId: 'q1', answer: '3', answeredAt: 3, isCorrect: false },
  ];

  it('shows results to a Shown student while the class is unpublished', async () => {
    hookState.session = buildSession();
    hookState.myResponse = buildResponse({
      resultsOverride: {
        mode: 'shown',
        visibility: 'score-only',
        publishedAt: 5,
      },
    });

    render(<QuizStudentApp />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
  });

  it('keeps a Hidden student on the wait screen when the class is published', async () => {
    hookState.session = buildSession({ scoreVisibility: 'score-only' });
    hookState.myResponse = buildResponse({
      resultsOverride: { mode: 'hidden', publishedAt: 5 },
    });

    render(<QuizStudentApp />);

    expect(await screen.findByText('Quiz Submitted!')).toBeInTheDocument();
    expect(screen.queryByText('Your Results')).not.toBeInTheDocument();
  });

  it('falls back to the class once a Shown override has expired', async () => {
    hookState.session = buildSession();
    hookState.myResponse = buildResponse({
      resultsOverride: {
        mode: 'shown',
        visibility: 'score-only',
        publishedAt: 5,
        expiresAt: 10,
      },
    });

    render(<QuizStudentApp />);

    expect(await screen.findByText('Quiz Submitted!')).toBeInTheDocument();
  });

  it('renders correct answers from the Shown override, not the session', async () => {
    hookState.session = buildSession({ revealedAnswers: { q1: '3' } });
    hookState.myResponse = buildResponse({
      answers: wrongAnswer,
      resultsOverride: {
        mode: 'shown',
        visibility: 'score-responses-and-answers',
        publishedAt: 5,
        revealedAnswers: { q1: '4' },
      },
    });

    render(<QuizStudentApp />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(screen.getByText(/Correct answer:/)).toHaveTextContent(
      'Correct answer: 4'
    );
  });

  it('reads a class publish answer key from the response, falling back to the session', async () => {
    hookState.session = buildSession({
      scoreVisibility: 'score-responses-and-answers',
      revealedAnswers: { q1: 'legacy' },
    });
    hookState.myResponse = buildResponse({
      answers: wrongAnswer,
      revealedAnswers: { q1: '4' },
    });

    const { unmount } = render(<QuizStudentApp />);
    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(screen.getByText(/Correct answer:/)).toHaveTextContent(
      'Correct answer: 4'
    );
    unmount();

    hookState.myResponse = buildResponse({ answers: wrongAnswer });
    render(<QuizStudentApp />);
    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(screen.getByText(/Correct answer:/)).toHaveTextContent(
      'Correct answer: legacy'
    );
  });

  it('hides correct answers from a Shown student below the answers level', async () => {
    hookState.session = buildSession({
      scoreVisibility: 'score-responses-and-answers',
      revealedAnswers: { q1: '4' },
    });
    hookState.myResponse = buildResponse({
      answers: wrongAnswer,
      revealedAnswers: { q1: '4' },
      resultsOverride: {
        mode: 'shown',
        visibility: 'score-and-responses',
        publishedAt: 5,
      },
    });

    render(<QuizStudentApp />);

    expect(await screen.findByText('Your Results')).toBeInTheDocument();
    expect(screen.queryByText(/Correct answer:/)).not.toBeInTheDocument();
  });
});
