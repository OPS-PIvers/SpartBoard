import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import * as firebaseAuth from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth } from '@/config/firebase';
import { AuthProvider } from '@/context/AuthContext';
import { useAuth } from '@/context/useAuth';
import type { AuthContextType } from '@/context/AuthContextValue';
import { refreshAccessTokenViaBackend } from '@/utils/googleOAuthRefresh';

// A teacher with a stored server grant renews the Drive token without the GIS popup.

vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

vi.mock('@/utils/googleOAuthRefresh', () => ({
  refreshAccessTokenViaBackend: vi.fn(),
  requestAndExchangeAuthCode: vi.fn(),
  revokeBackendRefreshToken: vi.fn().mockResolvedValue(undefined),
}));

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
  getDoc: vi
    .fn()
    .mockResolvedValue({ exists: () => false, data: () => undefined }),
  getDocs: vi.fn().mockResolvedValue({ empty: true, docs: [] }),
  setDoc: vi.fn().mockResolvedValue(undefined),
  onSnapshot: vi.fn(() => () => undefined),
  limit: vi.fn(() => ({})),
  query: vi.fn(() => ({})),
}));

const TOKEN_KEY = 'spart_google_access_token';
const EXPIRY_KEY = 'spart_google_token_expiry';
const MINUTE = 60 * 1000;

const ctxHolder: { current: AuthContextType | null } = { current: null };

const Probe: React.FC = () => {
  const ctx = useAuth();
  React.useEffect(() => {
    ctxHolder.current = ctx;
  });
  return null;
};

function getCtx(): AuthContextType {
  if (!ctxHolder.current) throw new Error('AuthContext never captured');
  return ctxHolder.current;
}

function buildFakeUser(email: string): User {
  return {
    uid: 'test-uid',
    email,
    displayName: 'Test',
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

// GIS stub whose outcome is decided per call so a test can fail the
// pre-expiry attempts and succeed only afterwards.
const requestAccessToken = vi.fn();
function stubGis(shouldSucceed: () => boolean): void {
  requestAccessToken.mockReset();
  const initTokenClient = vi.fn(
    (config: {
      callback: (r: { access_token?: string; expires_in?: string }) => void;
      error_callback: () => void;
    }) => ({
      requestAccessToken: (...args: unknown[]) => {
        requestAccessToken(...args);
        if (shouldSucceed()) {
          config.callback({ access_token: 'fresh-token', expires_in: '3600' });
        } else {
          config.error_callback();
        }
      },
    })
  );
  vi.stubGlobal('google', { accounts: { oauth2: { initTokenClient } } });
}

async function mountSignedIn(): Promise<void> {
  ctxHolder.current = null;
  const onAuthMock = vi.mocked(firebaseAuth.onAuthStateChanged);
  onAuthMock.mockImplementation(() => () => undefined);

  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  );

  const lastCall = onAuthMock.mock.calls[onAuthMock.mock.calls.length - 1];
  if (!lastCall) throw new Error('onAuthStateChanged was never called');
  const listener = lastCall[1] as (u: User | null) => void;
  const user = buildFakeUser('teacher@example.com');
  Object.defineProperty(auth, 'currentUser', {
    configurable: true,
    writable: true,
    value: user,
  });
  await act(async () => {
    listener(user);
    await Promise.resolve();
  });
  expect(ctxHolder.current).not.toBeNull();
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function seedToken(expiresInMs: number): void {
  localStorage.setItem(TOKEN_KEY, 'stored-token');
  localStorage.setItem(EXPIRY_KEY, String(Date.now() + expiresInMs));
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  vi.mocked(refreshAccessTokenViaBackend).mockResolvedValue({
    status: 'ok',
    token: 'backend-token',
    expiresIn: 3600,
  });
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-04T08:00:00Z'));
  vi.stubEnv(
    'VITE_GOOGLE_CLIENT_ID',
    'test-client-id.apps.googleusercontent.com'
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const PROBE_KEY = 'spart_offline_grant_probed';

describe('AuthContext - server-first Drive token refresh', () => {
  it('renews from the stored grant without opening the GIS popup', async () => {
    sessionStorage.setItem(PROBE_KEY, 'test-uid:present');
    seedToken(30 * MINUTE);
    stubGis(() => true);
    await mountSignedIn();

    await advance(21 * MINUTE);

    expect(refreshAccessTokenViaBackend).toHaveBeenCalledTimes(1);
    expect(requestAccessToken).not.toHaveBeenCalled();
    expect(getCtx().googleAccessToken).toBe('backend-token');
    expect(localStorage.getItem(TOKEN_KEY)).toBe('backend-token');
  });

  it('keeps GIS first when no stored grant is known', async () => {
    sessionStorage.setItem(PROBE_KEY, 'test-uid:missing');
    seedToken(30 * MINUTE);
    stubGis(() => true);
    await mountSignedIn();

    await advance(21 * MINUTE);

    expect(requestAccessToken).toHaveBeenCalledTimes(1);
    expect(refreshAccessTokenViaBackend).not.toHaveBeenCalled();
    expect(getCtx().googleAccessToken).toBe('fresh-token');
  });

  it('falls back to GIS once when the stored grant was revoked', async () => {
    sessionStorage.setItem(PROBE_KEY, 'test-uid:present');
    vi.mocked(refreshAccessTokenViaBackend).mockResolvedValue({
      status: 'needs-consent',
      cause: 'invalid_grant',
    });
    seedToken(30 * MINUTE);
    stubGis(() => true);
    await mountSignedIn();

    await advance(21 * MINUTE);

    expect(refreshAccessTokenViaBackend).toHaveBeenCalledTimes(1);
    expect(requestAccessToken).toHaveBeenCalledTimes(1);
    expect(getCtx().googleAccessToken).toBe('fresh-token');
    expect(sessionStorage.getItem(PROBE_KEY)).toBe('test-uid:missing');
    expect(getCtx().offlineGrantPresent).toBe(false);
  });

  it('keeps GIS first once a Sheets scope was added this session', async () => {
    sessionStorage.setItem(PROBE_KEY, 'test-uid:present');
    seedToken(2 * 60 * MINUTE);
    stubGis(() => true);
    await mountSignedIn();
    await act(async () => {
      await getCtx().ensureGoogleScope('spreadsheets');
    });
    vi.mocked(refreshAccessTokenViaBackend).mockClear();
    requestAccessToken.mockClear();

    await advance(52 * MINUTE);

    expect(requestAccessToken).toHaveBeenCalledTimes(1);
    expect(refreshAccessTokenViaBackend).not.toHaveBeenCalled();
  });
});
