import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { GuidedLearningSession } from '@/types';

type Snap = { exists: () => boolean; data: () => unknown };

const { mockAuth, listeners } = vi.hoisted(() => ({
  mockAuth: {
    authStateReady: vi.fn().mockResolvedValue(undefined),
    currentUser: { uid: 'stu-1', isAnonymous: true },
  },
  listeners: new Map<string, (s: Snap) => void>(),
}));

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showAlert: vi.fn(),
    showConfirm: vi.fn(),
    showPrompt: vi.fn(),
  }),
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
  signInAnonymously: vi.fn().mockResolvedValue({ user: { uid: 'stu-1' } }),
}));

vi.mock('firebase/firestore', () => ({
  addDoc: vi.fn(() => Promise.resolve()),
  collection: vi.fn(),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  onSnapshot: (path: string, next: (s: Snap) => void) => {
    listeners.set(path, next);
    return () => undefined;
  },
  serverTimestamp: vi.fn(),
}));

vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

vi.mock('@/hooks/useGuidedLearningSession', () => ({
  useGuidedLearningSessionStudent: () => ({
    session: {
      id: 'session-1',
      title: 'Cell parts',
      mode: 'structured',
      imageUrls: [],
      publicSteps: [],
      teacherUid: 't1',
      createdAt: 1,
      assignmentMode: 'submissions',
      scoreVisibility: 'score-only',
    } satisfies GuidedLearningSession,
    loading: false,
    error: null,
    submitResponse: vi.fn(),
    periodKeys: [],
    contentPending: false,
    takeSeat: vi.fn(),
  }),
}));

vi.mock('@/hooks/useStudentAssignmentPointer', () => ({
  useStudentAssignmentPointer: () => undefined,
}));

vi.mock('@/hooks/useGuidedLearningProgress', () => ({
  useGuidedLearningProgress: () => ({ onStepEvent: vi.fn() }),
}));

import { GuidedLearningStudentApp } from '@/components/guidedLearning/GuidedLearningStudentApp';

const RESPONSE = 'guided_learning_sessions/session-1/responses/stu-1';
const GRADE = 'guided_learning_sessions/session-1/grades/stu-1';

const emit = async (path: string, data: unknown) => {
  await waitFor(() => expect(listeners.has(path)).toBe(true));
  act(() => {
    listeners.get(path)?.({ exists: () => true, data: () => data });
  });
};

beforeEach(() => {
  listeners.clear();
  window.history.replaceState({}, '', '/guided-learning/session-1');
});

describe('GuidedLearningStudentApp published results', () => {
  it('shows the grade doc score when the response holds none', async () => {
    render(<GuidedLearningStudentApp />);
    await emit(RESPONSE, {
      sessionId: 'session-1',
      studentAnonymousId: 'stu-1',
      startedAt: 1,
      completedAt: 100,
      score: null,
      answers: [],
    });
    await emit(GRADE, { score: 80, attempt: 0, updatedAt: 200 });
    expect(await screen.findByText('80%')).toBeInTheDocument();
  });
});
