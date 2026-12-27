import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type {
  VideoActivityPublicQuestion,
  VideoActivitySession,
} from '@/types';

const { mockAuth, hookState, completeActivity, roleState } = vi.hoisted(() => ({
  roleState: { studentRole: true },
  mockAuth: {
    authStateReady: vi.fn().mockResolvedValue(undefined),
    currentUser: {
      uid: 'sso-uid-1',
      isAnonymous: false,
      getIdTokenResult: () =>
        Promise.resolve({
          claims: roleState.studentRole
            ? { studentRole: true, classIds: ['A'] }
            : {},
        }),
    },
  },
  hookState: {
    session: null as import('@/types').VideoActivitySession | null,
    myResponse: null as import('@/types').VideoActivityResponse | null,
    contentPending: false,
    retakePending: false,
  },
  completeActivity: vi.fn(),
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

vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  collection: vi.fn(() => ({})),
  addDoc: vi.fn().mockResolvedValue({}),
}));

vi.mock('@/hooks/useStudentAssignmentPointer', () => ({
  useStudentAssignmentPointer: () => null,
}));

vi.mock('@/hooks/useVideoActivitySession', () => ({
  useVideoActivitySessionStudent: () => ({
    session: hookState.session,
    myResponse: hookState.myResponse,
    joinStatus: 'joined',
    error: null,
    lookupSession: vi.fn(),
    joinSession: vi.fn(),
    submitAnswer: vi.fn(),
    checkAnswer: vi.fn(),
    completeActivity,
    reportTabSwitch: vi.fn(),
    periodKeys: ['A'],
    contentPending: hookState.contentPending,
    retakePending: hookState.retakePending,
  }),
}));

vi.mock('@/components/videoActivity/VideoPlayer', () => ({
  VideoPlayer: (props: {
    questions: VideoActivityPublicQuestion[];
    answeredQuestionIds: Set<string>;
    onQuestionTrigger: (question: VideoActivityPublicQuestion) => void;
  }) =>
    React.createElement(
      'button',
      { onClick: () => props.onQuestionTrigger(props.questions[0]) },
      `Passed: ${[...props.answeredQuestionIds].join(',') || 'none'}`
    ),
}));

vi.mock('@/components/videoActivity/QuestionOverlay', () => ({
  QuestionOverlay: (props: {
    onAnswer: (answer: string, isCorrect: boolean, graded: boolean) => void;
  }) =>
    React.createElement(
      'button',
      { onClick: () => props.onAnswer('a', true, true) },
      'Answer it'
    ),
}));

import { VideoActivityStudentApp } from '@/components/videoActivity/VideoActivityStudentApp';

const QUESTIONS = [
  { id: 'q1', timestamp: 5, text: 'Why?', type: 'MC', options: ['a', 'b'] },
  { id: 'q2', timestamp: 60, text: 'How?', type: 'MC', options: ['a', 'b'] },
] as VideoActivityPublicQuestion[];

beforeEach(() => {
  vi.clearAllMocks();
  hookState.session = {
    id: 'session-1',
    activityId: 'act-1',
    activityTitle: 'Mitosis clip',
    teacherUid: 't1',
    youtubeUrl: 'https://youtu.be/abc',
    mode: 'view-only',
    questions: [],
    publicQuestions: QUESTIONS,
    status: 'active',
    allowedPins: [],
    createdAt: 1,
    sessionOptions: { tabWarningsEnabled: false },
  } as unknown as VideoActivitySession;
  hookState.myResponse = null;
  window.history.replaceState({}, '', '/activity/session-1');
});

describe('VideoActivityStudentApp: view-only link', () => {
  it('lets the video past a question the viewer has answered', async () => {
    render(<VideoActivityStudentApp />);
    fireEvent.click(await screen.findByText('Passed: none'));
    fireEvent.click(await screen.findByText('Answer it'));
    expect(await screen.findByText('Passed: q1')).toBeInTheDocument();
    expect(screen.getByText('1/2 answered')).toBeInTheDocument();
  });
});
