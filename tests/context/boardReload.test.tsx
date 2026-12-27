import React, { lazy, Suspense } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import * as firebaseAuth from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth } from '@/config/firebase';
import { AuthProvider } from '@/context/AuthContext';
import { DashboardProvider } from '@/context/DashboardContext';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { ROOT_COLLECTION_KEY } from '@/types';

const fake = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  interface Ref {
    path: string;
    max?: number;
  }
  const server = new Map<string, Row>();
  const cache = new Set<string>();
  const events: string[] = [];
  const boardSnapshots: string[] = [];
  const writes: { path: string; data: Row }[] = [];
  const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/'));
  const childrenOf = (path: string, only: (p: string) => boolean) =>
    [...server.keys()].filter((p) => parentOf(p) === path && only(p)).sort();
  const docSnap = (path: string) => ({
    id: path.slice(path.lastIndexOf('/') + 1),
    ref: { path },
    exists: () => server.has(path),
    data: () => server.get(path),
    get: (field: string) => server.get(path)?.[field],
    metadata: { hasPendingWrites: false, fromCache: false },
  });
  const querySnap = (paths: string[], fromCache: boolean) => {
    const docs = paths.map(docSnap);
    return {
      docs,
      size: docs.length,
      empty: docs.length === 0,
      forEach: (fn: (d: (typeof docs)[number]) => void) => docs.forEach(fn),
      docChanges: () => [],
      metadata: { hasPendingWrites: false, fromCache },
    };
  };
  const after = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const refOf = ([base, ...segments]: unknown[]): Ref => {
    const parent = (base as Partial<Ref>).path;
    return { path: [...(parent ? [parent] : []), ...segments].join('/') };
  };
  const refreshBoards = new Set<() => void>();
  return {
    server,
    cache,
    events,
    boardSnapshots,
    writes,
    api: {
      doc: (...args: unknown[]) => refOf(args),
      collection: (...args: unknown[]) => refOf(args),
      query: (base: Ref, ...parts: { max?: number }[]): Ref => ({
        path: base.path,
        max: parts.find((p) => p.max !== undefined)?.max,
      }),
      limit: (max: number) => ({ max }),
      orderBy: () => ({}),
      where: () => ({}),
      getDoc: async (ref: Ref) => {
        events.push(`getDoc ${ref.path}`);
        await after(10);
        events.push(`gotDoc ${ref.path}`);
        return docSnap(ref.path);
      },
      getDocs: async (ref: Ref) => {
        events.push(`getDocs ${ref.path}`);
        await after(5);
        const paths = childrenOf(ref.path, () => true).slice(0, ref.max);
        paths.forEach((p) => cache.add(p));
        return querySnap(paths, false);
      },
      setDoc: (ref: Ref, data: Row) => {
        writes.push({ path: ref.path, data });
        server.set(ref.path, { ...server.get(ref.path), ...data });
        return Promise.resolve();
      },
      runTransaction: async (
        _db: unknown,
        run: (tx: unknown) => Promise<unknown>
      ) => {
        const result = await run({
          get: (ref: Ref) => Promise.resolve(docSnap(ref.path)),
          set: (ref: Ref, data: Row) => server.set(ref.path, data),
        });
        refreshBoards.forEach((refresh) => refresh());
        return result;
      },
      onSnapshot: (ref: Ref, ...rest: unknown[]) => {
        const next = rest.find((r) => typeof r === 'function') as (
          snap: unknown
        ) => void;
        let live = true;
        const isDoc = ref.path.split('/').length % 2 === 0;
        const isBoards = ref.path.endsWith('/dashboards');
        const emit = (snap: ReturnType<typeof querySnap>) => {
          if (!live) return;
          if (isBoards)
            boardSnapshots.push(
              `${snap.metadata.fromCache ? 'cache' : 'server'} ${snap.size}`
            );
          next(snap);
        };
        const cached = isDoc
          ? []
          : childrenOf(ref.path, (path) => cache.has(path));
        if (cached.length > 0) {
          void after(0).then(() => emit(querySnap(cached, true)));
        }
        const emitServer = () => {
          if (isDoc) {
            if (live) next(docSnap(ref.path));
            return;
          }
          const all = childrenOf(ref.path, () => true);
          all.forEach((p) => cache.add(p));
          emit(querySnap(all, false));
        };
        void after(20).then(emitServer);
        if (isBoards) refreshBoards.add(emitServer);
        return () => {
          live = false;
          refreshBoards.delete(emitServer);
        };
      },
    },
  };
});

vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  ...fake.api,
}));

vi.mock('firebase/functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/functions')>()),
  httpsCallable: (_functions: unknown, name: string) => () =>
    name === 'resolveOrgForUser'
      ? Promise.resolve({ data: { orgId: 'orono' } })
      : new Promise(() => undefined),
}));

vi.mock('firebase/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/auth')>()),
  onAuthStateChanged: vi.fn(),
  signOut: vi.fn().mockResolvedValue(undefined),
}));

const UID = 'teacher-1';
const PROFILE = `users/${UID}/userProfile/profile`;
const ROOT_DOC = `users/${UID}`;
const BOARDS = `users/${UID}/dashboards`;

const openedBoards: string[] = [];
const profileStates: string[] = [];

const Board: React.FC = () => {
  const { activeDashboard } = useDashboard();
  const id = activeDashboard?.id;
  React.useEffect(() => {
    if (id) openedBoards.push(id);
  }, [id]);
  return null;
};

