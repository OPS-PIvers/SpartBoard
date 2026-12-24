/* eslint-disable @typescript-eslint/require-await -- act() is typed
   to accept an async callback; passing synchronous bodies is idiomatic
   for dispatching listener calls that trigger React state updates. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import * as firebaseAuth from 'firebase/auth';
import { auth } from '@/config/firebase';
import { StudentAuthProvider } from '@/context/StudentAuthContext';
import { useStudentAuth } from '@/context/useStudentAuth';
import { isStudentSessionStale } from '@/hooks/useStudentIdleTimeout';
import {
  __resetQuizDraftStoreForTests,
  keepQuizDrafts,
  quizDraftKey,
} from '@/components/quiz/quizDraftStore';

vi.mock('@/hooks/useStudentIdleTimeout', async () => {
  const actual = await vi.importActual<
    typeof import('@/hooks/useStudentIdleTimeout')
  >('@/hooks/useStudentIdleTimeout');
  return {
    ...actual,
    isStudentSessionStale: vi.fn(actual.isStudentSessionStale),
    useStudentIdleTimeout: vi.fn(() => ({ warning: false })),
  };
});

vi.mock('firebase/auth', () => ({
  onIdTokenChanged: vi.fn(),
  signOut: vi.fn().mockResolvedValue(undefined),
}));

type IdTokenListener = (user: unknown) => void;

interface MockClaims {
  studentRole?: unknown;
  orgId?: unknown;
  classIds?: unknown;
  email?: string;
  email_verified?: boolean;
}

function buildMockUser(uid: string, claims: MockClaims) {
  return {
    uid,
    getIdTokenResult: vi.fn().mockResolvedValue({ claims }),
  };
}

function captureListener(): IdTokenListener {
  const onIdTokenChangedMock = vi.mocked(firebaseAuth.onIdTokenChanged);
  const lastCall =
    onIdTokenChangedMock.mock.calls[onIdTokenChangedMock.mock.calls.length - 1];
  if (!lastCall) {
    throw new Error('onIdTokenChanged was never called by the provider');
  }
  return lastCall[1] as IdTokenListener;
}

const Probe: React.FC = () => {
  const { status, pseudonymUid, orgId, classIds } = useStudentAuth();
  return (
    <div>
      <span data-testid="status">{status}</span>
      <span data-testid="uid">{pseudonymUid ?? ''}</span>
      <span data-testid="org">{orgId ?? ''}</span>
      <span data-testid="classes">{classIds.join(',')}</span>
    </div>
  );
};

function renderProvider() {
  return render(
    <StudentAuthProvider>
      <Probe />
    </StudentAuthProvider>
  );
}

const assign = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(firebaseAuth.onIdTokenChanged).mockImplementation(() => vi.fn());
  Object.defineProperty(auth, 'currentUser', {
    configurable: true,
    writable: true,
    value: null,
  });
  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...window.location, pathname: '/', assign },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('StudentAuthContext — claim validation', () => {
  it('rejects a user whose token is missing classIds and signs out', async () => {
    renderProvider();
    const listener = captureListener();

    const user = buildMockUser('pseudo-1', {
      studentRole: true,
      orgId: 'org-1',
      classIds: undefined,
    });
    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      writable: true,
      value: user,
    });

    await act(async () => {
      listener(user);
    });

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('unauthenticated');
    });
    expect(firebaseAuth.signOut).toHaveBeenCalledTimes(1);
    expect(firebaseAuth.signOut).toHaveBeenCalledWith(auth);
    expect(screen.getByTestId('uid').textContent).toBe('');
    expect(screen.getByTestId('org').textContent).toBe('');
    expect(screen.getByTestId('classes').textContent).toBe('');
  });

  it('rejects a user whose token is missing studentRole and signs out', async () => {
    renderProvider();
    const listener = captureListener();

    const user = buildMockUser('pseudo-2', {
      studentRole: undefined,
      orgId: 'org-1',
      classIds: ['c-1'],
    });
    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      writable: true,
      value: user,
    });

    await act(async () => {
      listener(user);
    });

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('unauthenticated');
    });
    expect(firebaseAuth.signOut).toHaveBeenCalledTimes(1);
    expect(firebaseAuth.signOut).toHaveBeenCalledWith(auth);
  });

  it('sends a signed-in staff member to the student sign-in without signing them out', async () => {
    window.location.pathname = '/my-assignments';
    renderProvider();
    const listener = captureListener();
    const user = buildMockUser('teacher-1', {
      email: 'pat@orono.k12.mn.us',
      email_verified: true,
    });
    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      writable: true,
      value: user,
    });

    await act(async () => {
      listener(user);
    });

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('unauthenticated');
    });
    expect(assign).toHaveBeenCalledWith('/student/login?reason=invalid-claims');
    expect(firebaseAuth.signOut).not.toHaveBeenCalled();
  });

  it('rejects an empty classIds array and signs out', async () => {
    renderProvider();
    const listener = captureListener();

    const user = buildMockUser('pseudo-3', {
      studentRole: true,
      orgId: 'org-1',
      classIds: [],
    });
    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      writable: true,
      value: user,
    });

    await act(async () => {
      listener(user);
    });

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('unauthenticated');
    });
    expect(firebaseAuth.signOut).toHaveBeenCalledTimes(1);
    expect(firebaseAuth.signOut).toHaveBeenCalledWith(auth);
  });

  it('rejects a user whose orgId claim is empty and signs out', async () => {
    renderProvider();
    const listener = captureListener();

    const user = buildMockUser('pseudo-4', {
      studentRole: true,
      orgId: '',
      classIds: ['c-1'],
    });
    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      writable: true,
      value: user,
    });

    await act(async () => {
      listener(user);
    });

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('unauthenticated');
    });
    expect(firebaseAuth.signOut).toHaveBeenCalledTimes(1);
  });

  it('rejects a user whose classIds contains a non-string element and signs out', async () => {
    renderProvider();
    const listener = captureListener();

    const user = buildMockUser('pseudo-5', {
      studentRole: true,
      orgId: 'org-1',
      classIds: ['c-1', 42],
    });
    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      writable: true,
      value: user,
    });

    await act(async () => {
      listener(user);
    });

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('unauthenticated');
    });
    expect(firebaseAuth.signOut).toHaveBeenCalledTimes(1);
  });

  it('exposes pseudonym + claims when the token is valid', async () => {
    renderProvider();
    const listener = captureListener();

    const user = buildMockUser('pseudo-good', {
      studentRole: true,
      orgId: 'org-1',
      classIds: ['c-1', 'c-2'],
    });
    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      writable: true,
      value: user,
    });

    await act(async () => {
      listener(user);
    });

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('authenticated');
    });
    expect(firebaseAuth.signOut).not.toHaveBeenCalled();
    expect(screen.getByTestId('uid').textContent).toBe('pseudo-good');
    expect(screen.getByTestId('org').textContent).toBe('org-1');
    expect(screen.getByTestId('classes').textContent).toBe('c-1,c-2');
  });

  it('signs out when a token refresh drops the classIds claim', async () => {
    renderProvider();
    const listener = captureListener();

    const goodUser = buildMockUser('pseudo-refresh', {
      studentRole: true,
      orgId: 'org-1',
      classIds: ['c-1'],
    });
    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      writable: true,
      value: goodUser,
    });

    await act(async () => {
      listener(goodUser);
    });

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('authenticated');
    });
    expect(firebaseAuth.signOut).not.toHaveBeenCalled();

    const refreshedUser = buildMockUser('pseudo-refresh', {
      studentRole: true,
      orgId: 'org-1',
      classIds: undefined,
    });
    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      writable: true,
      value: refreshedUser,
    });

    await act(async () => {
      listener(refreshedUser);
    });

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('unauthenticated');
    });
    expect(firebaseAuth.signOut).toHaveBeenCalledTimes(1);
    expect(firebaseAuth.signOut).toHaveBeenCalledWith(auth);
  });

  it('transitions to unauthenticated when the user signs out (null user)', async () => {
    renderProvider();
    const listener = captureListener();

    await act(async () => {
      listener(null);
    });

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('unauthenticated');
    });
    expect(firebaseAuth.signOut).not.toHaveBeenCalled();
  });
});

const KEY_PREFIX = 'spartboard:quiz-draft:';
const keptKeys = () =>
  Object.keys(localStorage).filter((k) => k.startsWith(KEY_PREFIX));
const keepFor = (uid: string) =>
  keepQuizDrafts(
    quizDraftKey('quiz-1', uid, 1, 0, uid, true),
    { q1: `Unsent answer from ${uid}` },
    { q1: Date.now() },
    () => undefined
  );
const validStudent = (uid: string) =>
  buildMockUser(uid, {
    studentRole: true,
    orgId: 'org-1',
    classIds: ['c-1'],
  });
const signIn = async (user: unknown) => {
  Object.defineProperty(auth, 'currentUser', {
    configurable: true,
    writable: true,
    value: user,
  });
  const listener = captureListener();
  await act(async () => {
    listener(user);
  });
};

describe('StudentAuthContext — kept quiz answers on a shared device', () => {
  beforeEach(() => {
    __resetQuizDraftStoreForTests();
  });

  it("clears the student's kept quiz answers when they sign out", async () => {
    keepFor('pseudo-good');
    expect(keptKeys()).toHaveLength(1);

    const SignOutProbe: React.FC = () => {
      const { signOut } = useStudentAuth();
      return (
        <button type="button" onClick={() => void signOut()}>
          Sign out
        </button>
      );
    };
    render(
      <StudentAuthProvider>
        <SignOutProbe />
      </StudentAuthProvider>
    );
    await act(async () => {
      screen.getByRole('button', { name: 'Sign out' }).click();
    });

    expect(firebaseAuth.signOut).toHaveBeenCalledWith(auth);
    expect(keptKeys()).toHaveLength(0);
  });

  it("drops another student's kept answers at sign-in and keeps this student's", async () => {
    keepFor('pseudo-earlier');
    keepFor('pseudo-good');
    expect(keptKeys()).toHaveLength(2);

    renderProvider();
    await signIn(validStudent('pseudo-good'));

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('authenticated');
    });
    expect(keptKeys()).toEqual([
      `${KEY_PREFIX}quiz-1/pseudo-good/1/0/pseudo-good`,
    ]);
  });

  it('keeps kept answers when the claims check fails (e.g. offline)', async () => {
    keepFor('pseudo-good');
    renderProvider();
    await signIn({
      uid: 'pseudo-good',
      getIdTokenResult: vi.fn().mockRejectedValue(new Error('offline')),
    });

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('unauthenticated');
    });
    expect(keptKeys()).toHaveLength(1);
  });

  it('keeps unsent answers when an idle session is signed out', async () => {
    keepFor('pseudo-good');
    vi.mocked(isStudentSessionStale).mockResolvedValueOnce(true);
    renderProvider();
    await signIn(validStudent('pseudo-good'));

    await waitFor(() => {
      expect(firebaseAuth.signOut).toHaveBeenCalledWith(auth);
    });
    expect(keptKeys()).toHaveLength(1);
  });

  it('clears kept answers when the account is not a student', async () => {
    keepFor('pseudo-good');
    renderProvider();
    await signIn(buildMockUser('pseudo-good', { orgId: 'org-1' }));

    await waitFor(() => {
      expect(firebaseAuth.signOut).toHaveBeenCalledWith(auth);
    });
    expect(keptKeys()).toHaveLength(0);
  });
});
