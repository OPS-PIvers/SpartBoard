import React, { useEffect } from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DashboardProvider } from '@/context/DashboardContext';
import { useDashboard } from '@/context/useDashboard';
import { getDoc, updateDoc } from 'firebase/firestore';
import { Dashboard } from '@/types';

const mockUser = {
  uid: 'test-user',
  displayName: 'Test User',
  email: 'test@example.com',
};

const { mockCanAccessFeature, mockCloseWallsToBoard, mockKeepOwnDrawings } =
  vi.hoisted(() => ({
    mockCanAccessFeature: vi.fn((_id?: string) => true),
    mockCloseWallsToBoard: vi.fn().mockResolvedValue(undefined),
    mockKeepOwnDrawings: vi.fn().mockResolvedValue(undefined),
  }));

vi.mock('@/utils/keepOwnDrawings', () => ({
  keepOwnDrawings: mockKeepOwnDrawings,
}));

vi.mock('@/utils/activityWallBoardAccess', () => ({
  closeWallsToBoard: mockCloseWallsToBoard,
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: mockUser,
    canAccessFeature: mockCanAccessFeature,
    isAdmin: false,
    featurePermissions: [],
    selectedBuildings: [],
    savedWidgetConfigs: {},
    saveWidgetConfig: vi.fn(),
    refreshGoogleToken: vi.fn().mockResolvedValue('mock-token'),
    profileLoaded: true,
  }),
}));

const mockLoadSharedDashboard = vi.fn();
const mockSaveDashboard = vi.fn().mockResolvedValue(undefined);
const mockDeleteDashboard = vi.fn().mockResolvedValue(undefined);
const mockJoinSharedBoard = vi.fn().mockResolvedValue(undefined);
type SharedBoardSubscribeCallback = (remote: Dashboard | null) => void;
const mockSubscribeToSharedBoard = vi.fn(
  (_shareId: string, _cb: SharedBoardSubscribeCallback) => () => undefined
);
const mockMirrorSharedBoard = vi.fn().mockResolvedValue(undefined);
const mockStopSharingBoard = vi.fn().mockResolvedValue(undefined);
const mockLeaveSharedBoard = vi.fn().mockResolvedValue(undefined);
const mockShareDashboardFirestore = vi.fn().mockResolvedValue('mock-share-id');

type SubscribeCallback = (
  dashboards: Dashboard[],
  hasPendingWrites: boolean
) => void;

let initialDashboardsSeed: Dashboard[] = [];

const mockSubscribeToDashboards = vi.fn((cb: SubscribeCallback) => {
  cb(initialDashboardsSeed, false);
  return () => {
    // no-op
  };
});

vi.mock('@/hooks/useFirestore', () => ({
  useFirestore: () => ({
    saveDashboard: mockSaveDashboard,
    saveDashboards: vi.fn().mockResolvedValue(undefined),
    deleteDashboard: mockDeleteDashboard,
    subscribeToDashboards: mockSubscribeToDashboards,
    shareDashboard: mockShareDashboardFirestore,
    loadSharedDashboard: mockLoadSharedDashboard,
    mirrorSharedBoard: mockMirrorSharedBoard,
    subscribeToSharedBoard: mockSubscribeToSharedBoard,
    joinSharedBoard: mockJoinSharedBoard,
    leaveSharedBoard: mockLeaveSharedBoard,
    stopSharingBoard: mockStopSharingBoard,
    rosters: [],
    addRoster: vi.fn(),
    updateRoster: vi.fn(),
    deleteRoster: vi.fn(),
    setViewerRoster: vi.fn(),
    viewerRosterId: null,
  }),
}));

