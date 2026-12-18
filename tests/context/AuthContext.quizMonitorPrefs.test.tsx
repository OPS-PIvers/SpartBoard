import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, waitFor } from '@testing-library/react';
import * as firebaseAuth from 'firebase/auth';
import * as firestore from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { auth } from '@/config/firebase';
import { AuthProvider } from '@/context/AuthContext';
import { useAuth } from '@/context/useAuth';
import type { AuthContextType } from '@/context/AuthContextValue';

vi.mock('firebase/auth', async () => {
  const actual =
    await vi.importActual<typeof import('firebase/auth')>('firebase/auth');
  return {
    ...actual,
    onAuthStateChanged: vi.fn(),
    signInWithPopup: vi.fn(),
    signInAnonymously: vi.fn(),
    signOut: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db: unknown, ...segments: string[]) => ({
    __path: segments.join('/'),
  })),
  collection: vi.fn((_db: unknown, ...segments: string[]) => ({
    __path: segments.join('/'),
  })),
  getDoc: vi.fn(),
  setDoc: vi.fn().mockResolvedValue(undefined),
  onSnapshot: vi.fn(() => () => undefined),
}));

interface DocRef {
  __path: string;
}

const ctxHolder: { current: AuthContextType | null } = { current: null };

const Probe: React.FC = () => {
  const ctx = useAuth();
  React.useEffect(() => {
    ctxHolder.current = ctx;
  });
  return null;
};

function getCtx(): AuthContextType {
  if (!ctxHolder.current) {
    throw new Error('AuthContext was never captured by the Probe');
  }
  return ctxHolder.current;
}

function buildFakeUser(uid = 'test-uid', email = 'teacher@example.com'): User {
  return {
    uid,
    email,
    displayName: 'Teacher',
    photoURL: null,
    emailVerified: true,
    isAnonymous: false,
    providerData: [],
    refreshToken: '',
    metadata: {},
    providerId: 'firebase',
    tenantId: null,
    delete: vi.fn(),
    getIdToken: vi.fn().mockResolvedValue('mock-id-token'),
    getIdTokenResult: vi.fn().mockResolvedValue({
      claims: {},
      authTime: '',
      issuedAtTime: '',
      expirationTime: '',
      signInProvider: '',
      signInSecondFactor: null,
      token: 'mock-id-token',
    }),
    reload: vi.fn(),
    toJSON: () => ({}),
    phoneNumber: null,
  };
}

type DocSnap = Awaited<ReturnType<typeof firestore.getDoc>>;

function setProfileDocData(data: Record<string, unknown> | null): void {
  vi.mocked(firestore.getDoc).mockImplementation((ref) => {
    const path = (ref as unknown as DocRef).__path ?? '';
    if (path.endsWith('userProfile/profile')) {
      if (data === null) {
        return Promise.resolve({
          exists: () => false,
          data: () => undefined,
        } as unknown as DocSnap);
      }
      return Promise.resolve({
        exists: () => true,
        data: () => data,
      } as unknown as DocSnap);
    }
    return Promise.resolve({
      exists: () => false,
      data: () => undefined,
    } as unknown as DocSnap);
  });
}

async function mountWithProfile(
  profile: Record<string, unknown> | null
): Promise<void> {
  ctxHolder.current = null;
  setProfileDocData(profile);

  vi.mocked(firestore.onSnapshot).mockImplementation(() => () => undefined);

  const onAuthMock = vi.mocked(firebaseAuth.onAuthStateChanged);
  onAuthMock.mockImplementation(() => () => undefined);

  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  );

  const lastCall = onAuthMock.mock.calls[onAuthMock.mock.calls.length - 1];
  if (!lastCall) {
    throw new Error(
      'onAuthStateChanged was never called — provider failed to mount'
    );
  }
  const listener = lastCall[1] as (u: User | null) => void;
  const user = buildFakeUser();
  Object.defineProperty(auth, 'currentUser', {
    configurable: true,
    writable: true,
    value: user,
  });

  act(() => {
    listener(user);
  });

  await waitFor(() => {
    expect(ctxHolder.current?.profileLoaded).toBe(true);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  ctxHolder.current = null;
  window.localStorage.clear();
  vi.mocked(firestore.setDoc).mockResolvedValue(undefined);
});

