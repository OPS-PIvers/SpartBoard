/**
 * The media gate reaches `/quiz` — a route with no AuthProvider — only as
 * `session.mediaResponseEnabled`. A question that still carries a `recording`
 * block on a session without the marker must fall back to its ordinary
 * answer UI rather than mounting capture.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { QuizSession, QuizResponse, QuizPublicQuestion } from '@/types';

const { mockAuth, hookState, spies } = vi.hoisted(() => ({
  spies: {
    completeQuiz: vi.fn().mockResolvedValue(undefined),
    showConfirm: vi.fn().mockResolvedValue(true),
  },
  mockAuth: {
    onAuthStateChanged: vi.fn(),
    signInWithPopup: vi.fn(),
    signOut: vi.fn(),
    authStateReady: vi.fn().mockResolvedValue(undefined),
    currentUser: {
      uid: 'sso-uid-1',
      isAnonymous: false,
      getIdTokenResult: () =>
        Promise.resolve({ claims: { studentRole: true } }),
    },
  },
  hookState: {
    session: null as QuizSession | null,
    myResponse: null as QuizResponse | null,
  },
}));

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showAlert: vi.fn().mockResolvedValue(undefined),
    showConfirm: spies.showConfirm,
    showPrompt: vi.fn().mockResolvedValue(null),
  }),
}));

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
    sessionIdRef: { current: 'session-1' },
    lookupSession: vi.fn(),
    joinQuizSession: vi.fn().mockResolvedValue('session-1'),
    submitAnswer: vi.fn().mockResolvedValue(undefined),
    commitRecordingTake: vi.fn().mockResolvedValue(1),
    setArtifactUploadState: vi.fn().mockResolvedValue(undefined),
    markUnresponded: vi.fn().mockResolvedValue(undefined),
    acknowledgeRecordingNotice: vi.fn().mockResolvedValue(undefined),
    completeQuiz: spies.completeQuiz,
    reportTabSwitch: vi.fn(),
    setHandRaised: vi.fn(),
    recordStimulusPlay: vi.fn(),
    reportStimulusError: vi.fn(),
    setServedQuestionIds: vi.fn(),
    warningCount: 0,
  }),
  normalizeAnswer: (s: string) => s,
}));

import { QuizStudentApp } from '@/components/quiz/QuizStudentApp';

const RECORDING_BLOCK: NonNullable<QuizPublicQuestion['recording']> = {
  prepSeconds: 30,
  limitSeconds: 60,
  prepExpiry: 'armed',
  takeLimit: null,
};

const RECORDING_QUESTION: QuizPublicQuestion = {
  id: 'q1',
  type: 'free-response',
  text: 'Say it out loud',
  timeLimit: 0,
  recording: RECORDING_BLOCK,
};

/** A stray recording block on a choice question must never hide its options. */
const MC_WITH_RECORDING: QuizPublicQuestion = {
  id: 'q1',
  type: 'MC',
  text: 'Pick one',
  timeLimit: 0,
  choices: ['Alpha', 'Bravo'],
  recording: RECORDING_BLOCK,
};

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
    totalQuestions: 1,
    publicQuestions: [RECORDING_QUESTION],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  hookState.myResponse = buildResponse();
  window.history.replaceState({}, '', '/quiz?code=ABC123');
});

