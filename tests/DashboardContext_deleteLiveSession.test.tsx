import React, { useEffect } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { DashboardProvider } from '@/context/DashboardContext';
import { useDashboard } from '@/context/useDashboard';
import { getDoc, getDocs, updateDoc } from 'firebase/firestore';
import type { Dashboard } from '@/types';

const mockUser = {
  uid: 'owner-uid',
  displayName: 'Owner',
  email: 'owner@example.com',
};

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: mockUser,
    isAdmin: false,
    featurePermissions: [],
    selectedBuildings: [],
    savedWidgetConfigs: {},
    saveWidgetConfig: vi.fn(),
    refreshGoogleToken: vi.fn().mockResolvedValue('mock-token'),
    profileLoaded: true,
  }),
}));

const mockSaveDashboard = vi.fn().mockResolvedValue(undefined);
const mockDeleteDashboard = vi.fn().mockResolvedValue(undefined);
type SubscribeCb = (dashboards: Dashboard[], hasPendingWrites: boolean) => void;

let initialDashboardsSeed: Dashboard[] = [];
const mockSubscribeToDashboards = vi.fn((cb: SubscribeCb) => {
  cb(initialDashboardsSeed, false);
  return () => undefined;
});

vi.mock('@/hooks/useFirestore', () => ({
  useFirestore: () => ({
    saveDashboard: mockSaveDashboard,
    saveDashboards: vi.fn().mockResolvedValue(undefined),
    deleteDashboard: mockDeleteDashboard,
    subscribeToDashboards: mockSubscribeToDashboards,
    shareDashboard: vi.fn().mockResolvedValue('mock-share-id'),
    loadSharedDashboard: vi.fn().mockResolvedValue(null),
    mirrorSharedBoard: vi.fn().mockResolvedValue(undefined),
    subscribeToSharedBoard: vi.fn(() => () => undefined),
    joinSharedBoard: vi.fn().mockResolvedValue(undefined),
    leaveSharedBoard: vi.fn().mockResolvedValue(undefined),
    stopSharingBoard: vi.fn().mockResolvedValue(undefined),
    rosters: [],
    addRoster: vi.fn(),
    updateRoster: vi.fn(),
    deleteRoster: vi.fn(),
    setViewerRoster: vi.fn(),
    viewerRosterId: null,
  }),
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

const mockCollections: unknown[] = [];

vi.mock('@/hooks/useCollections', () => ({
  useCollections: () => ({
    collections: mockCollections,
    loading: false,
    error: null,
    createCollection: vi.fn().mockResolvedValue('new-collection-id'),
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
    shareCollection: vi.fn().mockResolvedValue('mock-share-id'),
    shareSubstituteCollection: vi.fn().mockResolvedValue('mock-sub-share-id'),
    loadSharedCollection: vi.fn().mockResolvedValue(null),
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
    collection: vi.fn((_db: unknown, ...segments: string[]) => ({
      __path: segments.join('/'),
    })),
    getDocs: vi.fn(),
    deleteDoc: vi.fn().mockResolvedValue(undefined),
    onSnapshot: vi.fn(() => () => undefined),
    serverTimestamp: vi.fn(() => ({ __serverTimestamp: true })),
  };
});

const board = (id: string, widgetIds: string[], order: number): Dashboard => ({
  id,
  name: id,
  background: 'bg-slate-800',
  widgets: widgetIds.map((widgetId) => ({
    id: widgetId,
    type: 'clock',
    x: 0,
    y: 0,
    w: 200,
    h: 200,
    z: 1,
    flipped: false,
    config: {},
  })),
  createdAt: order,
  order,
});

const liveOn = (widgetId: string | null, isActive = true) => {
  vi.mocked(getDoc).mockImplementation(((ref: { __path: string }) =>
    Promise.resolve({
      exists: () => ref.__path === 'sessions/owner-uid',
      data: () => ({ isActive, activeWidgetId: widgetId, code: 'LIVE01' }),
    })) as unknown as typeof getDoc);
};

const sessionEnds = () =>
  vi
    .mocked(updateDoc)
    .mock.calls.filter(
      ([ref, data]) =>
        (ref as unknown as { __path: string }).__path ===
          'sessions/owner-uid' &&
        (data as unknown as { isActive?: boolean }).isActive === false
    );

const rosterOf = (studentIds: string[]) => {
  vi.mocked(getDocs).mockImplementation(((ref: { __path?: string }) => {
    const docs =
      ref.__path === 'sessions/owner-uid/students'
        ? studentIds.map((id) => ({
            id,
            ref: { __path: `sessions/owner-uid/students/${id}` },
            data: () => ({}),
          }))
        : [];
    return Promise.resolve({
      docs,
      empty: docs.length === 0,
      forEach: vi.fn(),
    });
  }) as unknown as typeof getDocs);
};

const disconnected = () =>
  vi
    .mocked(updateDoc)
    .mock.calls.filter(
      ([, data]) =>
        (data as unknown as { status?: string }).status === 'disconnected'
    )
    .map(([ref]) => (ref as unknown as { __path: string }).__path);

async function renderBoards(boards: Dashboard[]) {
  initialDashboardsSeed = boards;
  const api: {
    remove?: (id: string) => Promise<void>;
    leave?: (id: string) => Promise<void>;
  } = {};
  const Probe: React.FC = () => {
    const { deleteDashboard, stopSharingDashboard, dashboards } =
      useDashboard();
    useEffect(() => {
      api.remove = deleteDashboard;
      api.leave = stopSharingDashboard;
    }, [deleteDashboard, stopSharingDashboard]);
    return <div>{dashboards.length} boards</div>;
  };
  const view = render(
    <DashboardProvider>
      <Probe />
    </DashboardProvider>
  );
  await view.findByText(`${boards.length} boards`);
  const run = async (
    action: 'remove' | 'leave',
    ids: string[]
  ): Promise<void> => {
    await act(async () => {
      await Promise.all(
        ids.map((id) => api[action]?.(id) ?? Promise.resolve())
      );
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  };
  return Object.assign((...ids: string[]) => run('remove', ids), {
    leave: (id: string) => run('leave', [id]),
  });
}

describe('DashboardContext.deleteDashboard live session', () => {
  beforeEach(() => {
    mockDeleteDashboard.mockReset();
    mockDeleteDashboard.mockResolvedValue(undefined);
    vi.mocked(getDoc).mockReset();
    vi.mocked(updateDoc).mockClear();
    rosterOf(['s1', 's2']);
    window.history.pushState({}, '', '/');
  });

  afterEach(() => {
    cleanup();
  });

  it('ends the session when the deleted board holds the live widget', async () => {
    liveOn('w1');
    const remove = await renderBoards([
      board('a', ['w1'], 0),
      board('b', ['w2'], 1),
    ]);

    await remove('a');

    expect(sessionEnds()).toHaveLength(1);
    expect(disconnected()).toEqual([
      'sessions/owner-uid/students/s1',
      'sessions/owner-uid/students/s2',
    ]);
  });

  it('ends the session when a view-only board holding the live widget is left', async () => {
    liveOn('w1');
    const remove = await renderBoards([
      {
        ...board('viewed', ['w1'], 0),
        linkedShareId: 'share-1',
        linkedShareRole: 'viewer',
      },
      board('b', ['w2'], 1),
    ]);

    await remove.leave('viewed');

    expect(mockDeleteDashboard).toHaveBeenCalledWith('viewed');
    expect(sessionEnds()).toHaveLength(1);
    expect(disconnected()).toHaveLength(2);
  });

  it('keeps the session when another board is deleted', async () => {
    liveOn('w1');
    const remove = await renderBoards([
      board('a', ['w1'], 0),
      board('b', ['w2'], 1),
    ]);

    await remove('b');

    expect(sessionEnds()).toHaveLength(0);
  });

  it('keeps the session while a remaining board still holds the live widget', async () => {
    liveOn('w1');
    const remove = await renderBoards([
      board('a', ['w1'], 0),
      board('copy', ['w1'], 1),
    ]);

    await remove('a');

    expect(sessionEnds()).toHaveLength(0);
  });

  it('ends the session when every board holding the widget is deleted at once', async () => {
    liveOn('w1');
    const remove = await renderBoards([
      board('a', ['w1'], 0),
      board('copy', ['w1'], 1),
      board('b', ['w2'], 2),
    ]);

    await remove('a', 'copy');

    expect(sessionEnds()).toHaveLength(1);
    expect(disconnected()).toHaveLength(2);
  });

  it('keeps the session when the delete fails', async () => {
    liveOn('w1');
    mockDeleteDashboard.mockRejectedValue(new Error('denied'));
    const remove = await renderBoards([
      board('a', ['w1'], 0),
      board('b', ['w2'], 1),
    ]);

    await remove('a');

    expect(sessionEnds()).toHaveLength(0);
  });

  it('writes nothing when the session has already ended', async () => {
    liveOn('w1', false);
    const remove = await renderBoards([
      board('a', ['w1'], 0),
      board('b', ['w2'], 1),
    ]);

    await remove('a');

    expect(sessionEnds()).toHaveLength(0);
  });
});
