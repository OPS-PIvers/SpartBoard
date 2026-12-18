import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, waitFor } from '@testing-library/react';
import * as firebaseAuth from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth } from '@/config/firebase';
import { AuthProvider } from '@/context/AuthContext';
import { useAuth } from '@/context/useAuth';
import type { AuthContextType } from '@/context/AuthContextValue';

vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

vi.mock('@/utils/googleOAuthRefresh', () => ({
  refreshAccessTokenViaBackend: vi
    .fn()
    .mockResolvedValue({ status: 'error', message: 'test-no-backend' }),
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

vi.mock('@/utils/googleDriveService', () => ({
  GoogleDriveService: class {
    hasExistingAppFolder = vi.fn().mockResolvedValue(false);
  },
}));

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

const GOOGLE_ACCESS_TOKEN_KEY = 'spart_google_access_token';
const GOOGLE_TOKEN_EXPIRY_KEY = 'spart_google_token_expiry';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';

const callsForScope = (scopes: string[], scope: string): number[] =>
  scopes.reduce<number[]>((acc, s, i) => {
    if (s.split(' ').some((p) => p === scope)) acc.push(i);
    return acc;
  }, []);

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

function stubGis(opts: {
  silentMode: 'token' | 'denied';
  interactiveMode?: 'token' | 'denied';
  capturedPrompts?: string[];
  capturedScopes?: string[];
  calls?: { prompt: string; scope: string }[];
}): void {
  const initTokenClient = vi.fn(
    (config: {
      scope: string;
      callback: (r: { access_token?: string; expires_in?: string }) => void;
      error_callback: () => void;
    }) => ({
      requestAccessToken: (overrides?: { prompt?: string }) => {
        const prompt = overrides?.prompt ?? '';
        opts.capturedScopes?.push(config.scope);
        opts.capturedPrompts?.push(prompt);
        opts.calls?.push({ prompt, scope: config.scope });
        const mode = prompt === 'none' ? opts.silentMode : opts.interactiveMode;
        if (mode === 'token') {
          config.callback({ access_token: 'scoped-token', expires_in: '3600' });
        } else {
          config.error_callback();
        }
      },
    })
  );
  vi.stubGlobal('google', {
    accounts: { oauth2: { initTokenClient } },
  });
}

async function mountSignedIn(email: string): Promise<void> {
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
  const user = buildFakeUser(email);
  Object.defineProperty(auth, 'currentUser', {
    configurable: true,
    writable: true,
    value: user,
  });
  act(() => {
    listener(user);
  });

  await waitFor(() => {
    expect(ctxHolder.current).not.toBeNull();
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  vi.clearAllMocks();
  ctxHolder.current = null;
  localStorage.clear();
  vi.stubEnv(
    'VITE_GOOGLE_CLIENT_ID',
    'test-client-id.apps.googleusercontent.com'
  );
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  localStorage.clear();
});

describe('AuthContext — ensureGoogleScope', () => {
  it('silent-hit: returns the token and persists it to localStorage + state', async () => {
    const capturedPrompts: string[] = [];
    const capturedScopes: string[] = [];
    stubGis({ silentMode: 'token', capturedPrompts, capturedScopes });
    await mountSignedIn('teacher@orono.k12.mn.us');

    let token: string | null = 'sentinel';
    await act(async () => {
      token = await getCtx().ensureGoogleScope('spreadsheets');
    });

    expect(token).toBe('scoped-token');
    expect(localStorage.getItem(GOOGLE_ACCESS_TOKEN_KEY)).toBe('scoped-token');
    expect(localStorage.getItem(GOOGLE_TOKEN_EXPIRY_KEY)).not.toBeNull();
    await waitFor(() => {
      expect(getCtx().googleAccessToken).toBe('scoped-token');
    });
    const sheetsCalls = callsForScope(capturedScopes, SHEETS_SCOPE);
    expect(sheetsCalls).toHaveLength(1);
    const i = sheetsCalls[0];
    expect(capturedPrompts[i]).toBe('none');
    const requested = capturedScopes[i].split(' ');
    expect(requested).toContain(DRIVE_SCOPE);
    expect(requested).toContain(SHEETS_SCOPE);
  });

  it('normalizes the calendar.readonly key to its full scope URL for GIS', async () => {
    const capturedPrompts: string[] = [];
    const capturedScopes: string[] = [];
    stubGis({ silentMode: 'token', capturedPrompts, capturedScopes });
    await mountSignedIn('teacher@orono.k12.mn.us');

    await act(async () => {
      await getCtx().ensureGoogleScope('calendar.readonly');
    });

    const calendarCalls = callsForScope(capturedScopes, CALENDAR_SCOPE);
    expect(calendarCalls).toHaveLength(1);
    const requested = capturedScopes[calendarCalls[0]].split(' ');
    expect(requested).toContain(DRIVE_SCOPE);
    expect(requested).toContain(CALENDAR_SCOPE);
  });

  it('drive.file (a login scope): early-returns the live token with NO GIS request / popup', async () => {
    localStorage.setItem(GOOGLE_ACCESS_TOKEN_KEY, 'existing-drive-token');
    localStorage.setItem(
      GOOGLE_TOKEN_EXPIRY_KEY,
      String(Date.now() + 3600_000)
    );
    const calls: { prompt: string; scope: string }[] = [];
    stubGis({ silentMode: 'denied', interactiveMode: 'denied', calls });
    await mountSignedIn('teacher@orono.k12.mn.us');

    await waitFor(() => {
      expect(getCtx().googleAccessToken).toBe('existing-drive-token');
    });

    let token: string | null = 'sentinel';
    await act(async () => {
      token = await getCtx().ensureGoogleScope('drive.file', {
        interactive: true,
      });
    });

    expect(token).toBe('existing-drive-token');
    expect(localStorage.getItem(GOOGLE_ACCESS_TOKEN_KEY)).toBe(
      'existing-drive-token'
    );
  });

  it('silent-miss WITHOUT interactive: returns null and never opens a popup', async () => {
    const capturedPrompts: string[] = [];
    const capturedScopes: string[] = [];
    stubGis({ silentMode: 'denied', capturedPrompts, capturedScopes });
    await mountSignedIn('newuser@example.com');

    let token: string | null = 'sentinel';
    await act(async () => {
      token = await getCtx().ensureGoogleScope('spreadsheets');
    });

    expect(token).toBeNull();
    expect(localStorage.getItem(GOOGLE_ACCESS_TOKEN_KEY)).toBeNull();
    const sheetsCalls = callsForScope(capturedScopes, SHEETS_SCOPE);
    expect(sheetsCalls).toHaveLength(1);
    expect(capturedPrompts[sheetsCalls[0]]).toBe('none');
  });

  it('interactive grant: opens the popup (prompt:"") directly — no silent pre-flight — and persists', async () => {
    const calls: { prompt: string; scope: string }[] = [];
    stubGis({
      silentMode: 'denied',
      interactiveMode: 'token',
      calls,
    });
    await mountSignedIn('newuser@example.com');

    let token: string | null = 'sentinel';
    await act(async () => {
      token = await getCtx().ensureGoogleScope('spreadsheets', {
        interactive: true,
      });
    });

    expect(token).toBe('scoped-token');
    expect(localStorage.getItem(GOOGLE_ACCESS_TOKEN_KEY)).toBe('scoped-token');
    const ensureScopePrompts = calls
      .filter((c) =>
        c.scope
          .split(' ')
          .some((s) => s === 'https://www.googleapis.com/auth/spreadsheets')
      )
      .map((c) => c.prompt);
    expect(ensureScopePrompts).toEqual(['']);
    expect(ensureScopePrompts).not.toContain('none');
  });

  it('decline: interactive popup dismissed → null, no throw, nothing persisted', async () => {
    const calls: { prompt: string; scope: string }[] = [];
    stubGis({
      silentMode: 'denied',
      interactiveMode: 'denied',
      calls,
    });
    await mountSignedIn('newuser@example.com');

    let token: string | null = 'sentinel';
    await act(async () => {
      token = await getCtx().ensureGoogleScope('spreadsheets', {
        interactive: true,
      });
    });

    expect(token).toBeNull();
    expect(localStorage.getItem(GOOGLE_ACCESS_TOKEN_KEY)).toBeNull();
    const ensureScopePrompts = calls
      .filter((c) =>
        // Exact scope membership in the space-separated scope list. Uses
        // `.some((s) => s === url)` rather than `.includes(url)`: CodeQL's
        // "Incomplete URL substring sanitization" rule flags `.includes` with a
        // URL literal even on arrays, and exact-equality is strictly more
        // correct anyway (no substring false-positives).
        c.scope
          .split(' ')
          .some((s) => s === 'https://www.googleapis.com/auth/spreadsheets')
      )
      .map((c) => c.prompt);
    expect(ensureScopePrompts).toEqual(['']);
  });

  it('no-strip across refresh: after a successful ensureGoogleScope, a later refreshGoogleToken re-mints the UNION (drive.file + spreadsheets)', async () => {
    const capturedPrompts: string[] = [];
    const capturedScopes: string[] = [];
    stubGis({ silentMode: 'token', capturedPrompts, capturedScopes });
    await mountSignedIn('teacher@orono.k12.mn.us');

    await act(async () => {
      await getCtx().ensureGoogleScope('spreadsheets');
    });

    const scopesBeforeRefresh = capturedScopes.length;
    let refreshed: string | null = null;
    await act(async () => {
      refreshed = await getCtx().refreshGoogleToken(true);
    });
    expect(refreshed).toBe('scoped-token');

    const refreshScopes = capturedScopes.slice(scopesBeforeRefresh);
    expect(refreshScopes.length).toBeGreaterThan(0);
    for (const scope of refreshScopes) {
      const parts = scope.split(' ');
      expect(parts).toContain('https://www.googleapis.com/auth/drive.file');
      expect(parts).toContain('https://www.googleapis.com/auth/spreadsheets');
    }
    expect(capturedPrompts.every((p) => p === 'none')).toBe(true);
  });

  it('no poison on silent-miss: a never-granted scope is NOT carried into subsequent drive.file-only refreshes', async () => {
    const calls: { prompt: string; scope: string }[] = [];
    stubGis({ silentMode: 'denied', calls });
    await mountSignedIn('newuser@example.com');

    let token: string | null = 'sentinel';
    await act(async () => {
      token = await getCtx().ensureGoogleScope('spreadsheets');
    });
    expect(token).toBeNull();

    const callsAfterEnsure = calls.length;

    await act(async () => {
      await getCtx().refreshGoogleToken(true);
    });

    const refreshScopes = calls.slice(callsAfterEnsure).map((c) => c.scope);
    expect(refreshScopes.length).toBeGreaterThan(0);
    for (const s of refreshScopes) {
      const parts = s.split(' ');
      expect(parts).toContain('https://www.googleapis.com/auth/drive.file');
      expect(parts).not.toContain(
        'https://www.googleapis.com/auth/spreadsheets'
      );
    }
  });

  it('early return: an already-granted-this-session scope returns the live token with NO GIS call', async () => {
    const calls: { prompt: string; scope: string }[] = [];
    stubGis({ silentMode: 'token', calls });
    await mountSignedIn('teacher@orono.k12.mn.us');

    await act(async () => {
      await getCtx().ensureGoogleScope('spreadsheets');
    });
    await waitFor(() => {
      expect(getCtx().googleAccessToken).toBe('scoped-token');
    });

    const ensureCallsBefore = calls.filter((c) =>
      c.scope
        .split(' ')
        .some((s) => s === 'https://www.googleapis.com/auth/spreadsheets')
    ).length;

    let token: string | null = 'sentinel';
    await act(async () => {
      token = await getCtx().ensureGoogleScope('spreadsheets', {
        interactive: true,
      });
    });

    expect(token).toBe('scoped-token');
    const ensureCallsAfter = calls.filter((c) =>
      c.scope
        .split(' ')
        .some((s) => s === 'https://www.googleapis.com/auth/spreadsheets')
    ).length;
    expect(ensureCallsAfter).toBe(ensureCallsBefore);
  });

  it('returns null cleanly when GIS is unavailable (no popup, no throw)', async () => {
    await mountSignedIn('teacher@orono.k12.mn.us');

    let token: string | null = 'sentinel';
    await act(async () => {
      token = await getCtx().ensureGoogleScope('calendar.readonly', {
        interactive: true,
      });
    });

    expect(token).toBeNull();
    expect(localStorage.getItem(GOOGLE_ACCESS_TOKEN_KEY)).toBeNull();
  });
});