describe('QuizStudentApp — recording gate', () => {
  it('renders the ordinary answer UI when the session carries no marker', async () => {
    hookState.session = buildSession({ publicQuestions: [MC_WITH_RECORDING] });
    render(<QuizStudentApp />);

    expect(await screen.findByText(/Pick one/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Alpha' })).toBeInTheDocument();
    expect(screen.queryByText(/Before you record/i)).not.toBeInTheDocument();
  });

  it('ignores a recording block on a choice question', async () => {
    hookState.session = buildSession({
      mediaResponseEnabled: true,
      publicQuestions: [MC_WITH_RECORDING],
    });
    render(<QuizStudentApp />);

    expect(await screen.findByText(/Pick one/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Alpha' })).toBeInTheDocument();
    expect(screen.queryByText(/Before you record/i)).not.toBeInTheDocument();
  });

  it('locks the recorder once prep expiry closed the slot', async () => {
    hookState.session = buildSession({
      mediaResponseEnabled: true,
      sessionMode: 'teacher',
      publicQuestions: [
        {
          ...RECORDING_QUESTION,
          recording: { ...RECORDING_BLOCK, prepExpiry: 'unanswered' },
        },
      ],
    });
    hookState.myResponse = buildResponse({
      recordingNoticeAckedAt: 1700000000000,
      answers: [
        {
          questionId: 'q1',
          answer: '',
          answeredAt: 1700000001000,
          status: 'submitted',
          unresponded: 'expired',
        },
      ],
    });
    render(<QuizStudentApp />);

    expect(
      await screen.findByText(/Recording time is over/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Record/i })
    ).not.toBeInTheDocument();
  });

  it('skips the notice when the response already carries the ack', async () => {
    hookState.session = buildSession({ mediaResponseEnabled: true });
    hookState.myResponse = buildResponse({
      recordingNoticeAckedAt: 1700000000000,
    });
    render(<QuizStudentApp />);

    expect(await screen.findByText(/Planning time/i)).toBeInTheDocument();
    expect(screen.queryByText(/Before you record/i)).not.toBeInTheDocument();
  });

  it('asks before submitting while a recording question is still open', async () => {
    spies.showConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    hookState.session = buildSession({ mediaResponseEnabled: true });
    hookState.myResponse = buildResponse({
      recordingNoticeAckedAt: 1700000000000,
    });
    render(<QuizStudentApp />);

    fireEvent.click(await screen.findByRole('button', { name: 'Submit quiz' }));
    await waitFor(() => expect(spies.showConfirm).toHaveBeenCalledTimes(1));
    expect(String(spies.showConfirm.mock.calls[0][0])).toMatch(
      /1 question has no answer/
    );
    expect(spies.completeQuiz).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Submit quiz' }));
    await waitFor(() => expect(spies.completeQuiz).toHaveBeenCalledTimes(1));
  });

  it('warns on the review Submit when the only recording failed to upload', async () => {
    spies.showConfirm.mockResolvedValueOnce(false);
    hookState.session = buildSession({
      mediaResponseEnabled: true,
      reviewStep: true,
    });
    hookState.myResponse = buildResponse({
      _responseKey: 'sso-uid-1',
      recordingNoticeAckedAt: 1700000000000,
      answers: [
        {
          questionId: 'q1',
          answer: '',
          answeredAt: 1700000001000,
          status: 'submitted',
          takeIndex: 1,
          artifacts: [
            {
              id: 'art-1',
              slot: 'primary',
              kind: 'audio',
              storagePath: 'p',
              uploadState: 'failed',
              durationMs: 1000,
              mimeType: 'audio/webm',
            },
          ],
        },
      ],
    });
    window.sessionStorage.setItem(
      'spartboard:quiz-review:session-1:sso-uid-1:0',
      JSON.stringify({ marked: [], open: true, returnTo: false })
    );
    render(<QuizStudentApp />);

    fireEvent.click(
      await screen.findByRole('button', { name: /SUBMIT QUIZ/i })
    );
    await waitFor(() => expect(spies.showConfirm).toHaveBeenCalledTimes(1));
    expect(String(spies.showConfirm.mock.calls[0][0])).toMatch(
      /Question 1 has no saved recording/
    );
    expect(spies.completeQuiz).not.toHaveBeenCalled();
    window.sessionStorage.clear();
  });

  it('treats a take left pending by an earlier page as not saved', async () => {
    spies.showConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    hookState.session = buildSession({ mediaResponseEnabled: true });
    hookState.myResponse = buildResponse({
      recordingNoticeAckedAt: 1700000000000,
      answers: [
        {
          questionId: 'q1',
          answer: '',
          answeredAt: 1700000001000,
          status: 'submitted',
          takeIndex: 1,
          artifacts: [
            {
              id: 'art-1',
              slot: 'primary',
              kind: 'audio',
              storagePath: 'p',
              uploadState: 'pending',
              durationMs: 1000,
              mimeType: 'audio/webm',
            },
          ],
        },
      ],
    });
    render(<QuizStudentApp />);

    fireEvent.click(await screen.findByRole('button', { name: 'Submit quiz' }));
    await waitFor(() => expect(spies.showConfirm).toHaveBeenCalledTimes(1));
    expect(String(spies.showConfirm.mock.calls[0][0])).toMatch(
      /Question 1 has no saved recording/
    );
    expect(spies.showConfirm.mock.calls[0][1]).toMatchObject({
      confirmLabel: 'Submit anyway',
    });
    expect(spies.completeQuiz).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Submit quiz' }));
    await waitFor(() => expect(spies.completeQuiz).toHaveBeenCalledTimes(1));
    expect(spies.showConfirm).toHaveBeenCalledTimes(2);
  });

  it('does not block when a dead microphone already resolved the slot', async () => {
    hookState.session = buildSession({ mediaResponseEnabled: true });
    hookState.myResponse = buildResponse({
      recordingNoticeAckedAt: 1700000000000,
      answers: [
        {
          questionId: 'q1',
          answer: '',
          answeredAt: 1700000001000,
          status: 'submitted',
          unresponded: 'capture-unavailable',
        },
      ],
    });
    render(<QuizStudentApp />);

    fireEvent.click(await screen.findByRole('button', { name: 'Submit quiz' }));

    await waitFor(() => expect(spies.completeQuiz).toHaveBeenCalledTimes(1));
    expect(spies.showConfirm).not.toHaveBeenCalled();
  });

  it('does not block once a take is committed', async () => {
    hookState.session = buildSession({ mediaResponseEnabled: true });
    hookState.myResponse = buildResponse({
      recordingNoticeAckedAt: 1700000000000,
      answers: [
        {
          questionId: 'q1',
          answer: '',
          answeredAt: 1700000001000,
          status: 'submitted',
          takeIndex: 1,
          artifacts: [
            {
              id: 'art-1',
              slot: 'primary',
              kind: 'audio',
              storagePath: 'p',
              uploadState: 'uploaded',
              durationMs: 1000,
              mimeType: 'audio/webm',
            },
          ],
        },
      ],
    });
    render(<QuizStudentApp />);

    fireEvent.click(await screen.findByRole('button', { name: 'Submit quiz' }));

    await waitFor(() => expect(spies.completeQuiz).toHaveBeenCalledTimes(1));
  });

  it('mounts capture when the session carries the marker', async () => {
    hookState.session = buildSession({ mediaResponseEnabled: true });
    render(<QuizStudentApp />);

    expect(await screen.findByText(/Before you record/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Alpha' })
    ).not.toBeInTheDocument();
  });

  it('surfaces a retry banner instead of failing silently when the recording submit rejects', async () => {
    hookState.session = buildSession({ mediaResponseEnabled: true });
    hookState.myResponse = buildResponse({
      recordingNoticeAckedAt: 1700000000000,
      answers: [
        {
          questionId: 'q1',
          answer: '',
          answeredAt: 1700000001000,
          status: 'submitted',
          takeIndex: 1,
          artifacts: [
            {
              id: 'art-1',
              slot: 'primary',
              kind: 'audio',
              storagePath: 'p',
              uploadState: 'uploaded',
              durationMs: 1000,
              mimeType: 'audio/webm',
            },
          ],
        },
      ],
    });
    spies.completeQuiz.mockRejectedValueOnce(new Error('offline'));
    render(<QuizStudentApp />);

    fireEvent.click(await screen.findByRole('button', { name: 'Submit quiz' }));

    await waitFor(() => expect(spies.completeQuiz).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByText(/Couldn.t submit your quiz\. Tap to try again\./i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Retry Submit' })
    ).toBeInTheDocument();

    // Retrying should be possible: the same button re-triggers completeQuiz.
    fireEvent.click(screen.getByRole('button', { name: 'Retry Submit' }));
    await waitFor(() => expect(spies.completeQuiz).toHaveBeenCalledTimes(2));
  });
});
