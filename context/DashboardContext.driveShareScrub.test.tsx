import React, { useEffect, useLayoutEffect } from 'react';
import { render, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { DashboardProvider } from './DashboardContext';
import { useDashboard } from './useDashboard';
import type { Dashboard } from '@/types';

const authMock = {
  user: { uid: 'teacher-1', displayName: 'Teacher', email: 't@example.com' },
  isAdmin: false,
  featurePermissions: [],
  selectedBuildings: [],
  savedWidgetConfigs: {},
  saveWidgetConfig: vi.fn(),
  refreshGoogleToken: vi.fn(),
  googleAccessToken: null,
  remoteControlEnabled: true,
  profileLoaded: true,
  canAccessFeature: () => true,
};

vi.mock('./useAuth', () => ({
  useAuth: () => authMock,
}));

const uploadFileMock = vi
  .fn()
  .mockResolvedValue({ id: 'share-copy-1', name: 'Board.spart' });
const exportDashboardMock = vi.fn().mockResolvedValue('backup-file-1');
const makePublicMock = vi.fn().mockResolvedValue(undefined);
const deleteFileMock = vi.fn().mockResolvedValue(undefined);

const driveMock = {
  driveService: {
    uploadFile: uploadFileMock,
    updateFileContent: vi.fn().mockResolvedValue(undefined),
    exportDashboard: exportDashboardMock,
    makePublic: makePublicMock,
    deleteFile: deleteFileMock,
    listFiles: vi.fn().mockResolvedValue([]),
    downloadFile: vi.fn(),
  },
  userDomain: 'example.com',
  isConnected: true,
};

vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => driveMock,
}));

type SnapshotCb = (dashboards: Dashboard[], hasPendingWrites: boolean) => void;
let capturedSnapshotCb: SnapshotCb | null = null;
const saveDashboardMock = vi.fn().mockResolvedValue(Date.now());
const saveDashboardsMock = vi.fn().mockResolvedValue(undefined);

