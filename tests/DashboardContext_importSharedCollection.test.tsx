import React, { useEffect } from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DashboardProvider } from '@/context/DashboardContext';
import { useDashboard } from '@/context/useDashboard';
import type { Dashboard, SharedCollection } from '@/types';

const mockUser = {
  uid: 'recipient-uid',
  displayName: 'Recipient',
  email: 'recipient@example.com',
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
const mockDeleteDashboardFirestore = vi.fn().mockResolvedValue(undefined);
type SubscribeCb = (dashboards: Dashboard[], hasPendingWrites: boolean) => void;
const mockSubscribeToDashboards = vi.fn((cb: SubscribeCb) => {
  cb([], false);
  return () => undefined;
});

vi.mock('@/hooks/useFirestore', () => ({
  useFirestore: () => ({
    saveDashboard: mockSaveDashboard,
    saveDashboards: vi.fn().mockResolvedValue(undefined),
    deleteDashboard: mockDeleteDashboardFirestore,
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

const mockCreateCollection = vi.fn().mockResolvedValue('new-collection-id');
const mockDeleteCollection = vi.fn().mockResolvedValue(undefined);
const mockReorderSiblings = vi.fn().mockResolvedValue(undefined);
const { mockBatchDelete } = vi.hoisted(() => ({ mockBatchDelete: vi.fn() }));

vi.mock('@/hooks/useCollections', () => ({
  useCollections: () => ({
    collections: [],
    loading: false,
    error: null,
    createCollection: mockCreateCollection,
    renameCollection: vi.fn(),
    moveCollection: vi.fn(),
    deleteCollection: mockDeleteCollection,
    reorderSiblings: mockReorderSiblings,
    setCollectionMetadata: vi.fn(),
    setCollectionLink: vi.fn(),
    setCollectionDefaultBoard: vi.fn(),
  }),
}));

const mockLoadSharedCollection = vi.fn();
const mockLoadSharedCollectionBoards = vi.fn();

vi.mock('@/hooks/useSharedCollection', () => ({
  useSharedCollection: () => ({
    shareCollection: vi.fn().mockResolvedValue('mock-share-id'),
    shareSubstituteCollection: vi.fn().mockResolvedValue('mock-sub-share-id'),
    loadSharedCollection: mockLoadSharedCollection,
    loadSharedCollectionBoards: mockLoadSharedCollectionBoards,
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
      delete: mockBatchDelete,
      set: vi.fn(),
      commit: vi.fn().mockResolvedValue(undefined),
    })),
    onSnapshot: vi.fn(() => () => undefined),
    serverTimestamp: vi.fn(() => ({ __serverTimestamp: true })),
  };
});

const SHARE_ID = 'col-share-abc';
const HOST_NAME = 'Host Teacher';

function makeBoard(id: string, name: string): Dashboard {
  return {
    id,
    name,
    background: 'bg-slate-800',
    widgets: [],
    createdAt: 1700000000000,
  };
}

function makeCopyMeta(boardIds: string[]): SharedCollection {
  return {
    shareId: SHARE_ID,
    hostUid: 'host-uid',
    hostDisplayName: HOST_NAME,
    intendedMode: 'copy',
    collection: { name: 'Shared Folder' },
    boardIds,
    createdAt: 1700000000000,
  };
}

function renderWithCaptured(): {
  callImport: () => Promise<{
    collectionId: string;
    firstBoardId: string | null;
  } | null>;
} {
  let captured: ReturnType<
    typeof useDashboard
  >['importSharedCollection'] = () => Promise.resolve(null);
  const Probe: React.FC = () => {
    const { importSharedCollection } = useDashboard();
    useEffect(() => {
      captured = importSharedCollection;
    }, [importSharedCollection]);
    return null;
  };
  render(
    <DashboardProvider>
      <Probe />
    </DashboardProvider>
  );
  return {
    callImport: () => act(() => captured(SHARE_ID)),
  };
}

describe('DashboardContext.importSharedCollection — rollback + partial-failure', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSaveDashboard.mockResolvedValue(undefined);
    mockCreateCollection.mockResolvedValue('new-collection-id');
    mockDeleteCollection.mockResolvedValue(undefined);
    mockSubscribeToDashboards.mockImplementation((cb: SubscribeCb) => {
      cb([], false);
      return () => undefined;
    });
    window.history.pushState({}, '', '/');
  });

  it('rolls back the new Collection by id when EVERY board fails', async () => {
    const boards = [
      makeBoard('b1', 'Board One'),
      makeBoard('b2', 'Board Two'),
      makeBoard('b3', 'Board Three'),
    ];
    mockLoadSharedCollection.mockResolvedValue({
      ok: true,
      meta: makeCopyMeta(['b1', 'b2', 'b3']),
    });
    mockLoadSharedCollectionBoards.mockResolvedValue(boards);
    mockSaveDashboard.mockRejectedValue(new Error('Firestore write rejected'));

    const { callImport } = renderWithCaptured();
    let result: Awaited<ReturnType<typeof callImport>> | undefined;
    await waitFor(async () => {
      result = await callImport();
      expect(result).toBeDefined();
    });

    expect(result).toBeNull();
    expect(mockBatchDelete).toHaveBeenCalledWith({
      __path: 'users/recipient-uid/collections/new-collection-id',
    });
    expect(mockCreateCollection).toHaveBeenCalledTimes(1);
  });

  it('does NOT roll back when at least one board succeeds (partial success)', async () => {
    const boards = [
      makeBoard('b1', 'Board One'),
      makeBoard('b2', 'Board Two'),
      makeBoard('b3', 'Board Three'),
    ];
    mockLoadSharedCollection.mockResolvedValue({
      ok: true,
      meta: makeCopyMeta(['b1', 'b2', 'b3']),
    });
    mockLoadSharedCollectionBoards.mockResolvedValue(boards);

    mockSaveDashboard
      .mockResolvedValueOnce(undefined)
      .mockRejectedValue(new Error('Firestore write rejected'));

    const { callImport } = renderWithCaptured();
    let result: Awaited<ReturnType<typeof callImport>> | undefined;
    await waitFor(async () => {
      result = await callImport();
      expect(result).toBeDefined();
    });

    expect(result).not.toBeNull();
    expect(result?.collectionId).toBe('new-collection-id');
    expect(typeof result?.firstBoardId).toBe('string');
    expect(mockBatchDelete).not.toHaveBeenCalled();
    expect(mockSaveDashboard).toHaveBeenCalledTimes(3);
  });

  it('saves imported boards without the stored host linkage or Drive file', async () => {
    const poisoned = {
      ...makeBoard('b1', 'Board One'),
      driveFileId: 'victim-drive-file',
      thumbnailUrl: 'https://host.example/thumb.png',
      linkedShareId: 'host-share',
      linkedShareRole: 'owner',
      linkedShareHostUid: 'host-uid',
      linkedShareEnded: false,
    } as Dashboard;
    mockLoadSharedCollection.mockResolvedValue({
      ok: true,
      meta: makeCopyMeta(['b1']),
    });
    mockLoadSharedCollectionBoards.mockResolvedValue([poisoned]);

    const { callImport } = renderWithCaptured();
    await waitFor(async () => {
      expect(await callImport()).not.toBeNull();
    });

    const saved = mockSaveDashboard.mock.calls[0][0] as Dashboard;
    expect(saved.driveFileId).toBeUndefined();
    expect(saved.thumbnailUrl).toBeUndefined();
    expect(saved.linkedShareId).toBeUndefined();
    expect(saved.linkedShareRole).toBeUndefined();
    expect(saved.linkedShareHostUid).toBeUndefined();
    expect(saved.linkedShareEnded).toBeUndefined();
    expect(saved.name).toBe('Board One (Imported)');
  });

  it('createNewDashboard never saves a Drive file id from the data it is given', async () => {
    let create: ReturnType<typeof useDashboard>['createNewDashboard'] = () =>
      Promise.resolve(undefined);
    const Probe: React.FC = () => {
      const { createNewDashboard } = useDashboard();
      useEffect(() => {
        create = createNewDashboard;
      }, [createNewDashboard]);
      return null;
    };
    render(
      <DashboardProvider>
        <Probe />
      </DashboardProvider>
    );
    const data = {
      ...makeBoard('b1', 'Board One'),
      driveFileId: 'victim-drive-file',
    } as Dashboard;
    await act(() => create('Board One', data, { silent: true }));

    const saved = mockSaveDashboard.mock.calls[0][0] as Dashboard;
    expect(saved.driveFileId).toBeUndefined();
  });

  it('returns null without creating a Collection when share is substitute-mode', async () => {
    mockLoadSharedCollection.mockResolvedValue({
      ok: true,
      meta: {
        ...makeCopyMeta(['b1']),
        intendedMode: 'substitute' as const,
        expiresAt: Date.now() + 60_000,
        buildingId: 'OMS',
      },
    });

    const { callImport } = renderWithCaptured();
    let result: Awaited<ReturnType<typeof callImport>> | undefined;
    await waitFor(async () => {
      result = await callImport();
      expect(result).toBeDefined();
    });

    expect(result).toBeNull();
    expect(mockCreateCollection).not.toHaveBeenCalled();
    expect(mockDeleteCollection).not.toHaveBeenCalled();
    expect(mockLoadSharedCollectionBoards).not.toHaveBeenCalled();
  });

  it('rebuilds sub-collections under their parents and files each board in its own', async () => {
    const boards = [
      makeBoard('intro', 'Intro'),
      makeBoard('m1', 'Monday one'),
      makeBoard('a1', 'Morning one'),
    ];
    mockLoadSharedCollection.mockResolvedValue({
      ok: true,
      meta: {
        ...makeCopyMeta(['intro', 'm1', 'a1']),
        sections: [
          { id: 'week', name: 'Week' },
          { id: 'mon', name: 'Monday', parentId: 'week', color: '#f00' },
          { id: 'am', name: 'Morning', parentId: 'mon' },
        ],
        boards: [
          { id: 'intro', name: 'Intro', sectionId: 'week', order: 0 },
          { id: 'm1', name: 'Monday one', sectionId: 'mon', order: 1 },
          { id: 'a1', name: 'Morning one', sectionId: 'am', order: 2 },
        ],
      },
    });
    mockLoadSharedCollectionBoards.mockResolvedValue(boards);
    mockCreateCollection
      .mockResolvedValueOnce('root-id')
      .mockResolvedValueOnce('mon-id')
      .mockResolvedValueOnce('am-id');

    const { callImport } = renderWithCaptured();
    let result: Awaited<ReturnType<typeof callImport>> | undefined;
    await waitFor(async () => {
      result = await callImport();
      expect(result).toBeDefined();
    });

    expect(result?.collectionId).toBe('root-id');
    expect(mockCreateCollection.mock.calls).toEqual([
      ['Shared Folder', null],
      ['Monday', 'root-id', { color: '#f00' }],
      ['Morning', 'mon-id', undefined],
    ]);
    const savedIn = Object.fromEntries(
      mockSaveDashboard.mock.calls.map((call) => {
        const d = call[0] as Dashboard;
        return [d.name, d.collectionId];
      })
    );
    expect(savedIn).toEqual({
      'Intro (Imported)': 'root-id',
      'Monday one (Imported)': 'mon-id',
      'Morning one (Imported)': 'am-id',
    });
    expect(mockReorderSiblings).toHaveBeenCalledWith('root-id', ['mon-id']);
    expect(mockReorderSiblings).toHaveBeenCalledWith('mon-id', ['am-id']);
  });

  it('also deletes the rebuilt sub-collections when EVERY board fails', async () => {
    mockLoadSharedCollection.mockResolvedValue({
      ok: true,
      meta: {
        ...makeCopyMeta(['m1']),
        sections: [
          { id: 'week', name: 'Week' },
          { id: 'mon', name: 'Monday', parentId: 'week' },
        ],
        boards: [{ id: 'm1', name: 'M1', sectionId: 'mon', order: 0 }],
      },
    });
    mockLoadSharedCollectionBoards.mockResolvedValue([makeBoard('m1', 'M1')]);
    mockCreateCollection
      .mockResolvedValueOnce('root-id')
      .mockResolvedValueOnce('mon-id');
    mockSaveDashboard.mockRejectedValue(new Error('Firestore write rejected'));

    const { callImport } = renderWithCaptured();
    await waitFor(async () => {
      expect(await callImport()).toBeNull();
    });

    const deleted = mockBatchDelete.mock.calls.map(
      (call) => (call[0] as { __path: string }).__path
    );
    expect(deleted).toEqual(
      expect.arrayContaining([
        'users/recipient-uid/collections/mon-id',
        'users/recipient-uid/collections/root-id',
      ])
    );
  });
});