describe('AuthContext — quizMonitor account preferences', () => {
  describe('hydration', () => {
    it('falls back to defaults when the profile doc omits both fields', async () => {
      await mountWithProfile({
        selectedBuildings: ['high'],
        setupCompleted: true,
      });

      expect(getCtx().quizMonitorColorsEnabled).toBe(true);
      expect(getCtx().quizMonitorScoreDisplay).toBe('percent');
    });

    it('hydrates valid persisted values from the profile doc', async () => {
      await mountWithProfile({
        quizMonitorColorsEnabled: false,
        quizMonitorScoreDisplay: 'count',
      });

      expect(getCtx().quizMonitorColorsEnabled).toBe(false);
      expect(getCtx().quizMonitorScoreDisplay).toBe('count');
    });

    it('rejects a garbage scoreDisplay string and falls back to "percent"', async () => {
      await mountWithProfile({
        quizMonitorScoreDisplay: 'foobar',
      });

      expect(getCtx().quizMonitorScoreDisplay).toBe('percent');
      expect(getCtx().quizMonitorColorsEnabled).toBe(true);
    });
  });

  describe('updateAccountPreferences', () => {
    it('writes a sanitized payload — only the requested field, with merge:true', async () => {
      await mountWithProfile({
        quizMonitorColorsEnabled: true,
        quizMonitorScoreDisplay: 'percent',
      });

      vi.mocked(firestore.setDoc).mockClear();

      await act(async () => {
        await getCtx().updateAccountPreferences({
          quizMonitorScoreDisplay: 'hidden',
        });
      });

      const profileWrites = vi
        .mocked(firestore.setDoc)
        .mock.calls.filter(([ref]) =>
          (ref as unknown as DocRef).__path?.endsWith('userProfile/profile')
        );

      expect(profileWrites).toHaveLength(1);
      const [, payload, options] = profileWrites[0];
      expect(payload).toEqual({ quizMonitorScoreDisplay: 'hidden' });
      expect(options).toEqual({ merge: true });
    });

    it('does not bleed the previous call into the next call', async () => {
      await mountWithProfile(null);

      vi.mocked(firestore.setDoc).mockClear();

      await act(async () => {
        await getCtx().updateAccountPreferences({
          quizMonitorColorsEnabled: false,
        });
      });
      await act(async () => {
        await getCtx().updateAccountPreferences({
          quizMonitorScoreDisplay: 'count',
        });
      });

      const profileWrites = vi
        .mocked(firestore.setDoc)
        .mock.calls.filter(([ref]) =>
          (ref as unknown as DocRef).__path?.endsWith('userProfile/profile')
        );

      expect(profileWrites).toHaveLength(2);
      expect(profileWrites[0][1]).toEqual({ quizMonitorColorsEnabled: false });
      expect(profileWrites[1][1]).toEqual({ quizMonitorScoreDisplay: 'count' });
    });

    it('applies the optimistic state update before setDoc resolves', async () => {
      await mountWithProfile({
        quizMonitorColorsEnabled: true,
      });

      expect(getCtx().quizMonitorColorsEnabled).toBe(true);

      let resolveSetDoc: () => void = () => undefined;
      const pending = new Promise<void>((resolve) => {
        resolveSetDoc = resolve;
      });
      vi.mocked(firestore.setDoc).mockReturnValueOnce(pending);

      let pendingCall: Promise<void> = Promise.resolve();
      act(() => {
        pendingCall = getCtx().updateAccountPreferences({
          quizMonitorColorsEnabled: false,
        });
      });

      expect(getCtx().quizMonitorColorsEnabled).toBe(false);

      resolveSetDoc();
      await act(async () => {
        await pendingCall;
      });
    });

    it('rejects when setDoc rejects so callers can render a toast', async () => {
      await mountWithProfile(null);

      const failure = new Error('quota exceeded');
      vi.mocked(firestore.setDoc).mockRejectedValueOnce(failure);

      await expect(
        act(async () => {
          await getCtx().updateAccountPreferences({
            quizMonitorColorsEnabled: false,
          });
        })
      ).rejects.toBe(failure);
    });
  });
});
