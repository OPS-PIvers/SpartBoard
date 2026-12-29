import { useLayoutEffect } from 'react';
import { render, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DashboardProvider } from './DashboardContext';
import type { Dashboard } from '@/types';
import { useDashboard } from './useDashboard';
import type { DashboardContextValue } from './DashboardContextValue';

const tab = vi.hoisted(() => ({ viewAs: false }));
vi.mock('@/utils/viewAsTab', async (orig) => ({
  ...(await orig<typeof import('@/utils/viewAsTab')>()),
  get isViewAsTab() {
    return tab.viewAs;
  },
}));

const markFirstRunMock = vi.hoisted(() => vi.fn());
vi.mock('@/utils/gettingStartedProgress', async (orig) => ({
  ...(await orig<typeof import('@/utils/gettingStartedProgress')>()),
  markFirstRun: markFirstRunMock,
}));

const makeUser = (uid: string) => ({
  uid,
  displayName: uid,
  email: `${uid}@example.com`,
  metadata: {},
});
const userA = makeUser('user-a');
const userB = makeUser('user-b');

const unresolved = {
  roleResolved: false,
  roleId: null as string | null,
  isStudentRole: false,
};
const teacher = { roleResolved: true, roleId: 'teacher', isStudentRole: false };
const student = { roleResolved: true, roleId: 'student', isStudentRole: false };

const baseAuth = {
  user: userA,
  isAdmin: false,
  featurePermissions: [],
  selectedBuildings: [],
  savedWidgetConfigs: {},
  saveWidgetConfig: vi.fn(),
  refreshGoogleToken: vi.fn(),
  googleAccessToken: null,
  remoteControlEnabled: true,
  profileLoaded: true,
  ...unresolved,
};
let auth = baseAuth;

vi.mock('./useAuth', () => ({ useAuth: () => auth }));

const driveMock = {
  driveService: null,
  userDomain: 'example.com',
  isConnected: false,
};
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => driveMock,
}));

interface Listen {
  snapshot: (dashboards: Dashboard[], fromCache?: boolean) => void;
  deny: () => void;
}
let listens: Listen[] = [];
const latest = () => {
  const listen = listens.at(-1);
  if (!listen) throw new Error('no listen started');
  return listen;
};
const saveDashboardMock = vi.fn<(board: Dashboard) => Promise<number>>();

const firestoreMock = {
  saveDashboard: saveDashboardMock,
  saveDashboards: vi.fn().mockResolvedValue(undefined),
  deleteDashboard: vi.fn().mockResolvedValue(undefined),
  subscribeToDashboards: vi.fn(
    (
      callback: (
        dashboards: Dashboard[],
        pending: boolean,
        pendingIds?: ReadonlySet<string>,
        fromCache?: boolean
      ) => void,
      onError?: () => void
    ) => {
      let open = true;
      listens.push({
        snapshot: (dashboards, fromCache = false) => {
          if (open) callback(dashboards, false, undefined, fromCache);
        },
        deny: () => {
          if (open) onError?.();
          open = false;
        },
      });
      return () => {
        open = false;
      };
    }
  ),
  shareDashboard: vi.fn(),
  loadSharedDashboard: vi.fn().mockResolvedValue(null),
};
vi.mock('@/hooks/useFirestore', () => ({
  useFirestore: () => firestoreMock,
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

vi.mock('firebase/firestore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('firebase/firestore')>();
  return {
    ...actual,
    doc: vi.fn((_db: unknown, ...segments: string[]) => ({
      __path: segments.join('/'),
    })),
    getDoc: vi.fn().mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    }),
    setDoc: vi.fn().mockResolvedValue(undefined),
    updateDoc: vi.fn().mockResolvedValue(undefined),
    writeBatch: vi.fn(() => ({
      update: vi.fn(),
      delete: vi.fn(),
      set: vi.fn(),
      commit: vi.fn().mockResolvedValue(undefined),
    })),
    onSnapshot: vi.fn(() => () => undefined),
    serverTimestamp: vi.fn(() => ({ __serverTimestamp: true })),
  };
});

const board: Dashboard = {
  id: 'b1',
  name: 'Existing',
  background: 'bg-slate-900',
  widgets: [],
  createdAt: 1,
};

const seen: { current: DashboardContextValue | null; loading: boolean[] } = {
  current: null,
  loading: [],
};
const Probe = () => {
  const value = useDashboard();
  useLayoutEffect(() => {
    seen.current = value;
    seen.loading.push(value.loading);
  });
  return null;
};
const tree = () => (
  <DashboardProvider>
    <Probe />
  </DashboardProvider>
);

