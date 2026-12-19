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
import type { AppSettings, ResultsProtection } from '@/types';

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
  query: vi.fn((collectionRef: unknown) => collectionRef),
  limit: vi.fn(() => ({})),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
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

function buildFakeUser(uid = 'test-uid', email = 'admin@example.com'): User {
  return {
    uid,
    email,
    displayName: 'Admin',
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
type QuerySnap = Awaited<ReturnType<typeof firestore.getDocs>>;

function installAdminFirestore(initialAppSettings: AppSettings): {
  pushAppSettings: (data: AppSettings) => void;
} {
  vi.mocked(firestore.getDoc).mockImplementation((ref) => {
    const path = (ref as unknown as DocRef).__path ?? '';
    if (path.startsWith('admins/')) {
      return Promise.resolve({
        exists: () => true,
        data: () => ({}),
      } as unknown as DocSnap);
    }
    return Promise.resolve({
      exists: () => false,
      data: () => undefined,
    } as unknown as DocSnap);
  });

  vi.mocked(firestore.getDocs).mockResolvedValue({
    empty: true,
    size: 0,
  } as unknown as QuerySnap);

  let appSettingsListener: ((snap: unknown) => void) | null = null;
  vi.mocked(firestore.onSnapshot).mockImplementation(
    (refOrQuery: unknown, ...rest: unknown[]) => {
      const path = (refOrQuery as DocRef).__path ?? '';
      if (path === 'admin_settings/app_settings') {
        appSettingsListener = rest[0] as (snap: unknown) => void;
        void Promise.resolve().then(() => {
          if (appSettingsListener) {
            appSettingsListener({
              exists: () => true,
              data: () => initialAppSettings,
            });
          }
        });
      }
      return () => undefined;
    }
  );

  return {
    pushAppSettings: (data: AppSettings): void => {
      if (!appSettingsListener) {
        throw new Error(
          'app_settings onSnapshot listener never registered — admin gate may not have opened'
        );
      }
      appSettingsListener({
        exists: () => true,
        data: () => data,
      });
    },
  };
}

async function mountAsAdmin(
  initialAppSettings: AppSettings
): Promise<{ pushAppSettings: (data: AppSettings) => void }> {
  ctxHolder.current = null;
  const handle = installAdminFirestore(initialAppSettings);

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
    expect(ctxHolder.current?.isAdmin).toBe(true);
    expect(ctxHolder.current?.appSettings?.geminiDailyLimit).toBe(
      initialAppSettings.geminiDailyLimit
    );
  });

  return handle;
}

beforeEach(() => {
  vi.clearAllMocks();
  ctxHolder.current = null;
  window.localStorage.clear();
  vi.mocked(firestore.setDoc).mockResolvedValue(undefined);
});

describe('AuthContext — updateAppSettings with lastResultsProtection', () => {
  it('persists lastResultsProtection through the generic Partial<AppSettings> merge', async () => {
    const { pushAppSettings } = await mountAsAdmin({
      geminiDailyLimit: 50,
    });

    vi.mocked(firestore.setDoc).mockClear();

    const protection: ResultsProtection = {
      watermarkEnabled: true,
      tabWarningEnabled: true,
      tabWarningThreshold: 5,
    };

    await act(async () => {
      await getCtx().updateAppSettings({ lastResultsProtection: protection });
    });

    const appSettingsWrites = vi
      .mocked(firestore.setDoc)
      .mock.calls.filter(
        ([ref]) =>
          (ref as unknown as DocRef).__path === 'admin_settings/app_settings'
      );

    expect(appSettingsWrites).toHaveLength(1);
    const [, payload, options] = appSettingsWrites[0];
    expect(payload).toEqual({ lastResultsProtection: protection });
    expect(options).toEqual({ merge: true });

    act(() => {
      pushAppSettings({
        geminiDailyLimit: 50,
        lastResultsProtection: protection,
      });
    });

    await waitFor(() => {
      expect(getCtx().appSettings?.lastResultsProtection).toEqual(protection);
      expect(getCtx().appSettings?.geminiDailyLimit).toBe(50);
    });
  });
});
