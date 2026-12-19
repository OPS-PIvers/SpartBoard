import React, { useEffect } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { DashboardProvider } from '@/context/DashboardContext';
import { useDashboard } from '@/context/useDashboard';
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
    deleteDashboard: vi.fn().mockResolvedValue(undefined),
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

let mockCollections: unknown[] = [];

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
    onSnapshot: vi.fn(() => () => undefined),
    serverTimestamp: vi.fn(() => ({ __serverTimestamp: true })),
  };
});

const SOURCE_ID = 'source-board-id';

function makeLinkedSource(): Dashboard {
  return {
    id: SOURCE_ID,
    name: 'My Board',
    background: 'bg-slate-800',
    widgets: [],
    createdAt: 1700000000000,
    updatedAt: 1700000999999,
    isPinned: true,
    isDefault: true,
    driveFileId: 'source-drive-file-id',
    thumbnailUrl: 'https://storage.example/source-thumb.png',
    linkedShareId: 'source-share-id',
    linkedShareRole: 'owner',
    linkedShareHostName: 'Source Host',
    linkedShareEnded: false,
    sharedGroups: [{ id: 'g1', name: 'Group 1' }],
    collectionId: 'source-collection-id',
  };
}

async function renderWithCaptured(source: Dashboard): Promise<{
  duplicate: (id: string) => Promise<void>;
  duplicateFolder: (id: string) => Promise<void>;
  createFrom: (data: Dashboard, keepId?: boolean) => Promise<void>;
  getDashboards: () => Dashboard[];
}> {
  initialDashboardsSeed = [source];

  let capturedDuplicate: ((id: string) => Promise<void>) | null = null;
  let capturedDuplicateCollection: ((id: string) => Promise<void>) | null =
    null;
  let capturedCreate:
    | ((n: string, d: Dashboard, o?: { keepId?: boolean }) => Promise<unknown>)
    | null = null;
  let capturedDashboards: Dashboard[] = [];

  const Probe: React.FC = () => {
    const {
      duplicateDashboard,
      duplicateCollection,
      createNewDashboard,
      dashboards,
    } = useDashboard();
    useEffect(() => {
      capturedDuplicate = duplicateDashboard;
      capturedDuplicateCollection = duplicateCollection;
      capturedCreate = createNewDashboard;
      capturedDashboards = dashboards;
    }, [
      duplicateDashboard,
      duplicateCollection,
      createNewDashboard,
      dashboards,
    ]);
    return <div>Test App</div>;
  };
  render(
    <DashboardProvider>
      <Probe />
    </DashboardProvider>
  );

  await waitFor(() => {
    expect(capturedDuplicate).not.toBeNull();
    expect(capturedDashboards.some((d) => d.id === source.id)).toBe(true);
  });

  return {
    duplicate: (id: string) =>
      act(async () => {
        const fn = capturedDuplicate;
        if (!fn) throw new Error('duplicateDashboard not captured');
        await fn(id);
      }),
    duplicateFolder: (id: string) =>
      act(async () => {
        const fn = capturedDuplicateCollection;
        if (!fn) throw new Error('duplicateCollection not captured');
        await fn(id);
      }),
    createFrom: (data: Dashboard, keepId?: boolean) =>
      act(async () => {
        const fn = capturedCreate;
        if (!fn) throw new Error('createNewDashboard not captured');
        await fn('From template', data, { keepId });
      }),
    getDashboards: () => capturedDashboards,
  };
}

