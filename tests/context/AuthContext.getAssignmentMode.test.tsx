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
import type { GlobalFeaturePermission } from '@/types';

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
  getDoc: vi.fn().mockResolvedValue({
    exists: () => false,
    data: () => undefined,
  }),
  setDoc: vi.fn().mockResolvedValue(undefined),
  onSnapshot: vi.fn(() => () => undefined),
}));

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

function buildFakeUser(): User {
  return {
    uid: 'test-uid',
    email: 'teacher@example.com',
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

interface CollectionRef {
  __path?: string;
}

function deliverGlobalPermissions(perms: GlobalFeaturePermission[]): void {
  vi.mocked(firestore.onSnapshot).mockImplementation((ref, onNext) => {
    const path = (ref as unknown as CollectionRef).__path ?? '';
    if (path.startsWith('beta_grants/')) {
      (onNext as unknown as (s: unknown) => void)({ data: () => undefined });
      return () => undefined;
    }
    if (path === 'global_permissions_public') {
      const snapshot = {
        forEach: (cb: (doc: { id: string; data: () => unknown }) => void) => {
          perms.forEach((p) => {
            cb({ id: p.featureId, data: () => p });
          });
        },
      };
      (onNext as unknown as (s: typeof snapshot) => void)(snapshot);
    }
    return () => undefined;
  });
}

async function mountWithPerms(perms: GlobalFeaturePermission[]): Promise<void> {
  ctxHolder.current = null;
  deliverGlobalPermissions(perms);

  const onAuthMock = vi.mocked(firebaseAuth.onAuthStateChanged);
  onAuthMock.mockImplementation(() => () => undefined);

  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  );

  const lastCall = onAuthMock.mock.calls[onAuthMock.mock.calls.length - 1];
  if (!lastCall) {
    throw new Error('onAuthStateChanged was never called');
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
    expect(ctxHolder.current).not.toBeNull();
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  ctxHolder.current = null;
});

describe('AuthContext — getAssignmentMode', () => {
  it("defaults to 'submissions' for every widget when no permission doc exists", async () => {
    await mountWithPerms([]);

    expect(getCtx().getAssignmentMode('quiz')).toBe('submissions');
    expect(getCtx().getAssignmentMode('videoActivity')).toBe('submissions');
    expect(getCtx().getAssignmentMode('miniApp')).toBe('submissions');
    expect(getCtx().getAssignmentMode('guidedLearning')).toBe('submissions');
  });

  it("defaults to 'submissions' when the permission doc has no config object", async () => {
    await mountWithPerms([
      {
        featureId: 'assignment-modes',
        accessLevel: 'public',
        betaUsers: [],
        enabled: true,
      },
    ]);

    expect(getCtx().getAssignmentMode('quiz')).toBe('submissions');
    expect(getCtx().getAssignmentMode('miniApp')).toBe('submissions');
  });

  it('gives Mini App submissions when the config turns them on', async () => {
    await mountWithPerms([
      {
        featureId: 'assignment-modes',
        accessLevel: 'public',
        betaUsers: [],
        enabled: true,
        config: { miniApp: 'submissions' },
      },
    ]);

    expect(getCtx().getAssignmentMode('miniApp')).toBe('submissions');
  });

  it('returns the configured mode per widget when set', async () => {
    await mountWithPerms([
      {
        featureId: 'assignment-modes',
        accessLevel: 'public',
        betaUsers: [],
        enabled: true,
        config: {
          quiz: 'view-only',
          miniApp: 'view-only',
          // videoActivity + guidedLearning intentionally absent — they
          // must fall through to 'submissions'.
        },
      },
    ]);

    expect(getCtx().getAssignmentMode('quiz')).toBe('view-only');
    expect(getCtx().getAssignmentMode('miniApp')).toBe('view-only');
    expect(getCtx().getAssignmentMode('videoActivity')).toBe('submissions');
    expect(getCtx().getAssignmentMode('guidedLearning')).toBe('submissions');
  });

  it('falls back when the config carries an unrecognized mode value', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await mountWithPerms([
      {
        featureId: 'assignment-modes',
        accessLevel: 'public',
        betaUsers: [],
        enabled: true,
        config: { quiz: 'review-only' as unknown as 'view-only' },
      },
    ]);

    expect(getCtx().getAssignmentMode('quiz')).toBe('submissions');
  });
});