const LateTeacherApp = lazy(async () => {
  await new Promise((r) => setTimeout(r, 40));
  return {
    default: () => (
      <DashboardProvider>
        <Board />
      </DashboardProvider>
    ),
  };
});

const Shell: React.FC = () => {
  const { user, profileLoaded, setupCompleted } = useAuth();
  React.useEffect(() => {
    profileStates.push(
      `${user?.uid ?? 'none'} loaded=${profileLoaded} setup=${setupCompleted}`
    );
  }, [user, profileLoaded, setupCompleted]);
  return user ? (
    <Suspense fallback={null}>
      <LateTeacherApp />
    </Suspense>
  ) : null;
};

const buildUser = (uid: string): User =>
  ({
    uid,
    email: `${uid}@example.com`,
    isAnonymous: false,
    providerData: [],
    metadata: {},
    getIdToken: () => Promise.resolve('token'),
    getIdTokenResult: () => Promise.resolve({ claims: {} }),
  }) as unknown as User;

const settle = async (ms = 150) => {
  for (let elapsed = 0; elapsed <= ms; elapsed += 5) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
  }
};

async function openApp(): Promise<(user: User | null) => void> {
  const onAuth = vi.mocked(firebaseAuth.onAuthStateChanged);
  onAuth.mockImplementation(() => () => undefined);
  render(
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
  const listener = onAuth.mock.calls.at(-1)?.[1] as (u: User | null) => void;
  await settle(0);
  return (user) => {
    Object.defineProperty(auth, 'currentUser', {
      configurable: true,
      writable: true,
      value: user,
    });
    act(() => listener(user));
  };
}

function seedTeacher(uid = UID, building = 'high'): void {
  for (let n = 0; n < 5; n++) {
    fake.server.set(`users/${uid}/dashboards/b${n}`, {
      name: `Board ${n}`,
      background: 'bg-slate-900',
      createdAt: 1000 + n,
      collectionId: null,
      order: n,
      widgets: [],
    });
  }
  fake.server.set(`users/${uid}/userProfile/profile`, {
    setupCompleted: true,
    selectedBuildings: [building],
    lastActiveCollectionId: null,
    lastBoardIdByCollection: { [ROOT_COLLECTION_KEY]: 'b3' },
  });
  fake.server.set(`users/${uid}`, { buildings: [building] });
}

const rootBuildingsWrites = (uid = UID): unknown[] =>
  fake.writes
    .filter((w) => w.path === `users/${uid}` && 'buildings' in w.data)
    .map((w) => w.data.buildings);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  fake.server.clear();
  fake.cache.clear();
  fake.events.length = 0;
  fake.boardSnapshots.length = 0;
  fake.writes.length = 0;
  openedBoards.length = 0;
  profileStates.length = 0;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('page load for a returning teacher', () => {
  it('opens the last used board and never probes a set-up account', async () => {
    seedTeacher();
    const signIn = await openApp();
    signIn(buildUser(UID));
    await waitFor(() => expect(fake.boardSnapshots).toContain('server 5'));
    await settle();

    expect(openedBoards).toEqual(['b3']);
    expect(fake.events).not.toContain(`getDocs ${BOARDS}`);
    expect(fake.boardSnapshots).toEqual(['server 5']);
  });

  it('writes the real buildings to the user record, never an empty list', async () => {
    seedTeacher();
    const signIn = await openApp();
    signIn(buildUser(UID));
    await settle();

    expect(rootBuildingsWrites()).toEqual([['high']]);
    expect(fake.server.get(ROOT_DOC)?.buildings).toEqual(['high']);
  });

  it('never reports the signed-out profile as loaded for the new user', async () => {
    seedTeacher();
    const signIn = await openApp();
    expect(profileStates.at(-1)).toBe('none loaded=true setup=false');
    signIn(buildUser(UID));
    await settle();

    expect(profileStates.filter((s) => s.startsWith(UID))).toEqual([
      `${UID} loaded=false setup=false`,
      `${UID} loaded=true setup=true`,
    ]);

    signIn(null);
    await settle();
    expect(profileStates.at(-1)).toBe('none loaded=true setup=false');
  });

  it("does not save one account's buildings to the next account", async () => {
    seedTeacher();
    seedTeacher('teacher-2', 'middle');
    const signIn = await openApp();
    signIn(buildUser(UID));
    await settle();
    signIn(null);
    signIn(buildUser('teacher-2'));
    await settle();

    expect(rootBuildingsWrites('teacher-2')).toEqual([['middle']]);
  });
});

describe('page load for a brand-new teacher', () => {
  it('probes once, after the profile read, and makes one board', async () => {
    fake.server.set(`organizations/orono/members/${UID}@example.com`, {
      roleId: 'teacher',
      status: 'active',
    });
    const signIn = await openApp();
    signIn(buildUser(UID));
    await settle(200);

    const probes = fake.events.filter((e) => e === `getDocs ${BOARDS}`);
    expect(probes).toHaveLength(1);
    expect(fake.events.indexOf(`getDocs ${BOARDS}`)).toBeGreaterThan(
      fake.events.indexOf(`gotDoc ${PROFILE}`)
    );
    expect(
      [...fake.server.keys()].filter((p) => p.startsWith(`${BOARDS}/`))
    ).toHaveLength(1);
    expect(openedBoards).toHaveLength(1);
  });
});
