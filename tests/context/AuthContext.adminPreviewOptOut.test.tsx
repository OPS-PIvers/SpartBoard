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
  getDoc: vi.fn(),
  setDoc: vi.fn().mockResolvedValue(undefined),
  onSnapshot: vi.fn(() => () => undefined),
  // Silences "No 'X' export defined on the firebase/firestore mock" stderr
  // noise from the returning-user probe at AuthContext.tsx:~1217.
  getDocs: vi.fn().mockResolvedValue({ empty: true, docs: [] }),
  query: vi.fn((c: unknown) => c),
  limit: vi.fn(() => undefined),
}));

let roles: Record<string, unknown> | null = null;

const ctxHolder: { current: AuthContextType | null } = { current: null };

const Probe: React.FC = () => {
  const ctx = useAuth();
  React.useEffect(() => {
    ctxHolder.current = ctx;
  });
  return null;
};

function getCtx(): AuthContextType {
  if (!ctxHolder.current) throw new Error('AuthContext not captured');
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

interface DocRef {
  __path?: string;
}
interface CollectionRef {
  __path?: string;
}

type DocSnap = Awaited<ReturnType<typeof firestore.getDoc>>;

function setupGetDoc(opts: {
  adminEmail: string | null;
  selectedBuildings: string[];
}): void {
  vi.mocked(firestore.getDoc).mockImplementation((ref) => {
    const path = (ref as unknown as DocRef).__path ?? '';
    if (path.endsWith('userProfile/profile')) {
      return Promise.resolve({
        exists: () => true,
        data: () => ({ selectedBuildings: opts.selectedBuildings }),
      } as unknown as DocSnap);
    }
    const isAdminLookup =
      opts.adminEmail !== null &&
      path === `admins/${opts.adminEmail.toLowerCase()}`;
    return Promise.resolve({
      exists: () => isAdminLookup,
      data: () => (isAdminLookup ? {} : undefined),
    } as unknown as DocSnap);
  });
}

function deliverPermissions(
  perms: GlobalFeaturePermission[],
  grants: Record<string, unknown> | undefined
): void {
  vi.mocked(firestore.onSnapshot).mockImplementation((ref, onNext) => {
    const path = (ref as unknown as CollectionRef).__path ?? '';
    if (path === 'admin_settings/user_roles') {
      (onNext as unknown as (s: unknown) => void)({
        exists: () => roles !== null,
        data: () => roles,
      });
      return () => undefined;
    }
    if (path.startsWith('beta_grants/')) {
      (onNext as unknown as (s: unknown) => void)({ data: () => grants });
      return () => undefined;
    }
    // Admins read the originals; everyone else the stripped mirror.
    const stripped = path === 'global_permissions_public';
    if (stripped || path === 'global_permissions') {
      const snapshot = {
        docs: perms.map((p) => ({
          id: p.featureId,
          data: () =>
            stripped ? { ...p, betaUsers: [], excludedUsers: undefined } : p,
        })),
        forEach: (cb: (doc: { id: string; data: () => unknown }) => void) => {
          snapshot.docs.forEach(cb);
        },
      };
      (onNext as unknown as (s: typeof snapshot) => void)(snapshot);
    }
    return () => undefined;
  });
}

async function mountAs(opts: {
  email: string;
  isAdmin: boolean;
  perms: GlobalFeaturePermission[];
  grants?: Record<string, unknown>;
}): Promise<void> {
  ctxHolder.current = null;
  setupGetDoc({
    adminEmail: opts.isAdmin ? opts.email : null,
    selectedBuildings: [],
  });
  deliverPermissions(opts.perms, opts.grants);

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
  const user = buildFakeUser(opts.email);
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
    expect(ctxHolder.current?.isAdmin).not.toBeNull();
    expect(ctxHolder.current?.profileLoaded).toBe(true);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  roles = null;
  ctxHolder.current = null;
});

const preview = (
  over: Partial<GlobalFeaturePermission> = {}
): GlobalFeaturePermission => ({
  featureId: 'assignment-page',
  accessLevel: 'beta',
  betaUsers: [],
  enabled: true,
  userOptIn: true,
  ...over,
});

describe('AuthContext: an admin follows their own switch on opt-in previews', () => {
  it('turns an opt-in preview off for an admin who left it', async () => {
    await mountAs({
      email: 'boss@example.com',
      isAdmin: true,
      perms: [preview()],
    });
    await waitFor(() => expect(getCtx().globalPermissionsLoaded).toBe(true));
    expect(getCtx().canAccessFeature('assignment-page')).toBe(false);
  });

  it('keeps it on for an admin who joined it', async () => {
    await mountAs({
      email: 'Boss@Example.com',
      isAdmin: true,
      perms: [preview({ betaUsers: ['boss@example.com'] })],
    });
    await waitFor(() =>
      expect(getCtx().canAccessFeature('assignment-page')).toBe(true)
    );
  });

  it('still lets an admin through a Beta preview teachers cannot switch', async () => {
    await mountAs({
      email: 'boss@example.com',
      isAdmin: true,
      perms: [preview({ userOptIn: false })],
    });
    await waitFor(() =>
      expect(getCtx().canAccessFeature('assignment-page')).toBe(true)
    );
  });

  it('still lets an admin through an admin-only preview', async () => {
    await mountAs({
      email: 'boss@example.com',
      isAdmin: true,
      perms: [preview({ accessLevel: 'admin', userOptIn: true })],
    });
    await waitFor(() =>
      expect(getCtx().canAccessFeature('assignment-page')).toBe(true)
    );
  });

  it('turns it off for an admin on the beta teachers role who left it', async () => {
    roles = { betaTeachers: ['boss@example.com'] };
    await mountAs({
      email: 'boss@example.com',
      isAdmin: true,
      perms: [
        preview(),
        preview({ featureId: 'assigned-tab', betaUsers: ['boss@example.com'] }),
      ],
    });
    await waitFor(() =>
      expect(getCtx().canAccessFeature('assigned-tab')).toBe(true)
    );
    expect(getCtx().canAccessFeature('assignment-page')).toBe(false);
  });

  it('turns it off for a beta teachers role teacher who left it', async () => {
    roles = { betaTeachers: ['teacher@example.com'] };
    await mountAs({
      email: 'teacher@example.com',
      isAdmin: false,
      perms: [preview(), preview({ featureId: 'assigned-tab' })],
      grants: { global: ['assigned-tab'] },
    });
    await waitFor(() =>
      expect(getCtx().canAccessFeature('assigned-tab')).toBe(true)
    );
    expect(getCtx().canAccessFeature('assignment-page')).toBe(false);
  });
});
