import { render, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DashboardProvider } from './DashboardContext';
import { Dashboard } from '@/types';
import { useDashboard } from './useDashboard';
import type { DashboardContextValue } from './DashboardContextValue';

const markFirstRunMock = vi.hoisted(() => vi.fn());
vi.mock('@/utils/gettingStartedProgress', async (orig) => ({
  ...(await orig<typeof import('@/utils/gettingStartedProgress')>()),
  markFirstRun: markFirstRunMock,
}));

const authMock = {
  user: {
    uid: 'test-user',
    displayName: 'Test User',
    email: 'test@example.com',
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

vi.mock('./useAuth', () => ({
  useAuth: () => authMock,
}));

const driveMock = {
  driveService: null,
  userDomain: 'example.com',
  isConnected: false,
};

vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => driveMock,
}));

type SnapshotCb = (dashboards: Dashboard[], hasPendingWrites: boolean) => void;
let capturedSnapshotCb: SnapshotCb | null = null;
const saveDashboardMock = vi.fn().mockResolvedValue(Date.now());

const firestoreMock = {
  saveDashboard: saveDashboardMock,
  saveDashboards: vi.fn().mockResolvedValue(undefined),
  deleteDashboard: vi.fn().mockResolvedValue(undefined),
  subscribeToDashboards: vi.fn((cb: SnapshotCb) => {
    capturedSnapshotCb = cb;
    return () => {
      // cleanup
    };
  }),
  shareDashboard: vi.fn(),
  loadSharedDashboard: vi.fn().mockResolvedValue(null),
  rosters: [],
  addRoster: vi.fn(),
  updateRoster: vi.fn(),
  deleteRoster: vi.fn(),
  setViewerRoster: vi.fn(),
  viewerRosterId: null,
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

describe('DashboardProvider default board creation', () => {
  beforeEach(() => {
    capturedSnapshotCb = null;
    saveDashboardMock.mockClear();
  });
  afterEach(() => vi.clearAllMocks());

  it('creates one default board when empty snapshots arrive twice before the save lands', async () => {
    render(
      <DashboardProvider>
        <div />
      </DashboardProvider>
    );
    expect(capturedSnapshotCb).not.toBeNull();
    await act(async () => {
      capturedSnapshotCb?.([], false);
      capturedSnapshotCb?.([], false);
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(saveDashboardMock).toHaveBeenCalledTimes(1);
  });

  it('creates a new default board after the teacher deletes every board', async () => {
    render(
      <DashboardProvider>
        <div />
      </DashboardProvider>
    );
    const board: Dashboard = {
      id: 'b1',
      name: 'Existing',
      background: 'bg-slate-900',
      widgets: [],
      createdAt: 1,
    };
    await act(async () => {
      capturedSnapshotCb?.([], false);
      await new Promise((r) => setTimeout(r, 20));
      capturedSnapshotCb?.([board], false);
      await new Promise((r) => setTimeout(r, 20));
      capturedSnapshotCb?.([], false);
      await new Promise((r) => setTimeout(r, 20));
    });
    const created = saveDashboardMock.mock.calls.filter(
      ([db]) => (db as Dashboard).name === 'My First Board'
    );
    expect(created).toHaveLength(2);
  });

  it('gives every client the same first-board id and writes it create-only', async () => {
    render(
      <DashboardProvider>
        <div />
      </DashboardProvider>
    );
    await act(async () => {
      capturedSnapshotCb?.([], false);
      await new Promise((r) => setTimeout(r, 20));
    });
    const [board, , , createOnly] = saveDashboardMock.mock.calls.find(
      ([db]) => (db as Dashboard).name === 'My First Board'
    ) as [Dashboard, unknown, unknown, boolean];
    expect(board.id).toBe('first-board-test-user');
    expect(createOnly).toBe(true);
    expect(board.settings?.backgroundFromApp).toBe(true);
  });

  it('marks no first run when the board already existed', async () => {
    saveDashboardMock.mockResolvedValueOnce(0);
    markFirstRunMock.mockClear();
    render(
      <DashboardProvider>
        <div />
      </DashboardProvider>
    );
    await act(async () => {
      capturedSnapshotCb?.([], false);
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(markFirstRunMock).not.toHaveBeenCalled();
  });

  it('retries the first board once the connection is back after an offline failure', async () => {
    saveDashboardMock.mockRejectedValueOnce(new Error('offline'));
    const errSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    render(
      <DashboardProvider>
        <div />
      </DashboardProvider>
    );
    await act(async () => {
      capturedSnapshotCb?.([], false);
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(saveDashboardMock).toHaveBeenCalledTimes(1);
    onLine.mockReturnValue(true);
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(saveDashboardMock).toHaveBeenCalledTimes(2);
    errSpy.mockRestore();
    onLine.mockRestore();
  });

  it('keeps the new board active when a starter board replaces the empty first board', async () => {
    const seen: { current: DashboardContextValue | null } = { current: null };
    const Probe = () => {
      seen.current = useDashboard();
      return null;
    };
    let serverBoards: Dashboard[] = [];
    saveDashboardMock.mockImplementation((db: Dashboard) => {
      serverBoards = [...serverBoards.filter((d) => d.id !== db.id), db];
      capturedSnapshotCb?.(serverBoards, false);
      return Promise.resolve(Date.now());
    });
    firestoreMock.deleteDashboard.mockImplementation((id: string) => {
      serverBoards = serverBoards.filter((d) => d.id !== id);
      capturedSnapshotCb?.(serverBoards, false);
      return Promise.resolve(undefined);
    });
    render(
      <DashboardProvider>
        <Probe />
      </DashboardProvider>
    );
    await act(async () => {
      capturedSnapshotCb?.([], false);
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(seen.current?.activeDashboard?.id).toBe('first-board-test-user');
    const clickTime = seen.current;
    let createdId: string | undefined;
    await act(async () => {
      createdId = await clickTime?.createNewDashboard('Starter', {
        id: 'ignored',
        name: 'Starter',
        background: 'bg-slate-900',
        widgets: [],
        createdAt: 1,
      });
      await clickTime?.deleteDashboard('first-board-test-user');
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(createdId).toBeDefined();
    expect(seen.current?.activeDashboard?.id).toBe(createdId);
    expect(seen.current?.dashboards.map((d) => d.id)).toEqual([createdId]);
    saveDashboardMock.mockReset();
    saveDashboardMock.mockResolvedValue(Date.now());
    firestoreMock.deleteDashboard.mockReset();
    firestoreMock.deleteDashboard.mockResolvedValue(undefined);
  });
});