const mockFetchShareHost = vi.fn(() =>
  Promise.resolve<{ hostStaff: boolean; shareNewer?: boolean }>({
    hostStaff: true,
    shareNewer: false,
  })
);
vi.mock('@/utils/shareMembershipClient', () => ({
  fetchShareHost: (...args: unknown[]) =>
    (mockFetchShareHost as (...a: unknown[]) => unknown)(...args),
  callShareMembership: vi.fn(() => Promise.resolve()),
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

const mockUpdateSubstituteShare = vi.fn((_input: unknown) => Promise.resolve());

vi.mock('@/hooks/useSharedCollection', () => ({
  useSharedCollection: () => ({
    shareCollection: vi.fn().mockResolvedValue('mock-collection-share-id'),
    shareSubstituteCollection: vi
      .fn()
      .mockResolvedValue('mock-collection-sub-share-id'),
    updateSubstituteShare: mockUpdateSubstituteShare,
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

describe('DashboardContext Sharing Logic', () => {
  const originalPathname = window.location.pathname;
  let replaceStateMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    initialDashboardsSeed = [];

    window.history.pushState({}, '', '/share/test-share-id');

    replaceStateMock = vi.fn();
    window.history.replaceState =
      replaceStateMock as typeof window.history.replaceState;
  });

  afterEach(() => {
    window.history.pushState({}, '', originalPathname);
  });

  it('should fetch shared dashboard and open the import picker (no auto-copy)', async () => {
    const sharedDashboard: Dashboard = {
      id: 'original-id',
      name: 'Shared Board',
      background: 'bg-slate-900',
      widgets: [],
      createdAt: 1234567890,
    };

    mockLoadSharedDashboard.mockResolvedValue(sharedDashboard);

    type CapturedImport = ReturnType<typeof useDashboard>['pendingShareImport'];
    let capturedPendingImport: CapturedImport = null;

    const Probe: React.FC = () => {
      const { pendingShareImport } = useDashboard();
      useEffect(() => {
        capturedPendingImport = pendingShareImport;
      }, [pendingShareImport]);
      return <div>Test App</div>;
    };

    render(
      <DashboardProvider>
        <Probe />
      </DashboardProvider>
    );

    await waitFor(
      () => {
        expect(mockLoadSharedDashboard).toHaveBeenCalledWith('test-share-id');
      },
      { timeout: 2000 }
    );

    await waitFor(() => {
      expect(capturedPendingImport).not.toBeNull();
      expect(capturedPendingImport?.shareId).toBe('test-share-id');
      expect(capturedPendingImport?.preview?.name).toBe('Shared Board');
      expect(capturedPendingImport?.driveBacked).toBe(false);
    });

    const sharedSave = (
      mockSaveDashboard.mock.calls as Array<[Dashboard]>
    ).find((c) => /Shared Board/.test(c[0].name));
    expect(sharedSave).toBeUndefined();
  });

  it('importSharedBoard("copy") saves a (Copy) duplicate without join', async () => {
    const sharedDashboard: Dashboard = {
      id: 'original-id',
      name: 'Shared Board',
      background: 'bg-slate-900',
      widgets: [],
      createdAt: 1234567890,
    };
    mockLoadSharedDashboard.mockResolvedValue(sharedDashboard);

    type Importer = ReturnType<typeof useDashboard>['importSharedBoard'];
    let importer: Importer | null = null;

    const Probe: React.FC = () => {
      const { pendingShareImport, importSharedBoard } = useDashboard();
      useEffect(() => {
        if (pendingShareImport && !pendingShareImport.hostChecking)
          importer = importSharedBoard;
      }, [pendingShareImport, importSharedBoard]);
      return <div>Test App</div>;
    };

    render(
      <DashboardProvider>
        <Probe />
      </DashboardProvider>
    );

    await waitFor(() => expect(importer).not.toBeNull());
    await act(async () => {
      if (importer) await importer('copy');
    });

    const copySave = (mockSaveDashboard.mock.calls as Array<[Dashboard]>).find(
      (c) => c[0].name === 'Shared Board (Copy)'
    );
    expect(copySave).toBeDefined();
    expect(copySave?.[0].id).not.toBe('original-id');
    expect(copySave?.[0].linkedShareId).toBeUndefined();
    expect(copySave?.[0].linkedShareRole).toBeUndefined();
    expect(mockJoinSharedBoard).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(replaceStateMock).toHaveBeenCalledWith(null, '', '/');
    });
  });

  it.each([
    ['carries connections with runs cleared', true],
    ['leaves connections off when the share has none', false],
  ])('importSharedBoard("copy") %s', async (_label, withConnections) => {
    const sharedDashboard: Dashboard = {
      id: 'original-id',
      name: 'Shared Board',
      background: 'bg-slate-900',
      widgets: [],
      createdAt: 1234567890,
      ...(withConnections
        ? {
            connections: [
              {
                id: 'seq-1',
                kind: 'sequence' as const,
                steps: [{ id: 's1', actions: [] }],
                repeat: 'once' as const,
                run: {
                  deviceId: 'host-device',
                  stepIndex: 1,
                  stepStartedAt: 5,
                  loops: 0,
                },
              },
              {
                id: 'follow-1',
                kind: 'follow' as const,
                leaderId: 'a',
                followerId: 'b',
              },
            ],
          }
        : {}),
    };
    mockLoadSharedDashboard.mockResolvedValue(sharedDashboard);

    type Importer = ReturnType<typeof useDashboard>['importSharedBoard'];
    let importer: Importer | null = null;

    const Probe: React.FC = () => {
      const { pendingShareImport, importSharedBoard } = useDashboard();
      useEffect(() => {
        if (pendingShareImport && !pendingShareImport.hostChecking)
          importer = importSharedBoard;
      }, [pendingShareImport, importSharedBoard]);
      return <div>Test App</div>;
    };

    render(
      <DashboardProvider>
        <Probe />
      </DashboardProvider>
    );

    await waitFor(() => expect(importer).not.toBeNull());
    await act(async () => {
      if (importer) await importer('copy');
    });

    const copySave = (mockSaveDashboard.mock.calls as Array<[Dashboard]>).find(
      (c) => c[0].name === 'Shared Board (Copy)'
    );
    expect(copySave).toBeDefined();
    if (withConnections) {
      const saved = copySave?.[0].connections ?? [];
      expect(saved).toHaveLength(2);
      expect(saved[0]).toMatchObject({ id: 'seq-1', run: null });
      expect(saved[1]).toMatchObject({ id: 'follow-1', kind: 'follow' });
    } else {
      expect(copySave?.[0]).not.toHaveProperty('connections');
    }
  });

  it('importSharedBoard("synced") tags the local board as collaborator and joins', async () => {
    const sharedDashboard: Dashboard = {
      id: 'original-id',
      name: 'Shared Board',
      background: 'bg-slate-900',
      widgets: [],
      createdAt: 1234567890,
    };
    mockLoadSharedDashboard.mockResolvedValue(sharedDashboard);

    type Importer = ReturnType<typeof useDashboard>['importSharedBoard'];
    let importer: Importer | null = null;

    const Probe: React.FC = () => {
      const { pendingShareImport, importSharedBoard } = useDashboard();
      useEffect(() => {
        if (pendingShareImport && !pendingShareImport.hostChecking)
          importer = importSharedBoard;
      }, [pendingShareImport, importSharedBoard]);
      return <div>Test App</div>;
    };

    render(
      <DashboardProvider>
        <Probe />
      </DashboardProvider>
    );

    await waitFor(() => expect(importer).not.toBeNull());
    await act(async () => {
      if (importer) await importer('synced');
    });

    const syncedSave = (
      mockSaveDashboard.mock.calls as Array<[Dashboard]>
    ).find((c) => c[0].name === 'Shared Board (Synced)');
    expect(syncedSave).toBeDefined();
    expect(syncedSave?.[0].linkedShareId).toBe('test-share-id');
    expect(syncedSave?.[0].linkedShareRole).toBe('collaborator');
    expect(mockJoinSharedBoard).toHaveBeenCalledWith(
      'test-share-id',
      'collaborator',
      expect.any(String)
    );
  });

  it('opens the picker before the host check returns, with live modes held until it does', async () => {
    mockLoadSharedDashboard.mockResolvedValue({
      id: 'original-id',
      name: 'Shared Board',
      background: 'bg-slate-900',
      widgets: [],
      createdAt: 1234567890,
      linkedShareHostName: 'Spoofed Name',
    });
    let answer: (v: { hostStaff: boolean; hostName?: string }) => void = () =>
      undefined;
    mockFetchShareHost.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        })
    );

    type Ctx = ReturnType<typeof useDashboard>;
    const latest: {
      pending: Ctx['pendingShareImport'];
      importer: Ctx['importSharedBoard'] | null;
    } = { pending: null, importer: null };
    const Probe: React.FC = () => {
      const { pendingShareImport, importSharedBoard } = useDashboard();
      useEffect(() => {
        latest.pending = pendingShareImport;
        latest.importer = importSharedBoard;
      }, [pendingShareImport, importSharedBoard]);
      return <div>Test App</div>;
    };
    render(
      <DashboardProvider>
        <Probe />
      </DashboardProvider>
    );

    await waitFor(() => expect(latest.pending?.hostChecking).toBe(true));
    expect(latest.pending?.hostName).toBeUndefined();
    await act(async () => {
      await latest.importer?.('synced');
    });
    expect(
      (mockSaveDashboard.mock.calls as Array<[Dashboard]>).find(
        (c) => c[0].name === 'Shared Board (Synced)'
      )
    ).toBeUndefined();

    act(() => answer({ hostStaff: true, hostName: 'Ms. Lee' }));
    await waitFor(() => expect(latest.pending?.hostChecking).toBeUndefined());
    expect(latest.pending?.hostStaff).toBe(true);
    await act(async () => {
      await latest.importer?.('synced');
    });
    const saved = (mockSaveDashboard.mock.calls as Array<[Dashboard]>).find(
      (c) => c[0].name === 'Shared Board (Synced)'
    );
    expect(saved?.[0].linkedShareHostName).toBe('Ms. Lee');
  });

  it('stores no host name when the server gives none, ignoring the share doc', async () => {
    mockLoadSharedDashboard.mockResolvedValue({
      id: 'original-id',
      name: 'Shared Board',
      background: 'bg-slate-900',
      widgets: [],
      createdAt: 1234567890,
      linkedShareHostName: 'Spoofed Name',
    });
    mockFetchShareHost.mockResolvedValueOnce({ hostStaff: true });

    type Ctx = ReturnType<typeof useDashboard>;
    let importer: Ctx['importSharedBoard'] | null = null;
    const Probe: React.FC = () => {
      const { pendingShareImport, importSharedBoard } = useDashboard();
      useEffect(() => {
        if (pendingShareImport?.hostStaff) importer = importSharedBoard;
      }, [pendingShareImport, importSharedBoard]);
      return <div>Test App</div>;
    };
    render(
      <DashboardProvider>
        <Probe />
      </DashboardProvider>
    );
    await waitFor(() => expect(importer).not.toBeNull());
    await act(async () => {
      if (importer) await importer('synced');
    });
    const saved = (mockSaveDashboard.mock.calls as Array<[Dashboard]>).find(
      (c) => c[0].name === 'Shared Board (Synced)'
    );
    expect(saved).toBeDefined();
    expect(saved?.[0].linkedShareHostName).toBeUndefined();
  });

  it('importSharedBoard("view-only") tags the local board as viewer', async () => {
    const sharedDashboard: Dashboard = {
      id: 'original-id',
      name: 'Shared Board',
      background: 'bg-slate-900',
      widgets: [],
      createdAt: 1234567890,
    };
    mockLoadSharedDashboard.mockResolvedValue(sharedDashboard);

    type Importer = ReturnType<typeof useDashboard>['importSharedBoard'];
    let importer: Importer | null = null;

    const Probe: React.FC = () => {
      const { pendingShareImport, importSharedBoard } = useDashboard();
      useEffect(() => {
        if (pendingShareImport && !pendingShareImport.hostChecking)
          importer = importSharedBoard;
      }, [pendingShareImport, importSharedBoard]);
      return <div>Test App</div>;
    };

    render(
      <DashboardProvider>
        <Probe />
      </DashboardProvider>
    );

    await waitFor(() => expect(importer).not.toBeNull());
    await act(async () => {
      if (importer) await importer('view-only');
    });

    const viewSave = (mockSaveDashboard.mock.calls as Array<[Dashboard]>).find(
      (c) => c[0].name === 'Shared Board (View-Only)'
    );
    expect(viewSave).toBeDefined();
    expect(viewSave?.[0].linkedShareRole).toBe('viewer');
    expect(mockJoinSharedBoard).toHaveBeenCalledWith(
      'test-share-id',
      'viewer',
      expect.any(String)
    );
  });

  describe('mirror cancellation on detach', () => {
    beforeEach(() => {
      window.history.pushState({}, '', '/');
    });

    it('host stopSharingDashboard cancels a pending mirror write within the 500ms debounce window', async () => {
      const linkedDashboard: Dashboard = {
        id: 'local-dash-1',
        name: 'My Linked Board',
        background: 'bg-slate-800',
        widgets: [
          {
            id: 'w1',
            type: 'clock',
            x: 0,
            y: 0,
            w: 100,
            h: 100,
            z: 1,
            flipped: false,
            config: {},
          },
        ],
        createdAt: 1234567890,
        linkedShareId: 'test-share-id',
        linkedShareRole: 'owner',
      };
      initialDashboardsSeed = [linkedDashboard];

      type Stop = ReturnType<typeof useDashboard>['stopSharingDashboard'];
      type Update = ReturnType<typeof useDashboard>['updateWidget'];
      type Load = ReturnType<typeof useDashboard>['loadDashboard'];
      let stop: Stop | null = null;
      let update: Update | null = null;
      let load: Load | null = null;

      const Probe: React.FC = () => {
        const { stopSharingDashboard, updateWidget, loadDashboard } =
          useDashboard();
        useEffect(() => {
          stop = stopSharingDashboard;
          update = updateWidget;
          load = loadDashboard;
        }, [stopSharingDashboard, updateWidget, loadDashboard]);
        return <div>Test App</div>;
      };

      vi.useFakeTimers();
      try {
        render(
          <DashboardProvider>
            <Probe />
          </DashboardProvider>
        );

        await vi.waitFor(() => {
          expect(stop).not.toBeNull();
          expect(update).not.toBeNull();
          expect(load).not.toBeNull();
        });

        act(() => {
          if (load) load('local-dash-1');
        });
        act(() => {
          if (update) update('w1', { x: 50 });
        });

        await act(async () => {
          if (stop) await stop('local-dash-1');
        });

        mockMirrorSharedBoard.mockClear();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1000);
        });

        expect(mockMirrorSharedBoard).not.toHaveBeenCalled();
        expect(mockStopSharingBoard).toHaveBeenCalledWith('test-share-id');
      } finally {
        vi.useRealTimers();
      }
    });

    it('host stopSharingDashboard clears linkedShareId on the local board', async () => {
      const linkedDashboard: Dashboard = {
        id: 'local-dash-2',
        name: 'My Linked Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1234567890,
        linkedShareId: 'test-share-id',
        linkedShareRole: 'owner',
        linkedShareHostName: 'Test User',
      };
      initialDashboardsSeed = [linkedDashboard];

      type Stop = ReturnType<typeof useDashboard>['stopSharingDashboard'];
      let stop: Stop | null = null;
      let observed: Dashboard | undefined;

      const Probe: React.FC = () => {
        const { stopSharingDashboard, dashboards } = useDashboard();
        useEffect(() => {
          stop = stopSharingDashboard;
          observed = dashboards.find((d) => d.id === 'local-dash-2');
        }, [stopSharingDashboard, dashboards]);
        return <div>Test App</div>;
      };

      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );

      await waitFor(() => {
        expect(stop).not.toBeNull();
        expect(observed?.linkedShareId).toBe('test-share-id');
      });

      await act(async () => {
        if (stop) await stop('local-dash-2');
      });

      await waitFor(() => {
        expect(observed?.linkedShareId).toBeUndefined();
        expect(observed?.linkedShareRole).toBeUndefined();
      });
      expect(mockStopSharingBoard).toHaveBeenCalledWith('test-share-id');
      const detachedUpdate = vi
        .mocked(updateDoc)
        .mock.calls.find((c) =>
          (c[0] as unknown as { __path?: string }).__path?.endsWith(
            'local-dash-2'
          )
        );
      expect(detachedUpdate).toBeDefined();
      const patch = (detachedUpdate?.[1] ?? {}) as Record<string, unknown>;
      expect(Object.keys(patch).sort()).toEqual([
        'linkedShareEnded',
        'linkedShareHostDashboardId',
        'linkedShareHostName',
        'linkedShareHostUid',
        'linkedShareId',
        'linkedShareRole',
        'updatedAt',
      ]);
    });

    it('shareDashboard writes only the link fields, not the whole board', async () => {
      const activeBoard: Dashboard = {
        id: 'active-board',
        name: 'Active Board',
        background: 'bg-slate-900',
        widgets: [],
        createdAt: 1,
      };
      const otherBoard: Dashboard = {
        id: 'other-board',
        name: 'Not The Active Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1234567890,
      };
      initialDashboardsSeed = [activeBoard, otherBoard];

      type Share = ReturnType<typeof useDashboard>['shareDashboard'];
      let share: Share | null = null;

      const Probe: React.FC = () => {
        const { shareDashboard } = useDashboard();
        useEffect(() => {
          share = shareDashboard;
        }, [shareDashboard]);
        return <div>Test App</div>;
      };

      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );

      await waitFor(() => expect(share).not.toBeNull());

      mockSaveDashboard.mockClear();

      await act(async () => {
        if (share) await share(otherBoard, 'synced');
      });

      expect(mockSaveDashboard).not.toHaveBeenCalled();

      const linkUpdate = vi
        .mocked(updateDoc)
        .mock.calls.find((c) =>
          (c[0] as unknown as { __path?: string }).__path?.endsWith(
            'other-board'
          )
        );
      expect(linkUpdate).toBeDefined();
      const patch = (linkUpdate?.[1] ?? {}) as Record<string, unknown>;
      expect(Object.keys(patch).sort()).toEqual([
        'linkedShareEnded',
        'linkedShareHostName',
        'linkedShareHostUid',
        'linkedShareId',
        'linkedShareRole',
        'updatedAt',
      ]);
      expect(patch.linkedShareId).toBe('mock-share-id');
      expect(patch.linkedShareRole).toBe('owner');
      expect(patch.linkedShareHostName).toBe('Test User');
      expect(patch.linkedShareHostUid).toBe('test-user');
      expect(patch.linkedShareEnded).toBe(false);
      expect(patch.updatedAt).toEqual(expect.any(Number));
    });

    it('guest stopSharingDashboard calls leaveSharedBoard, not stopSharingBoard', async () => {
      const linkedDashboard: Dashboard = {
        id: 'guest-dash',
        name: 'Joined Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1234567890,
        linkedShareId: 'test-share-id',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-a',
      };
      initialDashboardsSeed = [linkedDashboard];

      type Stop = ReturnType<typeof useDashboard>['stopSharingDashboard'];
      let stop: Stop | null = null;

      const Probe: React.FC = () => {
        const { stopSharingDashboard } = useDashboard();
        useEffect(() => {
          stop = stopSharingDashboard;
        }, [stopSharingDashboard]);
        return <div>Test App</div>;
      };

      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );

      await waitFor(() => expect(stop).not.toBeNull());

      await act(async () => {
        if (stop) await stop('guest-dash');
      });

      expect(mockLeaveSharedBoard).toHaveBeenCalledWith('test-share-id');
      expect(mockKeepOwnDrawings).toHaveBeenCalledWith(
        expect.anything(),
        'test-user',
        expect.objectContaining({ id: 'guest-dash' })
      );
      expect(mockKeepOwnDrawings.mock.invocationCallOrder[0]).toBeLessThan(
        mockLeaveSharedBoard.mock.invocationCallOrder[0]
      );
      expect(mockStopSharingBoard).not.toHaveBeenCalled();
      expect(mockCloseWallsToBoard).toHaveBeenCalledWith(
        'test-user',
        'test-share-id',
        new Set()
      );
    });
  });

  describe('intendedMode propagation', () => {
    it('pendingShareImport carries intendedMode when the share doc has one', async () => {
      const sharedDashboard = {
        id: 'orig',
        name: 'Picked View-Only',
        background: 'bg-slate-900',
        widgets: [],
        createdAt: 1,
        intendedMode: 'view-only' as const,
      };
      mockLoadSharedDashboard.mockResolvedValue(sharedDashboard);

      type CapturedImport = ReturnType<
        typeof useDashboard
      >['pendingShareImport'];
      let captured: CapturedImport = null;
      const Probe: React.FC = () => {
        const { pendingShareImport } = useDashboard();
        useEffect(() => {
          captured = pendingShareImport;
        }, [pendingShareImport]);
        return <div />;
      };
      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );

      await waitFor(() => {
        expect(captured).not.toBeNull();
        expect(captured?.intendedMode).toBe('view-only');
      });
    });
  });

  describe('host board id on synced boards', () => {
    beforeEach(() => {
      window.history.pushState({}, '', '/');
    });

    const run = async (
      role: 'viewer' | 'collaborator' | 'owner',
      remotes: Array<Record<string, unknown>>
    ) => {
      let subscribeCb: ((remote: Dashboard | null) => void) | null = null;
      mockSubscribeToSharedBoard.mockImplementation(
        (_id: string, cb: (remote: Dashboard | null) => void) => {
          subscribeCb = cb;
          return () => undefined;
        }
      );
      initialDashboardsSeed = [
        {
          id: 'b1',
          name: 'B',
          background: 'bg-slate-800',
          widgets: [],
          createdAt: 1,
          linkedShareId: 'share-h',
          linkedShareRole: role,
          linkedShareHostUid: 'host-a',
        },
      ];
      let captured: Dashboard[] = [];
      const Probe: React.FC = () => {
        const { dashboards } = useDashboard();
        useEffect(() => {
          captured = dashboards;
        }, [dashboards]);
        return <div />;
      };
      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );
      await waitFor(() => expect(subscribeCb).not.toBeNull());
      const seen: Array<string | null | undefined> = [];
      for (const remote of remotes) {
        act(() => {
          if (subscribeCb) {
            subscribeCb({
              id: 'share-h',
              name: 'B',
              background: 'bg-slate-800',
              widgets: [],
              createdAt: 1,
              linkedShareHostUid: 'host-a',
              ...remote,
            });
          }
        });
        await waitFor(() =>
          expect(captured.find((d) => d.id === 'b1')).toBeDefined()
        );
        seen.push(
          captured.find((d) => d.id === 'b1')?.linkedShareHostDashboardId
        );
      }
      return seen;
    };

    it('records it for a viewer of a view-only share', async () => {
      const seen = await run('viewer', [
        { intendedMode: 'view-only', hostDashboardId: 'host-board' },
      ]);
      expect(seen).toEqual(['host-board']);
    });

    it('commits a snapshot that changes only the host board id', async () => {
      const seen = await run('viewer', [
        { intendedMode: 'synced', hostDashboardId: 'one' },
        { intendedMode: 'synced', hostDashboardId: 'two' },
      ]);
      expect(seen).toEqual(['one', 'two']);
    });

    it('records it for a collaborator of a synced share', async () => {
      const seen = await run('collaborator', [
        { intendedMode: 'synced', hostDashboardId: 'host-board' },
      ]);
      expect(seen).toEqual(['host-board']);
    });

    it('leaves the owner without it', async () => {
      const seen = await run('owner', [
        { intendedMode: 'synced', hostDashboardId: 'host-board' },
      ]);
      expect(seen).toEqual([undefined]);
    });

    it('ignores it on a share with no intended mode', async () => {
      const seen = await run('viewer', [{ hostDashboardId: 'host-board' }]);
      expect(seen).toEqual([null]);
    });

    it('drops it when the share is replaced by one with no intended mode', async () => {
      const seen = await run('viewer', [
        { intendedMode: 'view-only', hostDashboardId: 'host-board' },
        { hostDashboardId: 'host-board', name: 'Renamed' },
      ]);
      expect(seen).toEqual(['host-board', null]);
    });

    const savedHostBoards = () =>
      vi
        .mocked(updateDoc)
        .mock.calls.map((c) => c[1] as unknown as Record<string, unknown>)
        .filter((patch) => 'linkedShareHostDashboardId' in patch)
        .map((patch) => patch.linkedShareHostDashboardId);

    it('records it for a collaborator who wrote to the share last', async () => {
      const seen = await run('collaborator', [
        {
          intendedMode: 'synced',
          hostDashboardId: 'host-board',
          updatedBy: 'test-user',
        },
      ]);
      expect(seen).toEqual(['host-board']);
    });

    it('saves it on the teacher’s own board, once', async () => {
      const remote = { intendedMode: 'synced', hostDashboardId: 'host-board' };
      await run('collaborator', [remote, remote, { ...remote, name: 'Again' }]);
      expect(savedHostBoards()).toEqual(['host-board']);
    });

    it('saves that an older share has no host board', async () => {
      const seen = await run('collaborator', [{ intendedMode: 'synced' }]);
      expect(seen).toEqual([null]);
      expect(savedHostBoards()).toEqual([null]);
    });
  });

  describe('view-only deletion lifecycle', () => {
    beforeEach(() => {
      window.history.pushState({}, '', '/');
    });

    it('viewer is detached from the dashboards list when host stops sharing', async () => {
      let subscribeCb: ((remote: Dashboard | null) => void) | null = null;
      mockSubscribeToSharedBoard.mockImplementation(
        (_id: string, cb: (remote: Dashboard | null) => void) => {
          subscribeCb = cb;
          return () => undefined;
        }
      );

      const linked: Dashboard = {
        id: 'view-board',
        name: 'View Only Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-vo',
        linkedShareRole: 'viewer',
        linkedShareHostUid: 'host-a',
        linkedShareHostName: 'Other Teacher',
      };
      const otherBoard: Dashboard = {
        id: 'fallback',
        name: 'Fallback',
        background: 'bg-slate-900',
        widgets: [],
        createdAt: 2,
      };
      initialDashboardsSeed = [linked, otherBoard];

      let capturedDashboards: Dashboard[] = [];
      const Probe: React.FC = () => {
        const { dashboards } = useDashboard();
        useEffect(() => {
          capturedDashboards = dashboards;
        }, [dashboards]);
        return <div />;
      };

      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );

      await waitFor(() => {
        expect(subscribeCb).not.toBeNull();
        expect(capturedDashboards.length).toBe(2);
      });

      mockDeleteDashboard.mockClear();
      act(() => {
        if (subscribeCb) subscribeCb(null);
      });

      await waitFor(() => {
        expect(capturedDashboards.find((d) => d.id === 'view-board')).toBe(
          undefined
        );
        expect(mockDeleteDashboard).toHaveBeenCalledWith('view-board');
      });
    });

    it('synced collaborator keeps their dashboard when host stops sharing (linkedShareEnded set)', async () => {
      let subscribeCb: ((remote: Dashboard | null) => void) | null = null;
      mockSubscribeToSharedBoard.mockImplementation(
        (_id: string, cb: (remote: Dashboard | null) => void) => {
          subscribeCb = cb;
          return () => undefined;
        }
      );

      const linked: Dashboard = {
        id: 'collab-board',
        name: 'Synced Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-sync',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-a',
        linkedShareHostName: 'Other Teacher',
      };
      initialDashboardsSeed = [linked];

      let capturedDashboards: Dashboard[] = [];
      const Probe: React.FC = () => {
        const { dashboards } = useDashboard();
        useEffect(() => {
          capturedDashboards = dashboards;
        }, [dashboards]);
        return <div />;
      };

      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );

      await waitFor(() => expect(subscribeCb).not.toBeNull());

      mockDeleteDashboard.mockClear();
      act(() => {
        if (subscribeCb) subscribeCb(null);
      });

      await waitFor(() => {
        const board = capturedDashboards.find((d) => d.id === 'collab-board');
        expect(board).toBeDefined();
        expect(board?.linkedShareEnded).toBe(true);
      });
      expect(mockDeleteDashboard).not.toHaveBeenCalled();
      await waitFor(() =>
        expect(mockCloseWallsToBoard).toHaveBeenCalledWith(
          'test-user',
          'share-sync',
          new Set()
        )
      );
      act(() => {
        if (subscribeCb) subscribeCb(null);
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(mockCloseWallsToBoard).toHaveBeenCalledTimes(1);
    });

    it("keeps the collaborator's walls open when the share still exists (cache miss or listener error)", async () => {
      vi.mocked(getDoc).mockImplementation((ref) =>
        Promise.resolve(
          ((ref as unknown as { __path: string }).__path ===
          'shared_boards/share-live'
            ? {
                exists: () => true,
                data: () => ({ originalAuthor: 'host-a' }),
              }
            : { exists: () => false, data: () => undefined }) as never
        )
      );
      const { emitNull } = await renderSubscribedBoard({
        id: 'collab-board',
        name: 'Synced Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-live',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-a',
      });

      emitNull();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(mockCloseWallsToBoard).not.toHaveBeenCalled();
    });

    const renderSubscribedBoard = async (
      board: Dashboard,
      others: Dashboard[] = []
    ) => {
      let subscribeCb: ((remote: Dashboard | null) => void) | null = null;
      mockSubscribeToSharedBoard.mockImplementation(
        (_id: string, cb: (remote: Dashboard | null) => void) => {
          subscribeCb = cb;
          return () => undefined;
        }
      );
      initialDashboardsSeed = [board, ...others];
      const captured: { current: Dashboard[] } = { current: [] };
      let loadBoard: (id: string) => void = () => undefined;
      const Probe: React.FC = () => {
        const { dashboards, loadDashboard } = useDashboard();
        useEffect(() => {
          captured.current = dashboards;
          loadBoard = loadDashboard;
        }, [dashboards, loadDashboard]);
        return <div />;
      };
      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );
      await waitFor(() => expect(subscribeCb).not.toBeNull());
      return {
        captured,
        load: (id: string) => loadBoard(id),
        emit: (remote: Dashboard) =>
          act(() => {
            subscribeCb?.(remote);
          }),
        emitNull: () =>
          act(() => {
            subscribeCb?.(null);
          }),
      };
    };

    it('treats a share re-created under the same id by another host as ended', async () => {
      const { captured, emit } = await renderSubscribedBoard({
        id: 'collab-board',
        name: 'Synced Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-sync',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-a',
      });

      emit({
        id: 'share-sync',
        name: 'Someone else',
        background: 'bg-red-500',
        widgets: [],
        createdAt: 2,
        linkedShareHostUid: 'host-b',
      });

      await waitFor(() => {
        const board = captured.current.find((d) => d.id === 'collab-board');
        expect(board?.linkedShareEnded).toBe(true);
        expect(board?.background).toBe('bg-slate-800');
      });
    });

    it('records the host from the first snapshot for a board joined before it was recorded', async () => {
      const { captured, emit } = await renderSubscribedBoard({
        id: 'collab-board',
        name: 'Synced Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-sync',
        linkedShareRole: 'collaborator',
      });

      emit({
        id: 'share-sync',
        name: 'Synced Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareHostUid: 'host-a',
      });

      await waitFor(() => {
        const board = captured.current.find((d) => d.id === 'collab-board');
        expect(board?.linkedShareHostUid).toBe('host-a');
        expect(board?.linkedShareEnded).not.toBe(true);
      });
      expect(mockFetchShareHost).toHaveBeenCalledWith(
        'share-sync',
        'collab-board'
      );
    });

    it('ends a host-less board whose share was re-created after it joined, adopting nothing', async () => {
      mockFetchShareHost.mockResolvedValueOnce({
        hostStaff: true,
        shareNewer: true,
      });
      const { captured, emit } = await renderSubscribedBoard({
        id: 'collab-board',
        name: 'Synced Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-sync',
        linkedShareRole: 'collaborator',
      });

      emit({
        id: 'share-sync',
        name: 'Attacker board',
        background: 'bg-red-500',
        widgets: [],
        createdAt: 2,
        linkedShareHostUid: 'attacker',
      });

      await waitFor(() => {
        const board = captured.current.find((d) => d.id === 'collab-board');
        expect(board?.linkedShareEnded).toBe(true);
      });
      const board = captured.current.find((d) => d.id === 'collab-board');
      expect(board?.linkedShareHostUid).toBeUndefined();
      expect(board?.background).toBe('bg-slate-800');
    });

    it('backs off when the host check keeps failing, then asks again on reopening and on reconnecting', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        mockFetchShareHost.mockReset();
        mockFetchShareHost.mockRejectedValue(new Error('not deployed'));
        const { captured, emit, load } = await renderSubscribedBoard(
          {
            id: 'collab-board',
            name: 'Synced Board',
            background: 'bg-slate-800',
            widgets: [],
            createdAt: 1,
            linkedShareId: 'share-sync',
            linkedShareRole: 'collaborator',
          },
          [
            {
              id: 'other-board',
              name: 'Other',
              background: 'bg-slate-800',
              widgets: [],
              createdAt: 2,
            },
          ]
        );
        const snapshot = (n: number) => ({
          id: 'share-sync',
          name: `Synced Board ${n}`,
          background: 'bg-slate-800',
          widgets: [],
          createdAt: 1,
          linkedShareHostUid: 'host-a',
        });
        emit(snapshot(0));
        await waitFor(() =>
          expect(mockFetchShareHost).toHaveBeenCalledTimes(1)
        );
        for (let i = 1; i < 5; i++) emit(snapshot(i));
        await act(async () => {
          await Promise.resolve();
        });
        expect(mockFetchShareHost).toHaveBeenCalledTimes(1);
        for (let i = 0; i < 6; i++) {
          await act(async () => {
            await vi.advanceTimersByTimeAsync(130_000);
          });
          emit(snapshot(10 + i));
        }
        expect(mockFetchShareHost).toHaveBeenCalledTimes(4);
        const hostOf = () =>
          captured.current.find((d) => d.id === 'collab-board')
            ?.linkedShareHostUid;
        expect(hostOf()).toBeUndefined();

        act(() => load('other-board'));
        expect(mockFetchShareHost).toHaveBeenCalledTimes(4);
        act(() => load('collab-board'));
        await waitFor(() =>
          expect(mockFetchShareHost).toHaveBeenCalledTimes(5)
        );
        await act(async () => {
          await Promise.resolve();
        });

        mockFetchShareHost.mockResolvedValue({
          hostStaff: true,
          shareNewer: false,
        });
        act(() => {
          window.dispatchEvent(new Event('online'));
        });
        await waitFor(() => expect(hostOf()).toBe('host-a'));
        expect(mockFetchShareHost).toHaveBeenCalledTimes(6);
        act(() => {
          window.dispatchEvent(new Event('online'));
        });
        expect(mockFetchShareHost).toHaveBeenCalledTimes(6);
      } finally {
        mockFetchShareHost.mockReset();
        mockFetchShareHost.mockResolvedValue({
          hostStaff: true,
          shareNewer: false,
        });
        vi.useRealTimers();
      }
    });

    it('records its own share as host without asking the server', async () => {
      mockFetchShareHost.mockClear();
      const { captured, emit } = await renderSubscribedBoard({
        id: 'own-board',
        name: 'Mine',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-own',
        linkedShareRole: 'owner',
      });

      emit({
        id: 'share-own',
        name: 'Mine',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareHostUid: 'test-user',
      });

      await waitFor(() => {
        const board = captured.current.find((d) => d.id === 'own-board');
        expect(board?.linkedShareHostUid).toBe('test-user');
      });
      expect(mockFetchShareHost).not.toHaveBeenCalled();
    });

    it('never records a host on a board whose share already ended', async () => {
      const { captured, emit } = await renderSubscribedBoard({
        id: 'collab-board',
        name: 'Synced Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-sync',
        linkedShareRole: 'collaborator',
        linkedShareEnded: true,
      });

      emit({
        id: 'share-sync',
        name: 'Someone else',
        background: 'bg-red-500',
        widgets: [],
        createdAt: 2,
        linkedShareHostUid: 'newcomer',
      });

      await new Promise((resolve) => setTimeout(resolve, 20));
      const board = captured.current.find((d) => d.id === 'collab-board');
      expect(board?.linkedShareHostUid).toBeUndefined();
    });

    it('keeps an ended board ended when the server does not confirm the share is back', async () => {
      const { captured, emit } = await renderSubscribedBoard({
        id: 'collab-board',
        name: 'Synced Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-sync',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-a',
        linkedShareEnded: true,
      });

      emit({
        id: 'share-sync',
        name: 'Someone else',
        background: 'bg-red-500',
        widgets: [],
        createdAt: 2,
        linkedShareHostUid: 'host-a',
      });

      await new Promise((resolve) => setTimeout(resolve, 20));
      const board = captured.current.find((d) => d.id === 'collab-board');
      expect(board?.linkedShareEnded).toBe(true);
      expect(board?.background).toBe('bg-slate-800');
    });

    describe('ending and re-attaching against the server', () => {
      const serverDoc = (originalAuthor: string | null) =>
        vi.mocked(getDoc).mockImplementation(
          () =>
            Promise.resolve({
              exists: () => originalAuthor !== null,
              data: () => (originalAuthor ? { originalAuthor } : undefined),
            }) as never
        );
      const collab = (ended: boolean): Dashboard => ({
        id: 'collab-board',
        name: 'Synced Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-sync',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-a',
        ...(ended ? { linkedShareEnded: true } : {}),
      });
      const back = (host: string): Dashboard => ({
        id: 'share-sync',
        name: 'Synced Board',
        background: 'bg-red-500',
        widgets: [],
        createdAt: 2,
        linkedShareHostUid: host,
      });
      const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
      afterEach(() => {
        vi.mocked(getDoc).mockResolvedValue({
          exists: () => false,
          data: () => undefined,
        } as never);
      });

      it('does not end a board on a null the server contradicts', async () => {
        serverDoc('host-a');
        const { captured, emitNull } = await renderSubscribedBoard(
          collab(false)
        );
        emitNull();
        await settle();
        expect(
          captured.current.find((d) => d.id === 'collab-board')
            ?.linkedShareEnded
        ).not.toBe(true);
      });

      it('does not end a board when the server cannot be reached', async () => {
        vi.mocked(getDoc).mockRejectedValue(new Error('offline'));
        const { captured, emitNull } = await renderSubscribedBoard(
          collab(false)
        );
        emitNull();
        await settle();
        expect(
          captured.current.find((d) => d.id === 'collab-board')
            ?.linkedShareEnded
        ).not.toBe(true);
      });

      it('ends a board when the server denies reading the share', async () => {
        vi.mocked(getDoc).mockRejectedValue(
          Object.assign(new Error('denied'), { code: 'permission-denied' })
        );
        const { captured, emitNull } = await renderSubscribedBoard(
          collab(false)
        );
        emitNull();
        await waitFor(() =>
          expect(
            captured.current.find((d) => d.id === 'collab-board')
              ?.linkedShareEnded
          ).toBe(true)
        );
      });

      it('listens again with a growing delay after a transient error', async () => {
        vi.mocked(getDoc).mockRejectedValue(
          Object.assign(new Error('down'), { code: 'unavailable' })
        );
        const { captured, emitNull } = await renderSubscribedBoard(
          collab(false)
        );
        const calls = () => mockSubscribeToSharedBoard.mock.calls.length;
        const before = calls();
        vi.useFakeTimers();
        try {
          emitNull();
          await act(async () => {
            await vi.advanceTimersByTimeAsync(4_000);
          });
          expect(calls()).toBe(before);
          await act(async () => {
            await vi.advanceTimersByTimeAsync(1_500);
          });
          expect(calls()).toBe(before + 1);
          emitNull();
          await act(async () => {
            await vi.advanceTimersByTimeAsync(10_000);
          });
          expect(calls()).toBe(before + 1);
          await act(async () => {
            await vi.advanceTimersByTimeAsync(20_000);
          });
          expect(calls()).toBe(before + 2);
        } finally {
          vi.useRealTimers();
        }
        expect(
          captured.current.find((d) => d.id === 'collab-board')
            ?.linkedShareEnded
        ).not.toBe(true);
      });

      it('listens again when the server still has the share', async () => {
        serverDoc('host-a');
        const { emitNull } = await renderSubscribedBoard(collab(false));
        const before = mockSubscribeToSharedBoard.mock.calls.length;
        vi.useFakeTimers();
        try {
          emitNull();
          await act(async () => {
            await vi.advanceTimersByTimeAsync(5_500);
          });
          expect(mockSubscribeToSharedBoard.mock.calls.length).toBe(before + 1);
        } finally {
          vi.useRealTimers();
        }
      });

      it('checks an end while a re-attach check is pending', async () => {
        let release: (v: unknown) => void = () => undefined;
        vi.mocked(getDoc).mockImplementationOnce(
          () => new Promise((resolve) => (release = resolve)) as never
        );
        serverDoc(null);
        const { captured, emit, emitNull } = await renderSubscribedBoard(
          collab(true)
        );
        const before = vi.mocked(getDoc).mock.calls.length;
        emit(back('host-a'));
        emitNull();
        await settle();
        expect(vi.mocked(getDoc).mock.calls.length).toBe(before + 2);
        release({
          exists: () => true,
          data: () => ({ originalAuthor: 'host-a' }),
        });
        await settle();
        expect(
          captured.current.find((d) => d.id === 'collab-board')
            ?.linkedShareEnded
        ).toBe(true);
      });

      it('handles a newer snapshot afresh when a pending check resolves late', async () => {
        let release: (v: unknown) => void = () => undefined;
        vi.mocked(getDoc).mockImplementationOnce(
          () => new Promise((resolve) => (release = resolve)) as never
        );
        const { captured, emit } = await renderSubscribedBoard(collab(true));
        emit(back('host-a'));
        emit(back('attacker'));
        release({
          exists: () => true,
          data: () => ({ originalAuthor: 'host-a' }),
        });
        await settle();
        const board = captured.current.find((d) => d.id === 'collab-board');
        expect(board?.linkedShareEnded).toBe(true);
        expect(board?.background).toBe('bg-slate-800');
      });

      it('ends a board once the server confirms the share is gone', async () => {
        serverDoc(null);
        const { captured, emitNull } = await renderSubscribedBoard(
          collab(false)
        );
        emitNull();
        await waitFor(() =>
          expect(
            captured.current.find((d) => d.id === 'collab-board')
              ?.linkedShareEnded
          ).toBe(true)
        );
      });

      it('re-attaches an ended board when the server confirms the recorded host’s share is back', async () => {
        serverDoc('host-a');
        const { captured, emit } = await renderSubscribedBoard(collab(true));
        emit(back('host-a'));
        await waitFor(() => {
          const board = captured.current.find((d) => d.id === 'collab-board');
          expect(board?.linkedShareEnded).toBe(false);
          expect(board?.background).toBe('bg-red-500');
        });
      });

      it('keeps an ended board ended when the server names another host', async () => {
        serverDoc('attacker');
        const { captured, emit } = await renderSubscribedBoard(collab(true));
        emit(back('host-a'));
        await settle();
        const board = captured.current.find((d) => d.id === 'collab-board');
        expect(board?.linkedShareEnded).toBe(true);
        expect(board?.background).toBe('bg-slate-800');
      });

      it('never re-attaches an ended board from a snapshot by another host', async () => {
        serverDoc('attacker');
        const { captured, emit } = await renderSubscribedBoard(collab(true));
        emit(back('attacker'));
        await settle();
        const board = captured.current.find((d) => d.id === 'collab-board');
        expect(board?.linkedShareEnded).toBe(true);
        expect(board?.background).toBe('bg-slate-800');
      });
    });

    it('treats a share doc without the recorded host as ended', async () => {
      const { captured, emit } = await renderSubscribedBoard({
        id: 'collab-board',
        name: 'Synced Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-sync',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-a',
      });

      emit({
        id: 'share-sync',
        name: 'Someone else',
        background: 'bg-red-500',
        widgets: [],
        createdAt: 2,
      });

      await waitFor(() => {
        const board = captured.current.find((d) => d.id === 'collab-board');
        expect(board?.linkedShareEnded).toBe(true);
        expect(board?.background).toBe('bg-slate-800');
      });
    });

    it('viewer leaving the board (Leave button) deletes the local copy', async () => {
      const linked: Dashboard = {
        id: 'view-board',
        name: 'View Only Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-vo',
        linkedShareRole: 'viewer',
        linkedShareHostUid: 'host-a',
      };
      initialDashboardsSeed = [linked];

      type Stop = ReturnType<typeof useDashboard>['stopSharingDashboard'];
      let stop: Stop | null = null;
      const Probe: React.FC = () => {
        const { stopSharingDashboard } = useDashboard();
        useEffect(() => {
          stop = stopSharingDashboard;
        }, [stopSharingDashboard]);
        return <div />;
      };

      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );

      await waitFor(() => expect(stop).not.toBeNull());

      mockDeleteDashboard.mockClear();
      await act(async () => {
        if (stop) await stop('view-board');
      });

      expect(mockLeaveSharedBoard).toHaveBeenCalledWith('share-vo');
      expect(mockDeleteDashboard).toHaveBeenCalledWith('view-board');
    });
  });

  describe('annotation sync', () => {
    beforeEach(() => {
      window.history.pushState({}, '', '/');
    });

    it("undoAnnotation only removes the local user's most recent stroke", async () => {
      const linked: Dashboard = {
        id: 'sync-board',
        name: 'Synced Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-sync',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-a',
        annotationOverlay: {
          objects: [
            {
              id: 'a1',
              kind: 'path',
              z: 1,
              points: [{ x: 0, y: 0 }],
              color: '#000',
              width: 2,
              authorUid: 'other-user',
            },
            {
              id: 'a2',
              kind: 'path',
              z: 2,
              points: [{ x: 1, y: 1 }],
              color: '#000',
              width: 2,
              authorUid: 'test-user',
            },
            {
              id: 'a3',
              kind: 'path',
              z: 3,
              points: [{ x: 2, y: 2 }],
              color: '#000',
              width: 2,
              authorUid: 'other-user',
            },
          ],
          updatedAt: 1,
        },
      };
      initialDashboardsSeed = [linked];

      type Undo = ReturnType<typeof useDashboard>['undoAnnotation'];
      type Load = ReturnType<typeof useDashboard>['loadDashboard'];
      let undo: Undo | null = null;
      let load: Load | null = null;
      let captured: Dashboard | undefined;

      const Probe: React.FC = () => {
        const { undoAnnotation, loadDashboard, dashboards } = useDashboard();
        useEffect(() => {
          undo = undoAnnotation;
          load = loadDashboard;
          captured = dashboards.find((d) => d.id === 'sync-board');
        }, [undoAnnotation, loadDashboard, dashboards]);
        return <div />;
      };

      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );

      await waitFor(() => {
        expect(undo).not.toBeNull();
        expect(load).not.toBeNull();
      });

      act(() => {
        if (load) load('sync-board');
      });
      act(() => {
        if (undo) undo();
      });

      await waitFor(() => {
        const objects = captured?.annotationOverlay?.objects ?? [];
        const ids = objects.map((o) => o.id);
        expect(ids).toEqual(['a1', 'a3']);
      });
    });

    it('subscribe path applies remote annotationOverlay to local dashboard', async () => {
      let subscribeCb: ((remote: Dashboard | null) => void) | null = null;
      mockSubscribeToSharedBoard.mockImplementation(
        (_id: string, cb: (remote: Dashboard | null) => void) => {
          subscribeCb = cb;
          return () => undefined;
        }
      );

      const linked: Dashboard = {
        id: 'view-board',
        name: 'View Only Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-vo',
        linkedShareRole: 'viewer',
        linkedShareHostUid: 'host-a',
      };
      initialDashboardsSeed = [linked];

      let captured: Dashboard | undefined;
      const Probe: React.FC = () => {
        const { dashboards } = useDashboard();
        useEffect(() => {
          captured = dashboards.find((d) => d.id === 'view-board');
        }, [dashboards]);
        return <div />;
      };

      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );

      await waitFor(() => expect(subscribeCb).not.toBeNull());

      const remote = {
        ...linked,
        annotationOverlay: {
          objects: [
            {
              id: 'host-stroke',
              kind: 'path' as const,
              z: 1,
              points: [{ x: 5, y: 5 }],
              color: '#f00',
              width: 4,
              authorUid: 'other-user',
            },
          ],
          updatedAt: 99,
        },
        updatedBy: 'other-user',
      } as unknown as Dashboard;

      act(() => {
        if (subscribeCb) subscribeCb(remote);
      });

      await waitFor(() => {
        const objects = captured?.annotationOverlay?.objects ?? [];
        expect(objects.length).toBe(1);
        expect(objects[0].id).toBe('host-stroke');
      });
    });

    it('a viewer drops a stroke the host erased', async () => {
      let subscribeCb: ((remote: Dashboard | null) => void) | null = null;
      mockSubscribeToSharedBoard.mockImplementation(
        (_id: string, cb: (remote: Dashboard | null) => void) => {
          subscribeCb = cb;
          return () => undefined;
        }
      );
      const linked: Dashboard = {
        id: 'view-board',
        name: 'View Only Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-vo',
        linkedShareRole: 'viewer',
        linkedShareHostUid: 'host-a',
      };
      initialDashboardsSeed = [linked];
      let captured: Dashboard | undefined;
      const Probe: React.FC = () => {
        const { dashboards } = useDashboard();
        useEffect(() => {
          captured = dashboards.find((d) => d.id === 'view-board');
        }, [dashboards]);
        return <div />;
      };
      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );
      await waitFor(() => expect(subscribeCb).not.toBeNull());

      const overlay = (ids: string[]) => ({
        objects: ids.map((id) => ({
          id,
          kind: 'path' as const,
          z: 1,
          points: [{ x: 5, y: 5 }],
          color: '#f00',
          width: 4,
          authorUid: 'other-user',
        })),
        updatedAt: 99,
      });
      act(() => {
        subscribeCb?.({
          ...linked,
          annotationOverlay: overlay(['host-stroke']),
          updatedBy: 'other-user',
        } as unknown as Dashboard);
      });
      await waitFor(() =>
        expect(captured?.annotationOverlay?.objects).toHaveLength(1)
      );
      act(() => {
        subscribeCb?.({
          ...linked,
          annotationOverlay: overlay([]),
          updatedBy: 'other-user',
        } as unknown as Dashboard);
      });
      await waitFor(() =>
        expect(captured?.annotationOverlay?.objects ?? []).toHaveLength(0)
      );
    });

    it.each(['viewer', 'collaborator'] as const)(
      "a %s receives the host's Connections from the share",
      async (role) => {
        let subscribeCb: ((remote: Dashboard | null) => void) | null = null;
        mockSubscribeToSharedBoard.mockImplementation(
          (_id: string, cb: (remote: Dashboard | null) => void) => {
            subscribeCb = cb;
            return () => undefined;
          }
        );

        const linked: Dashboard = {
          id: 'guest-board',
          name: 'Guest Board',
          background: 'bg-slate-800',
          widgets: [],
          createdAt: 1,
          linkedShareId: 'share-conn',
          linkedShareRole: role,
          linkedShareHostUid: 'host-a',
        };
        initialDashboardsSeed = [linked];

        let captured: Dashboard | undefined;
        const Probe: React.FC = () => {
          const { dashboards } = useDashboard();
          useEffect(() => {
            captured = dashboards.find((d) => d.id === 'guest-board');
          }, [dashboards]);
          return <div />;
        };

        render(
          <DashboardProvider>
            <Probe />
          </DashboardProvider>
        );
        await waitFor(() => expect(subscribeCb).not.toBeNull());

        const remote = {
          ...linked,
          connections: [
            { id: 'f1', kind: 'follow', leaderId: 'a', followerId: 'b' },
          ],
          updatedBy: 'other-user',
        } as unknown as Dashboard;
        act(() => {
          if (subscribeCb) subscribeCb(remote);
        });

        await waitFor(() =>
          expect(captured?.connections?.map((c) => c.id)).toEqual(['f1'])
        );
      }
    );

    it('REGRESSION: two co-annotating teachers keep both sets of strokes', async () => {
      let subscribeCb: ((remote: Dashboard | null) => void) | null = null;
      mockSubscribeToSharedBoard.mockImplementation(
        (_id: string, cb: (remote: Dashboard | null) => void) => {
          subscribeCb = cb;
          return () => undefined;
        }
      );

      const stroke = (id: string, authorUid: string) => ({
        id,
        kind: 'path' as const,
        z: 1,
        points: [{ x: 1, y: 1 }],
        color: '#000',
        width: 2,
        authorUid,
      });

      const linked: Dashboard = {
        id: 'co-board',
        name: 'Co-annotated Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-co',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-a',
        annotationOverlay: { objects: [], updatedAt: 1 },
      };
      initialDashboardsSeed = [linked];

      type Add = ReturnType<typeof useDashboard>['addAnnotationObject'];
      type Load = ReturnType<typeof useDashboard>['loadDashboard'];
      let add: Add | null = null;
      let load: Load | null = null;
      let captured: Dashboard | undefined;

      const Probe: React.FC = () => {
        const { addAnnotationObject, loadDashboard, dashboards } =
          useDashboard();
        useEffect(() => {
          add = addAnnotationObject;
          load = loadDashboard;
          captured = dashboards.find((d) => d.id === 'co-board');
        }, [addAnnotationObject, loadDashboard, dashboards]);
        return <div />;
      };

      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );

      await waitFor(() => {
        expect(add).not.toBeNull();
        expect(subscribeCb).not.toBeNull();
      });

      act(() => {
        if (load) load('co-board');
      });
      act(() => {
        if (add) add(stroke('mine', 'test-user'));
      });
      await waitFor(() => {
        const ids = (captured?.annotationOverlay?.objects ?? []).map(
          (o) => o.id
        );
        expect(ids).toContain('mine');
      });

      act(() => {
        if (subscribeCb)
          subscribeCb({
            ...linked,
            annotationOverlay: {
              objects: [stroke('theirs', 'other-user')],
              updatedAt: 99,
            },
            updatedBy: 'other-user',
          } as unknown as Dashboard);
      });

      await waitFor(() => {
        const ids = (captured?.annotationOverlay?.objects ?? [])
          .map((o) => o.id)
          .sort();
        expect(ids).toEqual(['mine', 'theirs']);
      });
    });

    it('keeps local ink the share refused when a remote snapshot arrives', async () => {
      mockMirrorSharedBoard.mockRejectedValueOnce(
        Object.assign(new Error('denied'), { code: 'permission-denied' })
      );
      let subscribeCb: ((remote: Dashboard | null) => void) | null = null;
      mockSubscribeToSharedBoard.mockImplementation(
        (_id: string, cb: (remote: Dashboard | null) => void) => {
          subscribeCb = cb;
          return () => undefined;
        }
      );

      const stroke = (id: string, authorUid: string) => ({
        id,
        kind: 'path' as const,
        z: 1,
        points: [{ x: 1, y: 1 }],
        color: '#000',
        width: 2,
        authorUid,
      });

      const linked: Dashboard = {
        id: 'co-board',
        name: 'Co-annotated Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-co',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-a',
        annotationOverlay: { objects: [], updatedAt: 1 },
      };
      initialDashboardsSeed = [linked];

      type Add = ReturnType<typeof useDashboard>['addAnnotationObject'];
      type Load = ReturnType<typeof useDashboard>['loadDashboard'];
      let add: Add | null = null;
      let load: Load | null = null;
      let captured: Dashboard | undefined;

      const Probe: React.FC = () => {
        const { addAnnotationObject, loadDashboard, dashboards } =
          useDashboard();
        useEffect(() => {
          add = addAnnotationObject;
          load = loadDashboard;
          captured = dashboards.find((d) => d.id === 'co-board');
        }, [addAnnotationObject, loadDashboard, dashboards]);
        return <div />;
      };

      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );

      await waitFor(() => {
        expect(add).not.toBeNull();
        expect(subscribeCb).not.toBeNull();
      });

      act(() => {
        if (load) load('co-board');
      });
      act(() => {
        if (add) add(stroke('mine', 'test-user'));
      });
      await waitFor(() => {
        const ids = (captured?.annotationOverlay?.objects ?? []).map(
          (o) => o.id
        );
        expect(ids).toContain('mine');
      });

      await waitFor(() => expect(mockMirrorSharedBoard).toHaveBeenCalled(), {
        timeout: 2000,
      });
      await act(async () => {
        await Promise.resolve();
      });
      act(() => {
        if (subscribeCb)
          subscribeCb({
            ...linked,
            annotationOverlay: {
              objects: [stroke('theirs', 'other-user')],
              updatedAt: 99,
            },
            updatedBy: 'other-user',
          } as unknown as Dashboard);
      });

      await waitFor(() => {
        const ids = (captured?.annotationOverlay?.objects ?? [])
          .map((o) => o.id)
          .sort();
        expect(ids).toEqual(['mine', 'theirs']);
      });
    });

    it('keeps local ink when a snapshot lands before the share refuses the write', async () => {
      let rejectMirror: (e: unknown) => void = () => undefined;
      mockMirrorSharedBoard.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectMirror = reject;
          })
      );
      let subscribeCb: ((remote: Dashboard | null) => void) | null = null;
      mockSubscribeToSharedBoard.mockImplementation(
        (_id: string, cb: (remote: Dashboard | null) => void) => {
          subscribeCb = cb;
          return () => undefined;
        }
      );

      const stroke = (id: string, authorUid: string) => ({
        id,
        kind: 'path' as const,
        z: 1,
        points: [{ x: 1, y: 1 }],
        color: '#000',
        width: 2,
        authorUid,
      });

      const linked: Dashboard = {
        id: 'co-board',
        name: 'Co-annotated Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-co',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-a',
        annotationOverlay: { objects: [], updatedAt: 1 },
      };
      initialDashboardsSeed = [linked];

      type Add = ReturnType<typeof useDashboard>['addAnnotationObject'];
      type Load = ReturnType<typeof useDashboard>['loadDashboard'];
      let add: Add | null = null;
      let load: Load | null = null;
      let captured: Dashboard | undefined;

      const Probe: React.FC = () => {
        const { addAnnotationObject, loadDashboard, dashboards } =
          useDashboard();
        useEffect(() => {
          add = addAnnotationObject;
          load = loadDashboard;
          captured = dashboards.find((d) => d.id === 'co-board');
        }, [addAnnotationObject, loadDashboard, dashboards]);
        return <div />;
      };

      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );

      await waitFor(() => {
        expect(add).not.toBeNull();
        expect(subscribeCb).not.toBeNull();
      });

      act(() => {
        if (load) load('co-board');
      });
      act(() => {
        if (add) add(stroke('mine', 'test-user'));
      });
      await waitFor(() => {
        const ids = (captured?.annotationOverlay?.objects ?? []).map(
          (o) => o.id
        );
        expect(ids).toContain('mine');
      });

      await waitFor(() => expect(mockMirrorSharedBoard).toHaveBeenCalled(), {
        timeout: 2000,
      });
      act(() => {
        if (subscribeCb)
          subscribeCb({
            ...linked,
            annotationOverlay: {
              objects: [stroke('theirs', 'other-user')],
              updatedAt: 99,
            },
            updatedBy: 'other-user',
          } as unknown as Dashboard);
      });

      await waitFor(() => {
        const ids = (captured?.annotationOverlay?.objects ?? [])
          .map((o) => o.id)
          .sort();
        expect(ids).toEqual(['mine', 'theirs']);
      });

      await act(async () => {
        rejectMirror(
          Object.assign(new Error('denied'), { code: 'permission-denied' })
        );
        await Promise.resolve();
      });
      expect(
        (captured?.annotationOverlay?.objects ?? []).map((o) => o.id).sort()
      ).toEqual(['mine', 'theirs']);
    });

    describe('offline fallback write echoed before the server answers', () => {
      type Emit = (
        remote: Dashboard | null,
        meta?: { pending: boolean }
      ) => void;
      const stroke = (id: string, authorUid: string) => ({
        id,
        kind: 'path' as const,
        z: 1,
        points: [{ x: 1, y: 1 }],
        color: '#000',
        width: 2,
        authorUid,
      });
      const linked: Dashboard = {
        id: 'co-board',
        name: 'Co-annotated Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-co',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-a',
        annotationOverlay: { objects: [], updatedAt: 1 },
      };
      const inkOf = (objects: ReturnType<typeof stroke>[], by: string) =>
        ({
          ...linked,
          annotationOverlay: { objects, updatedAt: 99 },
          updatedBy: by,
        }) as unknown as Dashboard;

      const setup = async () => {
        let emit: Emit | null = null;
        mockSubscribeToSharedBoard.mockImplementation(
          (_id: string, cb: Emit) => {
            emit = cb;
            return () => undefined;
          }
        );
        let settle: (d: Dashboard) => void = () => undefined;
        let refuse: (e: unknown) => void = () => undefined;
        mockMirrorSharedBoard.mockImplementationOnce(
          () =>
            new Promise<Dashboard>((resolve, reject) => {
              settle = resolve;
              refuse = reject;
            })
        );
        initialDashboardsSeed = [linked];
        type Ctx = ReturnType<typeof useDashboard>;
        let ctx: Ctx | null = null;
        const Probe: React.FC = () => {
          const value = useDashboard();
          useEffect(() => {
            ctx = value;
          });
          return <div />;
        };
        render(
          <DashboardProvider>
            <Probe />
          </DashboardProvider>
        );
        await waitFor(() => {
          expect(ctx).not.toBeNull();
          expect(emit).not.toBeNull();
        });
        const ids = () =>
          (
            ctx?.dashboards.find((d) => d.id === 'co-board')?.annotationOverlay
              ?.objects ?? []
          )
            .map((o) => o.id)
            .sort();
        act(() => {
          ctx?.loadDashboard('co-board');
        });
        act(() => {
          emit?.(inkOf([], 'other-user'), { pending: false });
        });
        act(() => {
          ctx?.addAnnotationObject(stroke('mine', 'test-user'));
        });
        await waitFor(() => expect(ids()).toEqual(['mine']));
        await waitFor(() => expect(mockMirrorSharedBoard).toHaveBeenCalled(), {
          timeout: 2000,
        });
        act(() => {
          emit?.(inkOf([stroke('mine', 'test-user')], 'test-user'), {
            pending: true,
          });
        });
        return {
          ids,
          emit: (remote: Dashboard, pending = false) =>
            act(() => {
              emit?.(remote, { pending });
            }),
          settle: (d: Dashboard) => settle(d),
          refuse: (e: unknown) => refuse(e),
        };
      };

      it('keeps local ink when the share then refuses the write', async () => {
        const s = await setup();
        await act(async () => {
          s.refuse(
            Object.assign(new Error('denied'), { code: 'permission-denied' })
          );
          await Promise.resolve();
        });
        s.emit(inkOf([], 'other-user'));
        await new Promise((r) => setTimeout(r, 50));
        expect(s.ids()).toEqual(['mine']);
      });

      it('baselines the accepted write once and does not resend it', async () => {
        const s = await setup();
        await act(async () => {
          s.settle(mockMirrorSharedBoard.mock.calls[0][1] as Dashboard);
          await Promise.resolve();
        });
        await new Promise((r) => setTimeout(r, 800));
        expect(mockMirrorSharedBoard).toHaveBeenCalledTimes(1);
        s.emit(inkOf([], 'other-user'));
        await waitFor(() => expect(s.ids()).toEqual([]));
      });
    });

    it('drops ink a peer erased after a refused write', async () => {
      let subscribeCb: ((remote: Dashboard | null) => void) | null = null;
      mockSubscribeToSharedBoard.mockImplementation(
        (_id: string, cb: (remote: Dashboard | null) => void) => {
          subscribeCb = cb;
          return () => undefined;
        }
      );

      const stroke = (id: string, authorUid: string) => ({
        id,
        kind: 'path' as const,
        z: 1,
        points: [{ x: 1, y: 1 }],
        color: '#000',
        width: 2,
        authorUid,
      });

      const linked: Dashboard = {
        id: 'co-board',
        name: 'Co-annotated Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-co',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-a',
        annotationOverlay: { objects: [], updatedAt: 1 },
      };
      initialDashboardsSeed = [linked];

      type Add = ReturnType<typeof useDashboard>['addAnnotationObject'];
      type Load = ReturnType<typeof useDashboard>['loadDashboard'];
      let add: Add | null = null;
      let load: Load | null = null;
      let captured: Dashboard | undefined;

      const Probe: React.FC = () => {
        const { addAnnotationObject, loadDashboard, dashboards } =
          useDashboard();
        useEffect(() => {
          add = addAnnotationObject;
          load = loadDashboard;
          captured = dashboards.find((d) => d.id === 'co-board');
        }, [addAnnotationObject, loadDashboard, dashboards]);
        return <div />;
      };

      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );

      await waitFor(() => {
        expect(add).not.toBeNull();
        expect(subscribeCb).not.toBeNull();
      });

      act(() => {
        if (load) load('co-board');
      });
      act(() => {
        if (subscribeCb)
          subscribeCb({
            ...linked,
            annotationOverlay: {
              objects: [stroke('erased', 'other-user')],
              updatedAt: 50,
            },
            updatedBy: 'other-user',
          } as unknown as Dashboard);
      });
      await waitFor(() => {
        const ids = (captured?.annotationOverlay?.objects ?? []).map(
          (o) => o.id
        );
        expect(ids).toContain('erased');
      });
      mockMirrorSharedBoard.mockClear();
      mockMirrorSharedBoard.mockRejectedValueOnce(
        Object.assign(new Error('denied'), { code: 'permission-denied' })
      );
      act(() => {
        if (add) add(stroke('mine', 'test-user'));
      });
      await waitFor(() => {
        const ids = (captured?.annotationOverlay?.objects ?? []).map(
          (o) => o.id
        );
        expect(ids).toContain('mine');
      });

      await waitFor(() => expect(mockMirrorSharedBoard).toHaveBeenCalled(), {
        timeout: 2000,
      });
      await act(async () => {
        await Promise.resolve();
      });
      act(() => {
        if (subscribeCb)
          subscribeCb({
            ...linked,
            annotationOverlay: {
              objects: [stroke('theirs', 'other-user')],
              updatedAt: 99,
            },
            updatedBy: 'other-user',
          } as unknown as Dashboard);
      });

      await waitFor(() => {
        const ids = (captured?.annotationOverlay?.objects ?? [])
          .map((o) => o.id)
          .sort();
        expect(ids).toEqual(['mine', 'theirs']);
      });
    });

    it('REGRESSION: fresh mount adopts a remote clear of persisted ink', async () => {
      let subscribeCb: ((remote: Dashboard | null) => void) | null = null;
      mockSubscribeToSharedBoard.mockImplementation(
        (_id: string, cb: (remote: Dashboard | null) => void) => {
          subscribeCb = cb;
          return () => undefined;
        }
      );

      const linked: Dashboard = {
        id: 'reload-board',
        name: 'Reloaded Board',
        background: 'bg-slate-800',
        widgets: [],
        createdAt: 1,
        linkedShareId: 'share-reload',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-a',
        annotationOverlay: {
          objects: [
            {
              id: 'persisted',
              kind: 'path' as const,
              z: 1,
              points: [{ x: 1, y: 1 }],
              color: '#000',
              width: 2,
              authorUid: 'test-user',
            },
          ],
          updatedAt: 1,
        },
      };
      initialDashboardsSeed = [linked];

      let captured: Dashboard | undefined;
      const Probe: React.FC = () => {
        const { dashboards } = useDashboard();
        useEffect(() => {
          captured = dashboards.find((d) => d.id === 'reload-board');
        }, [dashboards]);
        return <div />;
      };

      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );

      await waitFor(() => expect(subscribeCb).not.toBeNull());

      act(() => {
        if (subscribeCb)
          subscribeCb({
            ...linked,
            annotationOverlay: { objects: [], updatedAt: 99 },
            updatedBy: 'other-user',
          } as unknown as Dashboard);
      });

      await waitFor(() => {
        expect(captured?.annotationOverlay?.objects ?? []).toEqual([]);
      });

      await act(async () => {
        await new Promise((r) => setTimeout(r, 800));
      });
      const mirroredInk = mockMirrorSharedBoard.mock.calls.flatMap(
        (call) =>
          (call[1] as Dashboard | undefined)?.annotationOverlay?.objects ?? []
      );
      expect(mirroredInk.map((o) => o.id)).not.toContain('persisted');
    });

    it('REGRESSION: a remote widget change invalidates the local undo stack', async () => {
      let subscribeCb: ((remote: Dashboard | null) => void) | null = null;
      mockSubscribeToSharedBoard.mockImplementation(
        (_id: string, cb: (remote: Dashboard | null) => void) => {
          subscribeCb = cb;
          return () => undefined;
        }
      );

      const widget = {
        id: 'w1',
        type: 'text',
        x: 0,
        y: 0,
        w: 100,
        h: 100,
        z: 1,
        flipped: false,
        config: {},
      } as unknown as Dashboard['widgets'][number];

      const linked: Dashboard = {
        id: 'hist-board',
        name: 'Shared Board',
        background: 'bg-slate-800',
        widgets: [widget],
        createdAt: 1,
        linkedShareId: 'share-hist',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-a',
      };
      initialDashboardsSeed = [linked];

      type Update = ReturnType<typeof useDashboard>['updateWidget'];
      type Load = ReturnType<typeof useDashboard>['loadDashboard'];
      let update: Update | null = null;
      let load: Load | null = null;
      let canUndo = false;

      const Probe: React.FC = () => {
        const ctx = useDashboard();
        useEffect(() => {
          update = ctx.updateWidget;
          load = ctx.loadDashboard;
          canUndo = ctx.canUndo;
        });
        return <div />;
      };

      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );

      await waitFor(() => {
        expect(update).not.toBeNull();
        expect(subscribeCb).not.toBeNull();
      });

      act(() => {
        if (load) load('hist-board');
      });
      act(() => {
        if (update) update('w1', { z: 9 });
      });
      await waitFor(() => expect(canUndo).toBe(true));

      act(() => {
        if (subscribeCb)
          subscribeCb({
            ...linked,
            widgets: [],
            updatedBy: 'other-user',
          } as unknown as Dashboard);
      });

      await waitFor(() => expect(canUndo).toBe(false));
    });

    it('REGRESSION: a PII-only difference does not wipe the undo stack', async () => {
      let subscribeCb: ((remote: Dashboard | null) => void) | null = null;
      mockSubscribeToSharedBoard.mockImplementation(
        (_id: string, cb: (remote: Dashboard | null) => void) => {
          subscribeCb = cb;
          return () => undefined;
        }
      );

      const widget = {
        id: 'w1',
        type: 'random',
        x: 0,
        y: 0,
        w: 100,
        h: 100,
        z: 1,
        flipped: false,
        config: { firstNames: 'Ada\nGrace', mode: 'picker' },
      } as unknown as Dashboard['widgets'][number];

      const linked: Dashboard = {
        id: 'pii-board',
        name: 'Roster Board',
        background: 'bg-slate-800',
        widgets: [widget],
        createdAt: 1,
        linkedShareId: 'share-pii',
        linkedShareRole: 'collaborator',
        linkedShareHostUid: 'host-a',
      };
      initialDashboardsSeed = [linked];

      type Update = ReturnType<typeof useDashboard>['updateWidget'];
      type Load = ReturnType<typeof useDashboard>['loadDashboard'];
      let update: Update | null = null;
      let load: Load | null = null;
      let active: Dashboard | null = null;
      let canUndo = false;

      const Probe: React.FC = () => {
        const ctx = useDashboard();
        useEffect(() => {
          update = ctx.updateWidget;
          load = ctx.loadDashboard;
          active = ctx.activeDashboard;
          canUndo = ctx.canUndo;
        });
        return <div />;
      };

      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );

      await waitFor(() => {
        expect(update).not.toBeNull();
        expect(subscribeCb).not.toBeNull();
      });

      act(() => {
        if (load) load('pii-board');
      });
      act(() => {
        if (update) update('w1', { z: 9 });
      });
      await waitFor(() => expect(canUndo).toBe(true));

      const localWidgets = (active as Dashboard | null)?.widgets ?? [];
      expect(localWidgets).toHaveLength(1);
      const remoteWidgets = localWidgets.map((w) => {
        const config = { ...(w.config as Record<string, unknown>) };
        delete config.firstNames;
        const reordered = Object.fromEntries(Object.entries(w).reverse());
        return { ...reordered, config } as unknown as typeof w;
      });

      act(() => {
        if (subscribeCb)
          subscribeCb({
            ...linked,
            widgets: remoteWidgets,
            updatedBy: 'other-user',
          } as unknown as Dashboard);
      });
      await act(async () => {
        await Promise.resolve();
      });

      expect(canUndo).toBe(true);
    });
  });
  describe('sub share roster clearing', () => {
    const boardFor = (id: string): Dashboard => ({
      id,
      name: `Board ${id}`,
      background: 'bg-slate-900',
      widgets: [],
      createdAt: 1,
    });

    type Update = ReturnType<
      typeof useDashboard
    >['updateSubstituteCollectionShare'];

    const callUpdate = async (
      sharedRosters: { id: string; name: string; driveFileId: string }[]
    ) => {
      initialDashboardsSeed = [boardFor('b1')];
      let update: Update | null = null;
      const Probe: React.FC = () => {
        const { updateSubstituteCollectionShare } = useDashboard();
        useEffect(() => {
          update = updateSubstituteCollectionShare;
        }, [updateSubstituteCollectionShare]);
        return <div>Test App</div>;
      };
      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );
      await waitFor(() => expect(update).not.toBeNull());
      mockUpdateSubstituteShare.mockClear();
      await act(async () => {
        if (update)
          await update({
            shareId: 'share-1',
            collection: {
              id: 'coll-1',
              name: 'Week of Oct 6',
              parentCollectionId: null,
              order: 0,
              createdAt: 1,
            },
            boards: [boardFor('b1')],
            kind: 'collection',
            sections: [],
            boardEntries: [],
            sharedRosters,
          });
      });
      return mockUpdateSubstituteShare.mock.calls[0]?.[0] as {
        sharedRosters?: unknown;
      };
    };

    it('an empty roster list reaches Firestore as a clear', async () => {
      const input = await callUpdate([]);
      expect(input.sharedRosters).toEqual([]);
    });

    it('a roster that resolved no grant still stands', async () => {
      const input = await callUpdate([
        { id: 'r1', name: 'Period 1', driveFileId: 'file-1' },
      ]);
      expect(input.sharedRosters).toEqual([
        { id: 'r1', name: 'Period 1', driveFileId: 'file-1' },
      ]);
    });
  });
});