const settle = () => new Promise((r) => setTimeout(r, 20));
const step = (run: () => void) =>
  act(async () => {
    run();
    await settle();
  });

const mount = (over: Partial<typeof baseAuth> = {}) => {
  auth = { ...baseAuth, ...over };
  const view = render(tree());
  return {
    setAuth: (next: Partial<typeof baseAuth>) =>
      step(() => {
        auth = { ...auth, ...next };
        view.rerender(tree());
      }),
  };
};

const firstBoardIds = () =>
  saveDashboardMock.mock.calls
    .map(([db]) => db.id)
    .filter((id) => id.startsWith('first-board-'));

describe('DashboardProvider boards listener', () => {
  beforeEach(() => {
    listens = [];
    tab.viewAs = false;
    seen.current = null;
    seen.loading = [];
    saveDashboardMock.mockReset();
    saveDashboardMock.mockResolvedValue(1);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('listens once when the role resolves before the first snapshot', async () => {
    const { setAuth } = mount();
    await setAuth(teacher);
    await step(() => latest().snapshot([board]));
    expect(listens).toHaveLength(1);
    expect(seen.current?.dashboards.map((d) => d.id)).toEqual(['b1']);
    expect(seen.current?.loading).toBe(false);
  });

  it('listens once when the role resolves after the first snapshot', async () => {
    const { setAuth } = mount();
    await step(() => latest().snapshot([board]));
    await setAuth(teacher);
    expect(listens).toHaveLength(1);
    expect(seen.current?.dashboards.map((d) => d.id)).toEqual(['b1']);
    expect(firstBoardIds()).toEqual([]);
  });

  it('makes exactly one first board when the role resolves after an empty snapshot', async () => {
    const { setAuth } = mount();
    await step(() => latest().snapshot([]));
    expect(firstBoardIds()).toEqual([]);
    await setAuth(teacher);
    await step(() => latest().snapshot([]));
    expect(firstBoardIds()).toEqual(['first-board-user-a']);
    expect(listens).toHaveLength(1);
  });

  it('clears the welcome message on its own', async () => {
    const { setAuth } = mount(teacher);
    await setAuth(teacher);
    vi.useFakeTimers();
    try {
      await act(async () => {
        latest().snapshot([]);
        await vi.advanceTimersByTimeAsync(20);
      });
      const welcome = () =>
        seen.current?.toasts.filter(
          (t) => t.message === 'Welcome! Board created'
        );
      expect(welcome()).toHaveLength(1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(welcome()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks again instead of making a first board when the empty list came from the cache', async () => {
    const { setAuth } = mount();
    await step(() => latest().snapshot([], true));
    await setAuth(teacher);
    expect(listens).toHaveLength(2);
    await step(() => latest().snapshot([board]));
    expect(firstBoardIds()).toEqual([]);
    expect(seen.current?.dashboards.map((d) => d.id)).toEqual(['b1']);
    expect(seen.current?.loading).toBe(false);
  });

  it('still makes one first board when the server confirms the cached empty list', async () => {
    const { setAuth } = mount();
    await step(() => latest().snapshot([], true));
    await setAuth(teacher);
    await step(() => latest().snapshot([]));
    await setAuth({ roleId: 'building_admin' });
    expect(firstBoardIds()).toEqual(['first-board-user-a']);
    expect(listens).toHaveLength(2);
  });

  it('waits for the server when the list is empty only in the cache and the role is already known', async () => {
    const { setAuth } = mount(teacher);
    await step(() => latest().snapshot([], true));
    await setAuth({ roleId: 'building_admin' });
    await step(() => latest().snapshot([], true));
    expect(firstBoardIds()).toEqual([]);
    await step(() => latest().snapshot([]));
    expect(firstBoardIds()).toEqual(['first-board-user-a']);
  });

  it('shows the boards and makes none when the server answers a cached empty list with boards', async () => {
    mount(teacher);
    await step(() => latest().snapshot([], true));
    await step(() => latest().snapshot([board]));
    expect(firstBoardIds()).toEqual([]);
    expect(seen.current?.activeDashboard?.id).toBe('b1');
  });

  it('makes no first board when an empty account turns out to be a student', async () => {
    const { setAuth } = mount();
    await step(() => latest().snapshot([]));
    await setAuth(student);
    await step(() => latest().snapshot([]));
    await setAuth({ ...teacher, isStudentRole: true });
    expect(firstBoardIds()).toEqual([]);
    expect(listens).toHaveLength(1);
  });

  it('listens once more when a listen refused before the role resolved, and never loops', async () => {
    const { setAuth } = mount();
    await step(() => latest().deny());
    expect(listens).toHaveLength(1);
    await setAuth(teacher);
    expect(listens).toHaveLength(2);
    await step(() => latest().deny());
    await setAuth({ roleId: 'building_admin' });
    await setAuth(teacher);
    expect(listens).toHaveLength(2);
    expect(firstBoardIds()).toEqual([]);
  });

  it('listens once more when the refusal arrives just after the role resolved', async () => {
    const { setAuth } = mount();
    await setAuth(teacher);
    await step(() => latest().deny());
    expect(listens).toHaveLength(2);
    await step(() => latest().snapshot([board]));
    expect(seen.current?.dashboards.map((d) => d.id)).toEqual(['b1']);
    expect(seen.current?.loading).toBe(false);
  });

  it('keeps the boards on screen when a working listener is refused mid-session', async () => {
    const { setAuth } = mount();
    await step(() => latest().snapshot([board]));
    await setAuth(teacher);
    seen.loading = [];
    await step(() => latest().deny());
    await setAuth({ roleId: 'building_admin' });
    expect(listens).toHaveLength(1);
    expect(seen.loading).not.toContain(true);
    expect(seen.current?.dashboards.map((d) => d.id)).toEqual(['b1']);
  });

  it('rechecks the role before the online retry makes the first board', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    saveDashboardMock.mockRejectedValueOnce(new Error('offline'));
    const { setAuth } = mount(teacher);
    await step(() => latest().snapshot([]));
    expect(firstBoardIds()).toHaveLength(1);
    await setAuth(student);
    onLine.mockReturnValue(true);
    await step(() => window.dispatchEvent(new Event('online')));
    expect(firstBoardIds()).toHaveLength(1);
    expect(listens).toHaveLength(1);
  });

  it('never acts on the empty flag of the previous account', async () => {
    const { setAuth } = mount();
    await step(() => latest().snapshot([]));
    await setAuth({ user: userB });
    await setAuth(teacher);
    expect(firstBoardIds()).toEqual([]);
    expect(listens).toHaveLength(2);
    await step(() => latest().snapshot([board]));
    expect(firstBoardIds()).toEqual([]);
  });

  it('never acts on the failed listen of the previous account', async () => {
    const { setAuth } = mount();
    await step(() => latest().deny());
    await setAuth({ user: userB });
    await setAuth(teacher);
    expect(listens).toHaveLength(2);
  });

  it('leaves the first board of the next account alone when the previous save fails late', async () => {
    let failA: (reason: Error) => void = () => undefined;
    saveDashboardMock
      .mockImplementationOnce(
        () =>
          new Promise<number>((_resolve, reject) => {
            failA = reject;
          })
      )
      .mockImplementation(() => new Promise<number>(() => undefined));
    const { setAuth } = mount(teacher);
    await step(() => latest().snapshot([]));
    await setAuth({ user: userB, ...unresolved });
    await step(() => latest().snapshot([]));
    await setAuth(teacher);
    await step(() => failA(new Error('late')));
    await step(() => latest().snapshot([]));
    expect(firstBoardIds()).toEqual([
      'first-board-user-a',
      'first-board-user-b',
    ]);
  });

  it('shows only a placeholder in a View as tab with no boards', async () => {
    tab.viewAs = true;
    const { setAuth } = mount();
    await step(() => latest().snapshot([]));
    await setAuth(teacher);
    expect(seen.current?.dashboards.map((d) => d.id)).toEqual([
      'first-board-user-a',
    ]);
    expect(seen.current?.activeDashboard?.id).toBe('first-board-user-a');
    expect(saveDashboardMock).not.toHaveBeenCalled();
    expect(listens).toHaveLength(1);
  });

  it('neither listens again nor shows the loader when the role changes mid-session', async () => {
    const { setAuth } = mount(teacher);
    await step(() => latest().snapshot([board]));
    seen.loading = [];
    await setAuth({ roleId: 'building_admin' });
    expect(listens).toHaveLength(1);
    expect(seen.loading.length).toBeGreaterThan(0);
    expect(seen.loading).not.toContain(true);
  });
});
