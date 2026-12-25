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
type QuerySnap = Awaited<ReturnType<typeof firestore.getDocs>>;

interface FakeData {
  profile: Record<string, unknown> | null;
  rootUser: Record<string, unknown> | null;
  hasDashboard: boolean;
}

function installFirestoreFakes(data: FakeData): void {
  vi.mocked(firestore.getDoc).mockImplementation((ref) => {
    const path = (ref as unknown as DocRef).__path ?? '';
    if (path.endsWith('userProfile/profile')) {
      if (data.profile === null) {
        return Promise.resolve({
          exists: () => false,
          data: () => undefined,
        } as unknown as DocSnap);
      }
      const captured = data.profile;
      return Promise.resolve({
        exists: () => true,
        data: () => captured,
      } as unknown as DocSnap);
    }
    if (/^users\/[^/]+$/.test(path)) {
      if (data.rootUser === null) {
        return Promise.resolve({
          exists: () => false,
          data: () => undefined,
        } as unknown as DocSnap);
      }
      const captured = data.rootUser;
      return Promise.resolve({
        exists: () => true,
        data: () => captured,
      } as unknown as DocSnap);
    }
    return Promise.resolve({
      exists: () => false,
      data: () => undefined,
    } as unknown as DocSnap);
  });

  vi.mocked(firestore.getDocs).mockImplementation(() => {
    return Promise.resolve({
      empty: !data.hasDashboard,
      size: data.hasDashboard ? 1 : 0,
    } as unknown as QuerySnap);
  });
}

async function mountWithFakes(data: FakeData): Promise<void> {
  ctxHolder.current = null;
  installFirestoreFakes(data);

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

describe('AuthContext on a shared computer', () => {
  it("drops the last teacher's preferences for a teacher with no profile", async () => {
    const teacherA = {
      materialsPreferences: { customTitle: 'Teacher A' },
      quizMonitorColorsEnabled: false,
      quizMonitorScoreDisplay: 'hidden',
      quizGraderMode: 'student',
      quizGraderAutoAdvance: false,
      rubricLevelOrder: 'low-first',
      rubricAutoAdvance: true,
      rubricOpenNext: false,
      spartyEnabled: false,
      alignmentGuidesEnabled: true,
    };
    await mountWithFakes({
      profile: teacherA,
      rootUser: null,
      hasDashboard: false,
    });
    expect(getCtx()).toMatchObject(teacherA);

    installFirestoreFakes({
      profile: null,
      rootUser: null,
      hasDashboard: false,
    });
    const calls = vi.mocked(firebaseAuth.onAuthStateChanged).mock.calls;
    const listener = calls[calls.length - 1]?.[1] as (u: User | null) => void;
    act(() => {
      listener(null);
    });
    act(() => {
      listener(buildFakeUser('teacher-b', 'b@example.com'));
    });
    await waitFor(() => expect(getCtx().profileLoaded).toBe(true));

    const {
      materialsPreferences,
      quizMonitorColorsEnabled,
      quizMonitorScoreDisplay,
      quizGraderMode,
      quizGraderAutoAdvance,
      rubricLevelOrder,
      rubricAutoAdvance,
      rubricOpenNext,
      spartyEnabled,
      alignmentGuidesEnabled,
    } = getCtx();
    expect({
      materialsPreferences,
      quizMonitorColorsEnabled,
      quizMonitorScoreDisplay,
      quizGraderMode,
      quizGraderAutoAdvance,
      rubricLevelOrder,
      rubricAutoAdvance,
      rubricOpenNext,
      spartyEnabled,
      alignmentGuidesEnabled,
    }).toStrictEqual({
      materialsPreferences: {},
      quizMonitorColorsEnabled: true,
      quizMonitorScoreDisplay: 'percent',
      quizGraderMode: 'question',
      quizGraderAutoAdvance: true,
      rubricLevelOrder: 'high-first',
      rubricAutoAdvance: false,
      rubricOpenNext: true,
      spartyEnabled: true,
      alignmentGuidesEnabled: false,
    });
  });
});