describe('DashboardContext.duplicateDashboard', () => {
  beforeEach(() => {
    mockSaveDashboard.mockReset();
    mockSaveDashboard.mockResolvedValue(undefined);
    mockSubscribeToDashboards.mockClear();
    initialDashboardsSeed = [];
    mockCollections = [];
    window.history.pushState({}, '', '/');
  });

  afterEach(() => {
    cleanup();
  });

  it('inserts the duplicate into local state and saves it (happy path)', async () => {
    const source = makeLinkedSource();
    const { duplicate, getDashboards } = await renderWithCaptured(source);

    await duplicate(SOURCE_ID);

    const copy = getDashboards().find((d) => d.id !== SOURCE_ID);
    expect(copy).toBeDefined();
    expect(copy?.name).toBe('My Board (Copy)');
    expect(mockSaveDashboard).toHaveBeenCalledTimes(1);
  });

  it('strips host-specific linkage fields when building the duplicate', async () => {
    const source = makeLinkedSource();
    const { duplicate } = await renderWithCaptured(source);
    await duplicate(SOURCE_ID);

    expect(mockSaveDashboard).toHaveBeenCalledTimes(1);
    const saved = mockSaveDashboard.mock.calls[0]?.[0] as Dashboard;

    expect(saved.id).not.toBe(SOURCE_ID);
    expect(saved.name).toBe('My Board (Copy)');
    expect(saved.createdAt).not.toBe(source.createdAt);

    expect(saved.driveFileId).toBeUndefined();
    expect(saved.linkedShareId).toBeUndefined();
    expect(saved.linkedShareRole).toBeUndefined();
    expect(saved.linkedShareHostName).toBeUndefined();
    expect(saved.linkedShareEnded).toBeUndefined();
    expect(saved.thumbnailUrl).toBeUndefined();
    expect(saved.sharedGroups).toBeUndefined();
    expect(saved.isPinned).toBeUndefined();

    expect(saved.isDefault).toBe(false);

    expect(saved.collectionId).toBe('source-collection-id');

    expect(saved.updatedAt).not.toBe(source.updatedAt);
    expect(typeof saved.updatedAt).toBe('number');
  });

  it('reverts the optimistic insert when saveDashboard rejects', async () => {
    mockSaveDashboard.mockRejectedValue(new Error('Firestore write failed'));

    const source = makeLinkedSource();
    const { duplicate, getDashboards } = await renderWithCaptured(source);
    await duplicate(SOURCE_ID);

    await waitFor(() => {
      const copy = getDashboards().find((d) => d.id !== SOURCE_ID);
      expect(copy).toBeUndefined();
    });
    expect(getDashboards()).toHaveLength(1);
    expect(getDashboards()[0]?.id).toBe(SOURCE_ID);
  });

  const nextUpBoard = (): Dashboard => ({
    ...makeLinkedSource(),
    widgets: [
      {
        id: 'nu-1',
        type: 'nextUp',
        x: 0,
        y: 0,
        w: 300,
        h: 300,
        z: 1,
        flipped: false,
        config: {
          activeDriveFileId: 'queue-file',
          sessionName: 'Help Queue',
          isActive: true,
          createdAt: 5,
          lastUpdated: 6,
          displayCount: 3,
        },
      },
    ] as unknown as Dashboard['widgets'],
    connections: [
      { id: 'f1', kind: 'follow', leaderId: 'nu-1', followerId: 'other' },
    ],
  });

  const expectOwnQueue = (copy: Dashboard) => {
    expect(copy.widgets[0].id).not.toBe('nu-1');
    expect(copy.widgets[0].config).toMatchObject({
      activeDriveFileId: null,
      sessionName: null,
      isActive: false,
      displayCount: 3,
    });
    expect(copy.connections).toMatchObject([{ leaderId: copy.widgets[0].id }]);
  };

  it('gives a duplicated board its own Next Up session and queue', async () => {
    const { duplicate } = await renderWithCaptured(nextUpBoard());
    await duplicate(SOURCE_ID);
    expectOwnQueue(mockSaveDashboard.mock.calls[0]?.[0] as Dashboard);
  });

  it('gives each board in a duplicated folder its own Next Up session and queue', async () => {
    mockCollections = [{ id: 'source-collection-id', name: 'Period 1' }];
    const { duplicateFolder } = await renderWithCaptured(nextUpBoard());
    await duplicateFolder('source-collection-id');
    expect(mockSaveDashboard).toHaveBeenCalledTimes(1);
    expectOwnQueue(mockSaveDashboard.mock.calls[0]?.[0] as Dashboard);
  });

  it('gives a board made from a template its own Next Up session', async () => {
    const { createFrom } = await renderWithCaptured(makeLinkedSource());
    await createFrom(nextUpBoard());
    expectOwnQueue(mockSaveDashboard.mock.calls[0]?.[0] as Dashboard);
  });

  it('keeps Next Up ids when the caller asks to keep the board id', async () => {
    const { createFrom } = await renderWithCaptured(makeLinkedSource());
    await createFrom(nextUpBoard(), true);
    const saved = mockSaveDashboard.mock.calls[0]?.[0] as Dashboard;
    expect(saved.widgets[0].id).toBe('nu-1');
  });
});