const firestoreMock = {
  saveDashboard: saveDashboardMock,
  saveDashboards: saveDashboardsMock,
  deleteDashboard: vi.fn().mockResolvedValue(undefined),
  subscribeToDashboards: vi.fn((cb: SnapshotCb) => {
    capturedSnapshotCb = cb;
    return () => {
      // cleanup
    };
  }),
  shareDashboard: vi.fn(),
  subscribeToSharedBoard: vi.fn(() => () => undefined),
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

const board: Dashboard = {
  id: 'board-1',
  name: 'Board',
  background: 'bg-slate-900',
  createdAt: 1000,
  updatedAt: 1000,
  driveFileId: 'backup-file-1',
  widgets: [
    {
      id: 'r',
      type: 'random',
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      z: 1,
      flipped: false,
      config: { mode: 'single', firstNames: 'Ada\nBo', lastResult: 'Ada' },
    },
  ],
} as unknown as Dashboard;

describe('Drive board share', () => {
  it('shares a separate copy without student names, never the board backup', async () => {
    type Share = ReturnType<typeof useDashboard>['shareDashboard'];
    let share: Share | null = null;
    const Probe: React.FC = () => {
      const { shareDashboard } = useDashboard();
      useEffect(() => {
        share = shareDashboard;
      }, [shareDashboard]);
      return null;
    };
    render(
      <DashboardProvider>
        <Probe />
      </DashboardProvider>
    );
    await act(async () => {
      capturedSnapshotCb?.([board], false);
      await Promise.resolve();
    });
    await waitFor(() => expect(share).not.toBeNull());
    exportDashboardMock.mockClear();

    let shareId = '';
    await act(async () => {
      if (share) shareId = await share(board, 'copy');
    });

    expect(shareId).toBe('drive-share-copy-1');
    expect(makePublicMock).toHaveBeenCalledWith('share-copy-1', 'example.com');
    expect(makePublicMock).not.toHaveBeenCalledWith(
      'backup-file-1',
      expect.anything()
    );
    expect(exportDashboardMock).not.toHaveBeenCalled();
    const call = uploadFileMock.mock.calls.find(
      (c) => c[2] === 'Shared Boards'
    );
    expect(call).toBeDefined();
    const text = await (call?.[0] as Blob).text();
    expect(text).not.toContain('Ada');
    expect(JSON.parse(text)).not.toHaveProperty('driveFileId');
  });

  it.each(['synced', 'view-only'] as const)(
    'keeps a %s link live instead of saving a Drive copy',
    async (mode) => {
      firestoreMock.shareDashboard.mockResolvedValue('live-1');
      uploadFileMock.mockClear();
      type Share = ReturnType<typeof useDashboard>['shareDashboard'];
      let share: Share | null = null;
      const Probe: React.FC = () => {
        const { shareDashboard } = useDashboard();
        useEffect(() => {
          share = shareDashboard;
        }, [shareDashboard]);
        return null;
      };
      render(
        <DashboardProvider>
          <Probe />
        </DashboardProvider>
      );
      await act(async () => {
        capturedSnapshotCb?.([board], false);
        await Promise.resolve();
      });
      await waitFor(() => expect(share).not.toBeNull());
      let shareId = '';
      await act(async () => {
        if (share) shareId = await share(board, mode);
      });
      expect(shareId).toBe('live-1');
      expect(
        uploadFileMock.mock.calls.some((c) => c[2] === 'Shared Boards')
      ).toBe(false);
    }
  );
});

describe('Drive board backup', () => {
  const twin: Dashboard = { ...board, id: 'board-2', createdAt: 2000 };

  const mount = async (boards: Dashboard[]) => {
    const api: { current: ReturnType<typeof useDashboard> | null } = {
      current: null,
    };
    const Probe: React.FC = () => {
      const value = useDashboard();
      useLayoutEffect(() => {
        api.current = value;
      });
      return null;
    };
    render(
      <DashboardProvider>
        <Probe />
      </DashboardProvider>
    );
    await act(async () => {
      capturedSnapshotCb?.(boards, false);
      await Promise.resolve();
    });
    await waitFor(() => expect(api.current?.dashboards).toHaveLength(2));
    return api;
  };

  it('keeps a backup file that another board still uses', async () => {
    const api = await mount([board, twin]);
    deleteFileMock.mockClear();
    await act(async () => {
      await api.current?.deleteDashboard(board.id);
    });
    expect(firestoreMock.deleteDashboard).toHaveBeenCalledWith(board.id);
    expect(deleteFileMock).not.toHaveBeenCalled();
  });

  it('deletes a shared file once both of its boards are deleted', async () => {
    const api = await mount([board, twin]);
    deleteFileMock.mockClear();
    await act(async () => {
      await Promise.all([
        api.current?.deleteDashboard(board.id),
        api.current?.deleteDashboard(twin.id),
      ]);
    });
    expect(deleteFileMock).toHaveBeenCalledWith('backup-file-1');
  });

  it.each([board.id, twin.id])(
    'keeps a shared file when deleting %s fails in a bulk delete',
    async (failing) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      firestoreMock.deleteDashboard.mockImplementation((id: string) =>
        id === failing
          ? Promise.reject(new Error('refused'))
          : Promise.resolve(undefined)
      );
      const api = await mount([board, twin]);
      deleteFileMock.mockClear();
      await act(async () => {
        await Promise.all([
          api.current?.deleteDashboard(board.id),
          api.current?.deleteDashboard(twin.id),
        ]);
      });
      expect(deleteFileMock).not.toHaveBeenCalled();
      firestoreMock.deleteDashboard.mockResolvedValue(undefined);
    }
  );

  it('deletes a backup file only this board uses', async () => {
    const api = await mount([board, { ...twin, driveFileId: 'backup-2' }]);
    deleteFileMock.mockClear();
    await act(async () => {
      await api.current?.deleteDashboard(board.id);
    });
    expect(deleteFileMock).toHaveBeenCalledWith('backup-file-1');
  });

  it('asks for a file of its own when two boards hold one backup id', async () => {
    exportDashboardMock.mockClear();
    vi.useFakeTimers();
    try {
      render(
        <DashboardProvider>
          <div />
        </DashboardProvider>
      );
      await act(async () => {
        capturedSnapshotCb?.([board, twin], false);
        await vi.advanceTimersByTimeAsync(0);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      const sent = exportDashboardMock.mock.calls.map(
        ([saved]) => saved as Dashboard
      );
      expect(sent.length).toBeGreaterThan(0);
      expect(sent.every((saved) => !saved.driveFileId)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
