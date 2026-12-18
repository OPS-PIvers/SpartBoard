import React, { useEffect } from 'react';
import { render, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DashboardProvider } from './DashboardContext';
import { useDashboard } from './useDashboard';
import { Dashboard, DrawableObject, WidgetData } from '@/types';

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
};

vi.mock('./useAuth', () => ({
  useAuth: () => authMock,
}));

const exportDashboardMock = vi.fn().mockResolvedValue('drive-file-1');
const driveServiceMock = {
  exportDashboard: exportDashboardMock,
  updateFileContent: vi.fn().mockResolvedValue(undefined),
  uploadFile: vi.fn().mockResolvedValue({ id: 'pii-file' }),
  listFiles: vi.fn().mockResolvedValue([]),
  downloadFile: vi.fn().mockResolvedValue(null),
  getFileContent: vi.fn().mockResolvedValue(null),
};
const driveMock = {
  driveService: driveServiceMock,
  userDomain: 'example.com',
  isConnected: true,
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

interface Snap {
  loading: boolean;
  activeDashboard: Dashboard | null;
  addAnnotationObject: (o: DrawableObject) => boolean;
  updateWidget: (id: string, updates: Partial<WidgetData>) => void;
}

const Probe: React.FC<{ stateRef: { current: Snap | null } }> = ({
  stateRef,
}) => {
  const ctx = useDashboard();
  useEffect(() => {
    stateRef.current = {
      loading: ctx.loading,
      activeDashboard: ctx.activeDashboard,
      addAnnotationObject: ctx.addAnnotationObject,
      updateWidget: ctx.updateWidget,
    };
  });
  return null;
};

const widget = (id: string): WidgetData => ({
  id,
  type: 'text',
  x: 0,
  y: 0,
  w: 100,
  h: 100,
  z: 1,
  flipped: false,
  config: { text: 'hello' },
});

const board = (): Dashboard => ({
  id: 'dash-1',
  name: 'Board',
  background: 'bg-slate-900',
  widgets: [widget('w1')],
  createdAt: 1000,
  updatedAt: 1000,
  driveFileId: 'drive-file-1',
});

const stroke = (id: string): DrawableObject => ({
  id,
  kind: 'rect',
  z: 1,
  x: 0,
  y: 0,
  w: 10,
  h: 10,
  stroke: '#000',
  strokeWidth: 2,
});

async function setup(seed: Dashboard = board()): Promise<{
  current: Snap | null;
}> {
  const stateRef: { current: Snap | null } = { current: null };
  render(
    <DashboardProvider>
      <Probe stateRef={stateRef} />
    </DashboardProvider>
  );
  const cb = capturedSnapshotCb;
  if (!cb) throw new Error('Provider not mounted');
  await act(async () => {
    cb([seed], false);
    await vi.advanceTimersByTimeAsync(0);
  });
  if (!stateRef.current?.activeDashboard)
    throw new Error('active dashboard not loaded');
  await advance(12000);
  saveDashboardMock.mockClear();
  exportDashboardMock.mockClear();
  driveServiceMock.uploadFile.mockClear();
  driveServiceMock.updateFileContent.mockClear();
  return stateRef;
}

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

describe('DashboardContext annotation save cadence', () => {
  beforeEach(() => {
    capturedSnapshotCb = null;
    saveDashboardMock.mockClear();
    saveDashboardMock.mockResolvedValue(Date.now());
    exportDashboardMock.mockClear();
    exportDashboardMock.mockResolvedValue('drive-file-1');
    driveServiceMock.uploadFile.mockClear();
    driveServiceMock.updateFileContent.mockClear();
    firestoreMock.subscribeToDashboards.mockClear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('ink-only edits wait longer than the widget debounce', async () => {
    const stateRef = await setup();

    act(() => {
      stateRef.current?.addAnnotationObject(stroke('s1'));
    });

    await advance(900);
    expect(saveDashboardMock).not.toHaveBeenCalled();

    await advance(1800);
    expect(saveDashboardMock).toHaveBeenCalledTimes(1);
    const saved = saveDashboardMock.mock.calls[0][0] as Dashboard;
    expect(saved.annotationOverlay?.objects.map((o) => o.id)).toEqual(['s1']);
  });

  it('a widget edit still uses the normal 800ms debounce', async () => {
    const stateRef = await setup();

    act(() => {
      stateRef.current?.updateWidget('w1', { z: 5 });
    });

    await advance(900);
    expect(saveDashboardMock).toHaveBeenCalledTimes(1);
  });

  it('REGRESSION: an ink-only edit does not re-export the board to Drive', async () => {
    const stateRef = await setup();

    act(() => {
      stateRef.current?.addAnnotationObject(stroke('s1'));
    });
    await advance(6000);
    expect(exportDashboardMock).not.toHaveBeenCalled();

    act(() => {
      stateRef.current?.updateWidget('w1', { z: 5 });
    });
    await advance(6000);
    expect(exportDashboardMock).toHaveBeenCalledTimes(1);
  });

  it('REGRESSION: sustained inking does not force a full write every 3 seconds', async () => {
    const stateRef = await setup();

    for (let i = 0; i < 7; i++) {
      act(() => {
        stateRef.current?.addAnnotationObject(stroke(`s${i}`));
      });
      await advance(1000);
    }
    expect(saveDashboardMock).not.toHaveBeenCalled();

    for (let i = 7; i < 10; i++) {
      act(() => {
        stateRef.current?.addAnnotationObject(stroke(`s${i}`));
      });
      await advance(1000);
    }
    expect(saveDashboardMock).toHaveBeenCalledTimes(1);
  });

  it('a widget edit still hits the 3s unsaved-edit ceiling', async () => {
    const stateRef = await setup();

    for (let i = 0; i < 5; i++) {
      act(() => {
        stateRef.current?.updateWidget('w1', { z: 5 + i });
      });
      await advance(700);
    }
    expect(saveDashboardMock).toHaveBeenCalled();
  });

  it.each(['pagehide', 'beforeunload'])(
    'REGRESSION: %s flushes unsaved ink',
    async (eventName) => {
      const stateRef = await setup();

      act(() => {
        stateRef.current?.addAnnotationObject(stroke('s1'));
      });
      expect(saveDashboardMock).not.toHaveBeenCalled();

      act(() => {
        window.dispatchEvent(new Event(eventName));
      });
      await advance(0);

      expect(saveDashboardMock).toHaveBeenCalledTimes(1);
      const saved = saveDashboardMock.mock.calls[0][0] as Dashboard;
      expect(saved.annotationOverlay?.objects.map((o) => o.id)).toEqual(['s1']);
      expect(saveDashboardMock.mock.calls[0][1]).toBeUndefined();

      await advance(10000);
      expect(saveDashboardMock).toHaveBeenCalledTimes(1);
    }
  );

  it('REGRESSION: hiding the tab flushes unsaved ink', async () => {
    const stateRef = await setup();

    act(() => {
      stateRef.current?.addAnnotationObject(stroke('s1'));
    });

    const visibility = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden');
    try {
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await advance(0);
      expect(saveDashboardMock).toHaveBeenCalledTimes(1);
      expect(saveDashboardMock.mock.calls[0][1]).toBeDefined();
      await advance(10000);
      expect(saveDashboardMock).toHaveBeenCalledTimes(1);
    } finally {
      visibility.mockRestore();
    }
  });

  it('a visible visibilitychange does not flush', async () => {
    const stateRef = await setup();

    act(() => {
      stateRef.current?.addAnnotationObject(stroke('s1'));
    });

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await advance(0);
    expect(saveDashboardMock).not.toHaveBeenCalled();
  });

  it('REGRESSION: the teardown flush skips the Drive awaits but still backs up PII', async () => {
    const piiBoard: Dashboard = {
      ...board(),
      driveFileId: undefined,
      widgets: [
        {
          ...widget('w1'),
          config: { firstNames: 'Ada\nGrace' },
        },
      ],
    };
    const stateRef = await setup(piiBoard);

    act(() => {
      stateRef.current?.addAnnotationObject(stroke('s1'));
    });

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    await advance(0);

    expect(saveDashboardMock).toHaveBeenCalledTimes(1);
    expect(exportDashboardMock).not.toHaveBeenCalled();
    expect(driveServiceMock.uploadFile).toHaveBeenCalled();

    const saved = saveDashboardMock.mock.calls[0][0] as Dashboard;
    expect(
      (saved.widgets[0].config as Record<string, unknown>).firstNames
    ).toBeUndefined();
  });

  it('a long annotation session does not postpone a queued Drive export', async () => {
    const stateRef = await setup();

    act(() => {
      stateRef.current?.updateWidget('w1', { z: 5 });
    });

    for (let i = 0; i < 10; i++) {
      await advance(1000);
      act(() => {
        stateRef.current?.addAnnotationObject(stroke(`s${i}`));
      });
    }

    expect(exportDashboardMock).toHaveBeenCalledTimes(1);
  });
});
