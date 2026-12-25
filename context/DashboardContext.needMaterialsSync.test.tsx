import React, { useEffect } from 'react';
import { render, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DashboardProvider } from './DashboardContext';
import { useDashboard } from './useDashboard';
import { Dashboard, WidgetData } from '@/types';

const authMock = {
  user: {
    uid: 'test-user',
    displayName: 'Test User',
    email: 'test@example.com',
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
  customMaterials: [],
  canAccessFeature: (id: string) =>
    id === 'need-do-put-then-redesign' && redesignOn.value,
};
const redesignOn = { value: true };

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

type Ctx = ReturnType<typeof useDashboard>;

const TestConsumer: React.FC<{ stateRef: { current: Ctx | null } }> = ({
  stateRef,
}) => {
  const ctx = useDashboard();
  useEffect(() => {
    stateRef.current = ctx;
  });
  return null;
};

function setup() {
  const stateRef: { current: Ctx | null } = { current: null };
  render(
    <DashboardProvider>
      <TestConsumer stateRef={stateRef} />
    </DashboardProvider>
  );
  return stateRef;
}

const widget = (
  id: string,
  type: WidgetData['type'],
  config: Record<string, unknown>
): WidgetData => ({
  id,
  type,
  x: 0,
  y: 0,
  w: 300,
  h: 200,
  z: 1,
  flipped: false,
  config,
});

const board = (widgets: WidgetData[]): Dashboard => ({
  id: 'dash-1',
  name: 'Test Board',
  background: 'bg-slate-900',
  widgets,
  createdAt: 1000,
  updatedAt: 1000,
});

async function load(stateRef: { current: Ctx | null }, d: Dashboard) {
  if (!capturedSnapshotCb) throw new Error('Provider not mounted');
  const cb = capturedSnapshotCb;
  await act(async () => {
    cb([d], false);
    await Promise.resolve();
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  if (!stateRef.current?.activeDashboard) throw new Error('not loaded');
}

const widgetsOf = (stateRef: { current: Ctx | null }) =>
  stateRef.current?.activeDashboard?.widgets ?? [];
const needOf = (stateRef: { current: Ctx | null }, id = 'n') =>
  (
    widgetsOf(stateRef).find((w) => w.id === id)?.config as {
      needItems?: { id: string; checked?: boolean }[];
    }
  ).needItems?.map((t) => (t.checked === false ? `-${t.id}` : t.id));

const ndpt = (needItems?: unknown[]) =>
  widget('n', 'need-do-put-then', needItems ? { needItems } : {});
const materials = (selectedItems: string[], activeItems: string[]) =>
  widget('m', 'materials', { selectedItems, activeItems });

describe('Need column matches the Materials widget', () => {
  beforeEach(() => {
    capturedSnapshotCb = null;
    redesignOn.value = true;
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('copies a Materials change into the Need column, with no connection', async () => {
    const stateRef = setup();
    await load(
      stateRef,
      board([ndpt([]), materials(['pencil', 'notebook'], ['pencil'])])
    );
    act(() => {
      stateRef.current?.updateWidget('m', {
        config: { activeItems: ['notebook', 'pencil'] },
      });
    });
    expect(needOf(stateRef)).toEqual(['notebook', 'pencil']);
  });

  it('keeps the latest list in the Need column when the Materials widget closes', async () => {
    const stateRef = setup();
    await load(
      stateRef,
      board([ndpt([]), materials(['pencil', 'notebook'], ['notebook'])])
    );
    act(() => {
      stateRef.current?.removeWidget('m');
    });
    expect(widgetsOf(stateRef).map((w) => w.id)).toEqual(['n']);
    expect(needOf(stateRef)).toEqual(['notebook', '-pencil']);
  });

  it('keeps the latest list when the Materials widget closes with others', async () => {
    const stateRef = setup();
    await load(
      stateRef,
      board([ndpt([]), materials(['pencil', 'notebook'], ['notebook'])])
    );
    act(() => {
      stateRef.current?.removeWidgets(['m']);
    });
    expect(needOf(stateRef)).toEqual(['notebook', '-pencil']);
  });

  const legacyNeed = [
    { id: 'tile-1', label: 'Red folder', icon: 'Folder', color: '#ef4444' },
    { id: 'pencil', label: 'Pencil', icon: 'Pencil', color: '#facc15' },
    { id: 'paper', label: 'Paper', icon: 'FileText', color: '#334155' },
  ];
  const legacyIds = ['paper', 'pencil', 'tile-1'];

  it('keeps an older Need list when its Materials widget closes', async () => {
    const stateRef = setup();
    await load(
      stateRef,
      board([ndpt(legacyNeed), materials(['calculator'], ['calculator'])])
    );
    act(() => {
      stateRef.current?.removeWidget('m');
    });
    expect(needOf(stateRef)?.sort()).toEqual(['calculator', ...legacyIds]);
    act(() => {
      stateRef.current?.undoWidgets();
    });
    expect(needOf(stateRef)).toEqual(['tile-1', 'pencil', 'paper']);
    expect(widgetsOf(stateRef).find((w) => w.id === 'm')?.config).toMatchObject(
      { activeItems: ['calculator'] }
    );
    act(() => {
      stateRef.current?.redoWidgets();
    });
    expect(needOf(stateRef)?.sort()).toEqual(['calculator', ...legacyIds]);
  });

  it('keeps an older Need list through an undone Materials change', async () => {
    const stateRef = setup();
    await load(
      stateRef,
      board([ndpt(legacyNeed), materials(['calculator'], ['calculator'])])
    );
    act(() => {
      stateRef.current?.updateWidget('m', { x: 10 });
    });
    act(() => {
      stateRef.current?.updateWidget('m', { config: { activeItems: [] } });
    });
    expect(needOf(stateRef)).toEqual(['tile-1', 'pencil', 'paper']);
    expect(widgetsOf(stateRef).find((w) => w.id === 'm')?.config).toMatchObject(
      { selectedItems: ['calculator'], activeItems: [] }
    );
    act(() => {
      stateRef.current?.undoWidgets();
    });
    expect(needOf(stateRef)).toEqual(['tile-1', 'pencil', 'paper']);
    act(() => {
      stateRef.current?.removeWidgets(['m']);
    });
    expect(needOf(stateRef)?.sort()).toEqual(['calculator', ...legacyIds]);
  });

  it('keeps an older Need list when Materials closes after a change', async () => {
    const stateRef = setup();
    await load(
      stateRef,
      board([
        ndpt(legacyNeed),
        materials(['calculator', 'pencil'], ['calculator', 'pencil']),
      ])
    );
    act(() => {
      stateRef.current?.updateWidget('m', {
        config: { activeItems: ['calculator'] },
      });
    });
    act(() => {
      stateRef.current?.removeWidget('m');
    });
    expect(needOf(stateRef)?.sort()).toEqual([
      '-pencil',
      'calculator',
      'paper',
      'tile-1',
    ]);
  });

  it('changes no Need tile when the Materials widget is minimized', async () => {
    const stateRef = setup();
    await load(
      stateRef,
      board([ndpt(legacyNeed), materials(['calculator'], ['calculator'])])
    );
    act(() => {
      stateRef.current?.updateWidget('m', { minimized: true });
    });
    expect(needOf(stateRef)).toEqual(['tile-1', 'pencil', 'paper']);
  });

  it('keeps the closed list when a filled Materials widget is added', async () => {
    const stateRef = setup();
    await load(stateRef, board([ndpt([]), materials(['pencil'], ['pencil'])]));
    act(() => {
      stateRef.current?.removeWidget('m');
    });
    act(() => {
      stateRef.current?.addWidget('materials', {
        config: { selectedItems: ['calculator'], activeItems: ['calculator'] },
      });
    });
    const added = widgetsOf(stateRef).find((w) => w.type === 'materials');
    act(() => {
      stateRef.current?.updateWidget(added?.id ?? '', {
        config: { title: 'Bring' },
      });
    });
    act(() => {
      stateRef.current?.removeWidget(added?.id ?? '');
    });
    expect(needOf(stateRef)?.sort()).toEqual(['calculator', 'pencil']);
  });

  it('starts a new Materials widget with the Need list', async () => {
    const stateRef = setup();
    await load(
      stateRef,
      board([
        ndpt([
          { id: 'pencil', label: 'Pencil', icon: 'Pencil', color: '#000' },
          {
            id: 'paper',
            label: 'Paper',
            icon: 'FileText',
            color: '#000',
            checked: false,
          },
        ]),
      ])
    );
    act(() => {
      stateRef.current?.addWidget('materials');
    });
    const added = widgetsOf(stateRef).find((w) => w.type === 'materials');
    expect(added?.config).toMatchObject({
      selectedItems: ['pencil', 'paper'],
      activeItems: ['pencil'],
    });
  });

  it('starts a new Need column with the Materials list', async () => {
    const stateRef = setup();
    await load(
      stateRef,
      board([materials(['pencil', 'notebook'], ['pencil'])])
    );
    act(() => {
      stateRef.current?.addWidget('need-do-put-then');
    });
    const added = widgetsOf(stateRef).find(
      (w) => w.type === 'need-do-put-then'
    );
    expect(needOf(stateRef, added?.id)).toEqual(['pencil', '-notebook']);
  });

  it('changes nothing without the redesign', async () => {
    redesignOn.value = false;
    const stateRef = setup();
    await load(
      stateRef,
      board([ndpt([]), materials(['pencil', 'notebook'], ['pencil'])])
    );
    act(() => {
      stateRef.current?.updateWidget('m', {
        config: { activeItems: ['notebook'] },
      });
    });
    expect(needOf(stateRef)).toEqual([]);
  });
});
