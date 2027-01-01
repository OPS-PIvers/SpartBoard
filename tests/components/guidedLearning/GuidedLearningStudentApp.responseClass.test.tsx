import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { GuidedLearningSession } from '@/types';

type Snap = { exists: () => boolean; data: () => unknown };

const { mockAuth, hookState, submitResponse, listener, playerProps } =
  vi.hoisted(() => {
    const currentUser: unknown = null;
    return {
      mockAuth: {
        authStateReady: vi.fn().mockResolvedValue(undefined),
        currentUser,
      },
      hookState: {
        session: null as import('@/types').GuidedLearningSession | null,
        pointer: null as { classId: string } | null,
      },
      submitResponse: vi.fn(),
      listener: { next: null as ((s: Snap) => void) | null },
      playerProps: { current: null as Record<string, unknown> | null },
    };
  });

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
  doc: vi.fn(),
  onSnapshot: vi.fn((_ref: unknown, next: (s: Snap) => void) => {
    listener.next = next;
    return () => undefined;
  }),
  serverTimestamp: vi.fn(),
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/hooks/useGuidedLearningSession', () => ({
  useGuidedLearningSessionStudent: () => ({
    session: hookState.session,
    loading: false,
    error: null,
    submitResponse,
    periodKeys: [],
    contentPending: false,
    takeSeat: vi.fn(),
  }),
}));
vi.mock('@/hooks/useStudentAssignmentPointer', () => ({
  useStudentAssignmentPointer: () => hookState.pointer,
}));
vi.mock('@/hooks/useGuidedLearningProgress', () => ({
  useGuidedLearningProgress: () => ({ onStepEvent: vi.fn() }),
}));
vi.mock(
  '@/components/widgets/GuidedLearning/components/GuidedLearningPlayer',
  () => ({
    GuidedLearningPlayer: (props: Record<string, unknown>) => {
      playerProps.current = props;
      return <div data-testid="gl-player">Player</div>;
    },
  })
);

import { GuidedLearningStudentApp } from '@/components/guidedLearning/GuidedLearningStudentApp';

const session = (
  over: Partial<GuidedLearningSession> = {}
): GuidedLearningSession =>
  ({
    id: 'session-1',
    title: 'Cell parts',
    mode: 'structured',
    imageUrls: ['https://img/1.png'],
    publicSteps: [{ id: 'q1', xPct: 0, yPct: 0, imageIndex: 0 }],
    teacherUid: 't1',
    createdAt: 1,
    assignmentMode: 'submissions',
    classIds: ['A', 'B'],
    ...over,
  }) as GuidedLearningSession;

const signIn = (classIds: string[]) => {
  mockAuth.currentUser = {
    uid: 'stu-1',
    isAnonymous: false,
    getIdTokenResult: () =>
      Promise.resolve({ claims: { studentRole: true, classIds } }),
  };
};

async function firstSave(pick?: string): Promise<Record<string, unknown>> {
  render(<GuidedLearningStudentApp />);
  await waitFor(() => expect(listener.next).not.toBeNull());
  act(() => {
    listener.next?.({ exists: () => false, data: () => null });
  });
  if (pick) fireEvent.click(await screen.findByRole('button', { name: pick }));
  fireEvent.click(await screen.findByRole('button', { name: /^start/i }));
  await screen.findByTestId('gl-player');
  act(() => {
    (
      playerProps.current?.onAnswer as (
        id: string,
        a: string,
        c: boolean | null
      ) => void
    )('q1', 'a', null);
  });
  await waitFor(() => expect(submitResponse).toHaveBeenCalledTimes(1));
  return submitResponse.mock.calls[0][0] as Record<string, unknown>;
}

beforeEach(() => {
  vi.clearAllMocks();
  listener.next = null;
  playerProps.current = null;
  hookState.session = session();
  hookState.pointer = null;
  submitResponse.mockResolvedValue(undefined);
  window.history.replaceState({}, '', '/guided-learning/session-1');
});

describe('GuidedLearningStudentApp — the class a response carries', () => {
  it('sends the class from the student claim', async () => {
    signIn(['B', 'Z']);
    expect((await firstSave()).classId).toBe('B');
  });

  it('sends the first session class for a student in two of them', async () => {
    signIn(['B', 'A']);
    expect((await firstSave()).classId).toBe('A');
  });

  it('sends the class the activity was assigned to them in', async () => {
    signIn(['A', 'B']);
    hookState.pointer = { classId: 'B' };
    expect((await firstSave()).classId).toBe('B');
  });

  it('sends the class of the picked period', async () => {
    signIn(['A', 'B']);
    hookState.session = session({ periodNames: ['Period 1', 'Period 3'] });
    expect(await firstSave('Period 3')).toMatchObject({
      classId: 'B',
      classPeriod: 'Period 3',
    });
  });

  it('sends no class when none is shared', async () => {
    signIn(['Z']);
    expect(await firstSave()).not.toHaveProperty('classId');
  });

  it('sends no class for an anonymous student', async () => {
    mockAuth.currentUser = { uid: 'stu-1', isAnonymous: true };
    expect(await firstSave()).not.toHaveProperty('classId');
  });
});
