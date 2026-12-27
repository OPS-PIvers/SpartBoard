import { useLayoutEffect } from 'react';
import { render, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DashboardProvider } from './DashboardContext';
import { useDashboard } from './useDashboard';
import type { DashboardContextValue } from './DashboardContextValue';

const sdk = vi.hoisted(() => ({
  listens: [] as {
    path: string;
    confirming: boolean;
    open: boolean;
    emit: (ids: string[], fromCache: boolean) => void;
  }[],
  created: [] as string[],
}));

vi.mock('@/config/firebase', async (orig) => ({
  ...(await orig<typeof import('@/config/firebase')>()),
  isAuthBypass: false,
}));

vi.mock('firebase/firestore', async (orig) => {
  type Ref = { __path: string };
  const ref = (base: unknown, ...segments: string[]) => ({
    __path: [(base as Partial<Ref> | undefined)?.__path, ...segments]
      .filter(Boolean)
      .join('/'),
  });
  return {
    ...(await orig<typeof import('firebase/firestore')>()),
    doc: vi.fn(ref),
    collection: vi.fn(ref),
    query: vi.fn((base: Ref) => base),
    orderBy: vi.fn(() => ({})),
    getDoc: vi.fn().mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    }),
    setDoc: vi.fn().mockResolvedValue(undefined),
    updateDoc: vi.fn().mockResolvedValue(undefined),
    runTransaction: vi.fn(
      async (_db: unknown, run: (tx: unknown) => Promise<number>) =>
        run({
          get: () => Promise.resolve({ exists: () => false }),
          set: (target: Ref) => sdk.created.push(target.__path),
        })
    ),
    onSnapshot: vi.fn((target: Ref, ...args: unknown[]) => {
      const confirming = typeof args[0] !== 'function';
      const next = args[confirming ? 1 : 0] as (snapshot: unknown) => void;
      const listen = {
        path: target.__path,
        confirming,
        open: true,
        emit: (ids: string[], fromCache: boolean) => {
          if (!listen.open) return;
          next({
            docs: ids.map((id) => ({
              id,
              data: () => ({
                name: id,
                background: 'bg-slate-900',
                widgets: [],
                createdAt: 1,
              }),
              metadata: { hasPendingWrites: false },
            })),
            metadata: { fromCache, hasPendingWrites: false },
          });
        },
      };
      sdk.listens.push(listen);
      return () => {
        listen.open = false;
      };
    }),
    serverTimestamp: vi.fn(() => ({ __serverTimestamp: true })),
  };
});

const auth = {
  user: {
    uid: 'user-a',
    displayName: 'user-a',
    email: 'user-a@example.com',
    metadata: {},
  },
  isAdmin: false,
  featurePermissions: [],
  selectedBuildings: [],
  savedWidgetConfigs: {},
  saveWidgetConfig: vi.fn(),
  refreshGoogleToken: vi.fn(),
  googleAccessToken: null,
  remoteControlEnabled: true,
  profileLoaded: true,
  roleResolved: true,
  roleId: 'teacher',
  isStudentRole: false,
};
vi.mock('./useAuth', () => ({ useAuth: () => auth }));

const driveMock = {
  driveService: null,
  userDomain: 'example.com',
  isConnected: false,
};
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => driveMock,
}));

vi.mock('@/hooks/useRosters', () => ({
  useRosters: () => ({
    rosters: [],
    viewerRosterId: null,
    addRoster: vi.fn(),
    updateRoster: vi.fn(),
    deleteRoster: vi.fn(),
    setViewerRoster: vi.fn(),
    setAbsentStudents: vi.fn(),
  }),
}));

vi.mock('@/hooks/useCollections', () => ({
  useCollections: () => ({
    collections: [],
    loading: false,
    error: null,
    createCollection: vi.fn(),
    renameCollection: vi.fn(),
    moveCollection: vi.fn(),
    deleteCollection: vi.fn(),
    reorderSiblings: vi.fn(),
    setCollectionMetadata: vi.fn(),
    setCollectionDefaultBoard: vi.fn(),
  }),
}));

vi.mock('@/hooks/useSharedCollection', () => ({
  useSharedCollection: () => ({
    shareCollection: vi.fn().mockResolvedValue('mock-collection-share-id'),
    shareSubstituteCollection: vi
      .fn()
      .mockResolvedValue('mock-collection-sub-share-id'),
    loadSharedCollection: vi
      .fn()
      .mockResolvedValue({ ok: false, reason: 'not-found' }),
    loadSharedCollectionBoards: vi.fn().mockResolvedValue([]),
  }),
}));

const seen: { current: DashboardContextValue | null } = { current: null };
const Probe = () => {
  const value = useDashboard();
  useLayoutEffect(() => {
    seen.current = value;
  });
  return null;
};

const step = (run: () => void) =>
  act(async () => {
    run();
    await new Promise((r) => setTimeout(r, 20));
  });

const boardListen = (confirming: boolean) => {
  const listen = sdk.listens.find(
    (l) =>
      l.open && l.confirming === confirming && l.path.endsWith('/dashboards')
  );
  if (!listen) throw new Error('no boards listen');
  return listen;
};

describe('first board on a dropped connection', () => {
  beforeEach(() => {
    sdk.listens = [];
    sdk.created = [];
    seen.current = null;
  });
  afterEach(() => {
    window.localStorage.clear();
  });

  const mount = () =>
    step(() => {
      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );
    });

  it('makes the first board only once the server confirms a new account is empty', async () => {
    await mount();
    await step(() => boardListen(false).emit([], true));
    expect(sdk.created).toEqual([]);
    await step(() => boardListen(true).emit([], true));
    expect(sdk.created).toEqual([]);
    await step(() => boardListen(true).emit([], false));
    expect(sdk.created).toEqual(['users/user-a/dashboards/first-board-user-a']);
  });

  it('makes no first board for a teacher whose boards arrive on reconnect', async () => {
    await mount();
    await step(() => boardListen(false).emit([], true));
    await step(() => boardListen(false).emit(['b1'], false));
    await step(() => boardListen(true).emit(['b1'], false));
    expect(sdk.created).toEqual([]);
    expect(seen.current?.activeDashboard?.id).toBe('b1');
  });
});
