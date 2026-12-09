import React, { useEffect } from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DashboardProvider } from '@/context/DashboardContext';
import { useDashboard } from '@/context/useDashboard';
import { getDoc, updateDoc } from 'firebase/firestore';
import { Dashboard } from '@/types';

// Mock dependencies
const mockUser = {
  uid: 'test-user',
  displayName: 'Test User',
  email: 'test@example.com',
};

const { mockCanAccessFeature, mockCloseWallsToBoard } = vi.hoisted(() => ({
  mockCanAccessFeature: vi.fn(() => true),
  mockCloseWallsToBoard: vi.fn().mockResolvedValue(undefined),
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

// Mutable seed for the initial dashboards-list snapshot. Tests that need
// the provider to start with a pre-existing linked board override this in
// their setup before render. Default = empty list so legacy tests are
// unaffected.
let initialDashboardsSeed: Dashboard[] = [];

const mockSubscribeToDashboards = vi.fn((cb: SubscribeCallback) => {
  // Immediate callback with the seeded list to simulate loaded state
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
  // Real module reference so any unmocked Firestore function (e.g. helpers
  // imported transitively by deeper modules) still resolves to its real
  // implementation. We override only the functions DashboardContext calls
  // directly outside the useFirestore abstraction — primarily the
  // dock-hydration path that reads userProfile via doc()/getDoc() and
  // persists via setDoc().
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

    // Simulate visiting the share URL by updating the history state
    window.history.pushState({}, '', '/share/test-share-id');

    // Mock history.replaceState
    replaceStateMock = vi.fn();
    window.history.replaceState =
      replaceStateMock as typeof window.history.replaceState;
  });

  afterEach(() => {
    // Restore original pathname after each test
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

    // Verify loadSharedDashboard is called
    await waitFor(
      () => {
        expect(mockLoadSharedDashboard).toHaveBeenCalledWith('test-share-id');
      },
      { timeout: 2000 }
    );

    // The picker should be open (pendingShareImport set with the snapshot).
    await waitFor(() => {
      expect(capturedPendingImport).not.toBeNull();
      expect(capturedPendingImport?.shareId).toBe('test-share-id');
      expect(capturedPendingImport?.preview?.name).toBe('Shared Board');
      // Firestore-style id (no `drive-` prefix) → all 3 modes available.
      expect(capturedPendingImport?.driveBacked).toBe(false);
    });

    // No auto-import: saveDashboard is NOT called for a shared board copy.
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
    // Copy mode does NOT establish a live link.
    expect(copySave?.[0].linkedShareId).toBeUndefined();
    expect(copySave?.[0].linkedShareRole).toBeUndefined();
    // Copy mode never joins participants.
    expect(mockJoinSharedBoard).not.toHaveBeenCalled();
    // URL cleanup runs.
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
    // The name comes from the host's account, never the share doc.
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

  // ───────────────────────────────────────────────────────────────────────
  // Live-share lifecycle: detach during debounce + host-side stopSharing.
  //
  // Both paths share a failure mode: the 500ms mirror debounce can fire
  // AFTER the user already detached, which would write a stale snapshot
  // into /shared_boards/{shareId} (or worse, a snapshot for a doc that no
  // longer exists / a participant that no longer has write access). The
  // mirror effect is supposed to cancel those pending timers when a
  // shareId leaves the live linked-set; these tests pin that behavior.
  // ───────────────────────────────────────────────────────────────────────
  describe('mirror cancellation on detach', () => {
    beforeEach(() => {
      // No share URL for these tests — they exercise the linked-board
      // lifecycle, not the import flow.
      window.history.pushState({}, '', '/');
    });

    it('host stopSharingDashboard cancels a pending mirror write within the 500ms debounce window', async () => {
      // Seed a Synced board this user owns. The mirror effect is meant
      // to push edits to /shared_boards/{shareId} on a 500ms debounce.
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

        // Wait for the provider to settle and capture handles.
        await vi.waitFor(() => {
          expect(stop).not.toBeNull();
          expect(update).not.toBeNull();
          expect(load).not.toBeNull();
        });

        // The seeded board has an initial mirror write queued by the
        // first effect pass (because lastMirroredRef has no entry yet).
        // Activate it so updateWidget targets it, then trigger an edit
        // to refresh the debounce window.
        act(() => {
          if (load) load('local-dash-1');
        });
        act(() => {
          if (update) update('w1', { x: 50 });
        });

        // BEFORE 500ms elapses, the host stops sharing.
        await act(async () => {
          if (stop) await stop('local-dash-1');
        });

        // Now advance past the debounce window. The cancellation logic
        // should have cleared the pending timer, so no mirror write
        // fires for the detached share.
        mockMirrorSharedBoard.mockClear();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1000);
        });

        expect(mockMirrorSharedBoard).not.toHaveBeenCalled();
        // Host detach also tears down the shared doc.
        expect(mockStopSharingBoard).toHaveBeenCalledWith('test-share-id');
      } finally {
        vi.useRealTimers();
      }
    });

    it('host stopSharingDashboard clears linkedShareId on the local board', async () => {
      // After stop-sharing, the local copy keeps its content but loses
      // the live-share link metadata so banner / mirror effects detach.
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
      // The shared doc was deleted on the firestore side.
      expect(mockStopSharingBoard).toHaveBeenCalledWith('test-share-id');
      // Only the link bookkeeping is written back. A whole-document save would
      // blind-overwrite a board this device may not have the latest copy of.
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
        'linkedShareHostName',
        'linkedShareHostUid',
        'linkedShareId',
        'linkedShareRole',
        'updatedAt',
      ]);
    });

    it('shareDashboard writes only the link fields, not the whole board', async () => {
      // BoardsModal shares any row, so the target need not be the active
      // board — and a non-active board has no save baseline, so a whole
      // document write would blind-overwrite its widgets. Seed a second,
      // active board so `otherBoard` is genuinely non-active here.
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

      // No whole-document save was triggered for the non-active board.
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
      // Guests can leave but cannot tear down the host's shared doc.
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
      expect(mockStopSharingBoard).not.toHaveBeenCalled();
      // The board's members stop reading the leaving teacher's walls.
      expect(mockCloseWallsToBoard).toHaveBeenCalledWith(
        'test-user',
        'test-share-id',
        new Set()
      );
    });
  });

  // ───────────────────────────────────────────────────────────────────────
  // Host-picks-mode flow: the share doc carries `intendedMode`; the
  // recipient uses it to skip the 3-option picker and to drive the import.
  // ───────────────────────────────────────────────────────────────────────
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

  // ───────────────────────────────────────────────────────────────────────
  // View-Only is ephemeral: when the host stops sharing OR the viewer
  // chooses to leave, the local copy is removed (not just marked ended).
  // ───────────────────────────────────────────────────────────────────────
  describe('view-only deletion lifecycle', () => {
    beforeEach(() => {
      window.history.pushState({}, '', '/');
    });

    it('viewer is detached from the dashboards list when host stops sharing', async () => {
      // Capture the subscribe callback so we can simulate `remote === null`
      // (host deletion).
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
      // Simulate the host deleting their share doc — subscribe fires null.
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
      // The ended share stops listing the collaborator's walls, once the server confirms it is gone.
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

    const renderSubscribedBoard = async (board: Dashboard) => {
      let subscribeCb: ((remote: Dashboard | null) => void) | null = null;
      mockSubscribeToSharedBoard.mockImplementation(
        (_id: string, cb: (remote: Dashboard | null) => void) => {
          subscribeCb = cb;
          return () => undefined;
        }
      );
      initialDashboardsSeed = [board];
      const captured: { current: Dashboard[] } = { current: [] };
      const Probe: React.FC = () => {
        const { dashboards } = useDashboard();
        useEffect(() => {
          captured.current = dashboards;
        }, [dashboards]);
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

    it('backs off and stops asking when the host check keeps failing', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        mockFetchShareHost.mockReset();
        mockFetchShareHost.mockRejectedValue(new Error('not deployed'));
        const { captured, emit } = await renderSubscribedBoard({
          id: 'collab-board',
          name: 'Synced Board',
          background: 'bg-slate-800',
          widgets: [],
          createdAt: 1,
          linkedShareId: 'share-sync',
          linkedShareRole: 'collaborator',
        });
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
        // Snapshots during the wait don't ask again, and never reset the count.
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
        const board = captured.current.find((d) => d.id === 'collab-board');
        expect(board?.linkedShareHostUid).toBeUndefined();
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

      // Viewer leave should call leaveSharedBoard AND deleteDashboard.
      expect(mockLeaveSharedBoard).toHaveBeenCalledWith('share-vo');
      expect(mockDeleteDashboard).toHaveBeenCalledWith('view-board');
    });
  });

  // ───────────────────────────────────────────────────────────────────────
  // Annotation overlay sync — bidirectional. Per-author Undo: a user's
  // Undo only removes their own most recent stroke, not the other side's.
  // ───────────────────────────────────────────────────────────────────────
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

      // Activate the linked board so undo targets it.
      act(() => {
        if (load) load('sync-board');
      });
      act(() => {
        if (undo) undo();
      });

      await waitFor(() => {
        const objects = captured?.annotationOverlay?.objects ?? [];
        // Only the local user's stroke ('a2') should be removed; both
        // 'other-user' strokes remain.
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

      // Host pushes a stroke; viewer should receive it via the subscribe
      // path. updatedBy is set to a different uid so the echo filter
      // doesn't suppress it.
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

    // Regression: the subscribe path took `remote.annotationOverlay` whole,
    // replacing the local objects array. Two teachers annotating the same
    // Synced board therefore destroyed each other's strokes on every mirror
    // round-trip: whoever wrote last won the entire layer.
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
      // Teacher A (this client) draws.
      act(() => {
        if (add) add(stroke('mine', 'test-user'));
      });
      await waitFor(() => {
        const ids = (captured?.annotationOverlay?.objects ?? []).map(
          (o) => o.id
        );
        expect(ids).toContain('mine');
      });

      // Teacher B's mirror lands. Their doc never saw 'mine', so a wholesale
      // replace would erase it.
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
      // Teacher A (this client) draws.
      act(() => {
        if (add) add(stroke('mine', 'test-user'));
      });
      await waitFor(() => {
        const ids = (captured?.annotationOverlay?.objects ?? []).map(
          (o) => o.id
        );
        expect(ids).toContain('mine');
      });

      // The share refuses our write; that refused payload must not become the merge baseline.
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
      // Teacher A (this client) draws.
      act(() => {
        if (add) add(stroke('mine', 'test-user'));
      });
      await waitFor(() => {
        const ids = (captured?.annotationOverlay?.objects ?? []).map(
          (o) => o.id
        );
        expect(ids).toContain('mine');
      });

      // The write is still in flight when the peer's snapshot lands.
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
        // The queued write shows up in the local snapshot before the server answers.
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
        // Firestore rolls the local snapshot back to the server's copy.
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
        // A peer erasing the accepted stroke is a remote delete, not our add.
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
      // A peer's stroke arrives first, then this client draws.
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

      // The share refuses our write, then the peer erases their stroke.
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

    // Regression: with no mirrored payload yet (fresh mount after a reload)
    // the merge baseline was empty, so persisted local ink counted as a
    // local add and survived — a peer's clear was undone for everyone.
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

      // Peer cleared the layer.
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

      // And the stale ink is never pushed back to the share.
      await act(async () => {
        await new Promise((r) => setTimeout(r, 800));
      });
      const mirroredInk = mockMirrorSharedBoard.mock.calls.flatMap(
        (call) =>
          (call[1] as Dashboard | undefined)?.annotationOverlay?.objects ?? []
      );
      expect(mirroredInk.map((o) => o.id)).not.toContain('persisted');
    });

    // Regression: the mirror apply swapped in the remote widgets without
    // clearing the board's undo stack (unlike the Firestore snapshot path),
    // so the host's next Ctrl+Z deleted a co-teacher's widgets.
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

      // A co-teacher removes the widget; the mirror applies their widgets.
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

    // Regression: the invalidation compared the remote widgets (PII-scrubbed
    // and key-sorted by Firestore) against the local ones (PII merged back
    // in), so every snapshot of a roster-bearing board wiped the undo stack.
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

      // What Firestore would echo back: the same widgets with the roster
      // stripped and every key re-ordered.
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
  // A re-push re-derives the roster list from the boards as they stand now, so
  // an empty list means "no board needs a roster any more" and has to reach
  // Firestore as a clear, or the sub keeps a class list the teacher removed.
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

    // No grant resolved here (no named subs), so the caller's list stands
    // rather than being narrowed away — a Drive outage must not rewrite the
    // share's rosters.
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
