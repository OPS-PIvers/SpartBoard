// AB-469: a refused submit re-syncs the clock and retries once.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { GuidedLearningResponse, GuidedLearningSession } from '@/types';

type Snap = { exists: () => boolean; data: () => unknown };

const { mockAuth, hookState, submitResponse, listener, playerProps, confirm } =
  vi.hoisted(() => ({
    mockAuth: {
      authStateReady: vi.fn().mockResolvedValue(undefined),
      currentUser: { uid: 'stu-1', isAnonymous: true },
    },
    hookState: {
      session: null as import('@/types').GuidedLearningSession | null,
    },
    submitResponse: vi.fn(),
    listener: { next: null as ((s: Snap) => void) | null },
    playerProps: { current: null as Record<string, unknown> | null },
    confirm: vi.fn(),
  }));

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showAlert: vi.fn(),
    showConfirm: confirm,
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
  doc: vi.fn(),
  onSnapshot: vi.fn((_ref: unknown, next: (s: Snap) => void) => {
    listener.next = next;
    return () => undefined;
  }),
  serverTimestamp: vi.fn(),
}));

const { clock } = vi.hoisted(() => ({ clock: { now: 1000 } }));
vi.mock('@/utils/serverTime', async () => {
  const actual =
    await vi.importActual<typeof import('@/utils/serverTime')>(
      '@/utils/serverTime'
    );
  return {
    ...actual,
    syncServerTime: vi.fn(),
    resyncServerTime: () => {
      clock.now = 2000;
      return Promise.resolve();
    },
    getServerNow: () => clock.now,
  };
});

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
  useStudentAssignmentPointer: () => undefined,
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
): GuidedLearningSession => ({
  id: 'session-1',
  title: 'Cell parts',
  mode: 'structured',
  imageUrls: ['https://img/1.png'],
  publicSteps: [
    { id: 's1', xPct: 0, yPct: 0, imageIndex: 0, interactionType: 'tooltip' },
    {
      id: 'q1',
      xPct: 0,
      yPct: 0,
      imageIndex: 0,
      interactionType: 'question',
    },
    {
      id: 'q2',
      xPct: 0,
      yPct: 0,
      imageIndex: 0,
      interactionType: 'question',
    },
  ],
  teacherUid: 't1',
  createdAt: 1,
  assignmentMode: 'submissions',
  playerV2: true,
  ...over,
});

const reachEnd = () =>
  act(() => {
    (playerProps.current?.onReachedEnd as () => void)();
  });

async function startPlayer() {
  render(<GuidedLearningStudentApp />);
  await waitFor(() => expect(listener.next).not.toBeNull());
  act(() => {
    listener.next?.({ exists: () => false, data: () => null });
  });
  fireEvent.click(await screen.findByRole('button', { name: /^start/i }));
  await screen.findByTestId('gl-player');
}

beforeEach(() => {
  vi.clearAllMocks();
  listener.next = null;
  playerProps.current = null;
  hookState.session = session();
  submitResponse.mockResolvedValue(undefined);
  confirm.mockResolvedValue(true);
  window.history.replaceState({}, '', '/guided-learning/session-1');
});

describe('GuidedLearningStudentApp submit clock retry', () => {
  it('re-syncs the clock and retries once when the first submit is refused', async () => {
    clock.now = 1000;
    submitResponse.mockRejectedValueOnce({ code: 'permission-denied' });
    await startPlayer();
    reachEnd();
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(
      await screen.findByText('Your responses have been submitted.')
    ).toBeInTheDocument();
    expect(
      submitResponse.mock.calls.map(
        ([r]) => (r as GuidedLearningResponse).completedAt
      )
    ).toEqual([1000, 2000]);
  });

  it('stops after two refusals and shows the submit error', async () => {
    submitResponse.mockRejectedValue({ code: 'permission-denied' });
    await startPlayer();
    reachEnd();
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't submit"
    );
    expect(submitResponse).toHaveBeenCalledTimes(2);
  });

  it('does not retry an error that is not a refusal', async () => {
    submitResponse.mockRejectedValue({ code: 'unavailable' });
    await startPlayer();
    reachEnd();
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't submit"
    );
    expect(submitResponse).toHaveBeenCalledTimes(1);
  });

  it('does not retry once the close time has passed', async () => {
    clock.now = Date.now();
    hookState.session = session({ closeAt: Date.now() + 60_000 });
    submitResponse.mockRejectedValue({ code: 'permission-denied' });
    await startPlayer();
    clock.now = Date.now() + 120_000;
    reachEnd();
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(submitResponse).toHaveBeenCalledTimes(1));
  });
});
