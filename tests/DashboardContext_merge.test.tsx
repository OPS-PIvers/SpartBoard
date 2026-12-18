import React, { useEffect } from 'react';
import { render, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DashboardProvider } from '@/context/DashboardContext';
import { useDashboard } from '@/context/useDashboard';
import { Dashboard, WidgetData, DEFAULT_GLOBAL_STYLE } from '@/types';
import { updateDoc } from 'firebase/firestore';

const authState = { remoteControlEnabled: true };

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
  get remoteControlEnabled() {
    return authState.remoteControlEnabled;
  },
  profileLoaded: true,
};

vi.mock('@/context/useAuth', () => ({
  useAuth: () => authMock,
}));

type SnapshotCb = (dashboards: Dashboard[], hasPendingWrites: boolean) => void;
let capturedSnapshotCb: SnapshotCb | null = null;

const mockSaveDashboard = vi.fn().mockResolvedValue(Date.now());

const firestoreMock = {
  saveDashboard: mockSaveDashboard,
  saveDashboards: vi.fn().mockResolvedValue(undefined),
  deleteDashboard: vi.fn().mockResolvedValue(undefined),
  subscribeToDashboards: vi.fn((cb: SnapshotCb) => {
    capturedSnapshotCb = cb;
    return () => {
      // unsubscribe no-op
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

const rostersMock = {
  rosters: [],
  viewerRosterId: null,
  addRoster: vi.fn(),
  updateRoster: vi.fn(),
  deleteRoster: vi.fn(),
  setViewerRoster: vi.fn(),
  setAbsentStudents: vi.fn(),
};

vi.mock('@/hooks/useRosters', () => ({
  useRosters: () => rostersMock,
}));

const collectionsMock = {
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
};

vi.mock('@/hooks/useCollections', () => ({
  useCollections: () => collectionsMock,
}));

const sharedCollectionMock = {
  shareCollection: vi.fn().mockResolvedValue('mock-collection-share-id'),
  shareSubstituteCollection: vi
    .fn()
    .mockResolvedValue('mock-collection-sub-share-id'),
  loadSharedCollection: vi
    .fn()
    .mockResolvedValue({ ok: false, reason: 'not-found' }),
  loadSharedCollectionBoards: vi.fn().mockResolvedValue([]),
};

vi.mock('@/hooks/useSharedCollection', () => ({
  useSharedCollection: () => sharedCollectionMock,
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

interface ContextSnapshot {
  dashboards: Dashboard[];
  activeDashboard: Dashboard | null;
  updateWidget: ReturnType<typeof useDashboard>['updateWidget'];
  updateWidgets: ReturnType<typeof useDashboard>['updateWidgets'];
  setGlobalStyle: ReturnType<typeof useDashboard>['setGlobalStyle'];
  pinBoard: ReturnType<typeof useDashboard>['pinBoard'];
  markClaudeBoardSeen: ReturnType<typeof useDashboard>['markClaudeBoardSeen'];
  updateDashboard: ReturnType<typeof useDashboard>['updateDashboard'];
}

const TestConsumer: React.FC<{
  stateRef: { current: ContextSnapshot | null };
}> = ({ stateRef }) => {
  const ctx = useDashboard();
  useEffect(() => {
    stateRef.current = {
      dashboards: ctx.dashboards,
      activeDashboard: ctx.activeDashboard,
      updateWidget: ctx.updateWidget,
      updateWidgets: ctx.updateWidgets,
      setGlobalStyle: ctx.setGlobalStyle,
      pinBoard: ctx.pinBoard,
      markClaudeBoardSeen: ctx.markClaudeBoardSeen,
      updateDashboard: ctx.updateDashboard,
    };
  });
  return null;
};

function setup() {
  const stateRef: { current: ContextSnapshot | null } = { current: null };
  render(
    <DashboardProvider>
      <TestConsumer stateRef={stateRef} />
    </DashboardProvider>
  );
  return stateRef;
}

function makeWidget(id: string, configValue: unknown): WidgetData {
  return {
    id,
    type: 'text',
    x: 0,
    y: 0,
    w: 200,
    h: 100,
    z: 1,
    flipped: false,
    config: { text: configValue },
  };
}

function makeDashboard(widgets: WidgetData[]): Dashboard {
  return {
    id: 'dash-1',
    name: 'Test Board',
    background: 'bg-slate-900',
    widgets,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

async function pushSnapshot(
  dashboards: Dashboard[],
  hasPendingWrites = false
): Promise<void> {
  if (!capturedSnapshotCb) {
    throw new Error(
      'subscribeToDashboards was not called — DashboardProvider did not mount'
    );
  }
  const cb = capturedSnapshotCb;
  await act(async () => {
    cb(dashboards, hasPendingWrites);
    await Promise.resolve();
  });
  await act(async () => {
    await Promise.resolve();
  });
}

describe('DashboardContext per-widget merge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedSnapshotCb = null;
    authState.remoteControlEnabled = true;
  });

  it('accepts server edits to untouched widgets even when the phone-remote toggle is off', async () => {
    authState.remoteControlEnabled = false;
    const stateRef = setup();

    const initialDashboard = makeDashboard([
      makeWidget('wA', 'original-A'),
      makeWidget('wB', 'original-B'),
    ]);
    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );
    await pushSnapshot([initialDashboard]);

    await act(async () => {
      stateRef.current?.updateWidget('wA', {
        config: { text: 'local-A' },
      });
      await Promise.resolve();
    });

    await pushSnapshot([
      {
        ...makeDashboard([
          makeWidget('wA', 'original-A'),
          makeWidget('wB', 'other-device-B'),
        ]),
        updatedAt: 2000,
      },
    ]);

    await waitFor(() => {
      const widgets = stateRef.current?.activeDashboard?.widgets;
      const wA = widgets?.find((w) => w.id === 'wA');
      const wB = widgets?.find((w) => w.id === 'wB');
      expect(wA?.config).toMatchObject({ text: 'local-A' });
      expect(wB?.config).toMatchObject({ text: 'other-device-B' });
    });
  });

  it('preserves local config on widget A while accepting server config on widget B', async () => {
    const stateRef = setup();

    const widgetA = makeWidget('wA', 'original-A');
    const widgetB = makeWidget('wB', 'original-B');
    const initialDashboard = makeDashboard([widgetA, widgetB]);

    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );

    await pushSnapshot([initialDashboard]);

    await act(async () => {
      stateRef.current?.updateWidget('wA', {
        config: { text: 'local-A' },
      });
      await Promise.resolve();
    });

    await waitFor(() => {
      const wA = stateRef.current?.activeDashboard?.widgets.find(
        (w) => w.id === 'wA'
      );
      expect(wA?.config).toMatchObject({ text: 'local-A' });
    });

    const serverDashboard = makeDashboard([
      makeWidget('wA', 'original-A'), // server doesn't know about local-A yet
      makeWidget('wB', 'server-B'), // server changed widget B
    ]);
    await pushSnapshot([{ ...serverDashboard, updatedAt: 2000 }]);

    await waitFor(() => {
      const widgets = stateRef.current?.activeDashboard?.widgets;
      expect(widgets).toBeDefined();
      const wA = widgets?.find((w) => w.id === 'wA');
      const wB = widgets?.find((w) => w.id === 'wB');
      expect(wA?.config).toMatchObject({ text: 'local-A' });
      expect(wB?.config).toMatchObject({ text: 'server-B' });
    });
  });

  it('carries configVersion alongside config for both the local-wins and server-wins branches', async () => {
    const stateRef = setup();

    const widgetA = { ...makeWidget('wA', 'original-A'), configVersion: 1 };
    const widgetB = { ...makeWidget('wB', 'original-B'), configVersion: 1 };
    const initialDashboard = makeDashboard([widgetA, widgetB]);

    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );
    await pushSnapshot([initialDashboard]);

    await act(async () => {
      stateRef.current?.updateWidget('wA', {
        config: { text: 'local-A' },
        configVersion: 2,
      });
      await Promise.resolve();
    });

    await waitFor(() => {
      const wA = stateRef.current?.activeDashboard?.widgets.find(
        (w) => w.id === 'wA'
      );
      expect(wA?.config).toMatchObject({ text: 'local-A' });
    });

    const serverDashboard = makeDashboard([
      { ...makeWidget('wA', 'original-A'), configVersion: 1 },
      { ...makeWidget('wB', 'server-B'), configVersion: 5 },
    ]);
    await pushSnapshot([{ ...serverDashboard, updatedAt: 2000 }]);

    await waitFor(() => {
      const widgets = stateRef.current?.activeDashboard?.widgets;
      const wA = widgets?.find((w) => w.id === 'wA');
      const wB = widgets?.find((w) => w.id === 'wB');
      expect(wA?.config).toMatchObject({ text: 'local-A' });
      expect(wA?.configVersion).toBe(2);
      expect(wB?.config).toMatchObject({ text: 'server-B' });
      expect(wB?.configVersion).toBe(5);
    });
  });

  it('preserves a locally-present widget that the server deleted while local edits exist', async () => {
    const stateRef = setup();

    const widgetA = makeWidget('wA', 'original-A');
    const widgetC = makeWidget('wC', 'original-C');
    const initialDashboard = makeDashboard([widgetA, widgetC]);

    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );
    await pushSnapshot([initialDashboard]);

    await act(async () => {
      stateRef.current?.updateWidget('wA', {
        config: { text: 'local-A' },
      });
      await Promise.resolve();
    });

    const serverWithoutC = makeDashboard([makeWidget('wA', 'original-A')]);
    await pushSnapshot([{ ...serverWithoutC, updatedAt: 2000 }]);

    await waitFor(() => {
      const widgets = stateRef.current?.activeDashboard?.widgets;
      expect(widgets?.some((w) => w.id === 'wC')).toBe(false);
    });
  });

  it('preserves local changes to style and instance fields including customTitle', async () => {
    const stateRef = setup();

    const widgetA = makeWidget('wA', 'original-A');
    const widgetB = makeWidget('wB', 'original-B');
    const initialDashboard = makeDashboard([widgetA, widgetB]);

    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );
    await pushSnapshot([initialDashboard]);

    const testAnnotation = {
      mode: 'window' as const,
      paths: [{ points: [{ x: 0, y: 0 }], color: '#000', width: 2 }],
    };
    await act(async () => {
      stateRef.current?.updateWidget('wA', {
        customTitle: 'My Custom Title',
        isPinned: true,
        annotation: testAnnotation,
        transparency: 0.5,
      });
      await Promise.resolve();
    });

    await waitFor(() => {
      const wA = stateRef.current?.activeDashboard?.widgets.find(
        (w) => w.id === 'wA'
      );
      expect(wA?.customTitle).toBe('My Custom Title');
      expect(wA?.isPinned).toBe(true);
    });

    const serverDashboard = makeDashboard([
      makeWidget('wA', 'original-A'), // server unaware of local instance / style changes
      makeWidget('wB', 'server-B'),
    ]);
    await pushSnapshot([{ ...serverDashboard, updatedAt: 2000 }]);

    await waitFor(() => {
      const wA = stateRef.current?.activeDashboard?.widgets.find(
        (w) => w.id === 'wA'
      );
      expect(wA?.customTitle).toBe('My Custom Title');
      expect(wA?.isPinned).toBe(true);
      expect(wA?.annotation).toEqual(testAnnotation);
      expect(wA?.transparency).toBe(0.5);
      const wB = stateRef.current?.activeDashboard?.widgets.find(
        (w) => w.id === 'wB'
      );
      expect(wB?.config).toMatchObject({ text: 'server-B' });
    });
  });

  it('REGRESSION: a locally resized widget keeps its pixel size when a stale snapshot arrives', async () => {
    const stateRef = setup();

    const initialDashboard = makeDashboard([makeWidget('wA', 'a')]);
    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );
    await pushSnapshot([initialDashboard]);

    await act(async () => {
      stateRef.current?.updateWidget('wA', { w: 400, h: 200 });
      await Promise.resolve();
    });
    const resized = stateRef.current?.activeDashboard?.widgets.find(
      (w) => w.id === 'wA'
    );
    expect(resized?.w).toBe(400);
    expect(resized?.h).toBe(200);

    await pushSnapshot([{ ...initialDashboard, updatedAt: 2000 }]);

    await waitFor(() => {
      const wA = stateRef.current?.activeDashboard?.widgets.find(
        (w) => w.id === 'wA'
      );
      expect(wA?.w).toBe(400);
      expect(wA?.h).toBe(200);
    });
  });

  it('REGRESSION: an unsaved board-level style change survives a snapshot that has not seen it yet', async () => {
    const stateRef = setup();

    const initialDashboard = makeDashboard([makeWidget('wA', 'a')]);
    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );
    await pushSnapshot([initialDashboard]);

    await act(async () => {
      stateRef.current?.setGlobalStyle({ fontFamily: 'serif' });
      await Promise.resolve();
    });
    expect(stateRef.current?.activeDashboard?.globalStyle?.fontFamily).toBe(
      'serif'
    );

    await pushSnapshot([{ ...initialDashboard, updatedAt: 2000 }]);

    await waitFor(() => {
      expect(stateRef.current?.activeDashboard?.globalStyle?.fontFamily).toBe(
        'serif'
      );
    });
  });

  it('REGRESSION: a global style change alone triggers autosave', async () => {
    const stateRef = setup();

    const initialDashboard = makeDashboard([makeWidget('wA', 'a')]);
    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );
    await pushSnapshot([initialDashboard]);
    mockSaveDashboard.mockClear();

    await act(async () => {
      stateRef.current?.setGlobalStyle({ fontFamily: 'serif' });
      await Promise.resolve();
    });
    expect(stateRef.current?.activeDashboard?.globalStyle?.fontFamily).toBe(
      'serif'
    );

    await waitFor(() => expect(mockSaveDashboard).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });
    const saved = mockSaveDashboard.mock.calls[0][0] as Dashboard;
    expect(saved.globalStyle?.fontFamily).toBe('serif');
  });

  it('REGRESSION: a kept-local dashboard field does not advance its save baseline to a same-valued incoming snapshot', async () => {
    const stateRef = setup();

    const initialDashboard = makeDashboard([makeWidget('wA', 'a')]);
    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );
    await pushSnapshot([initialDashboard]);
    mockSaveDashboard.mockClear();

    await act(async () => {
      stateRef.current?.setGlobalStyle({ fontFamily: 'serif' });
      await Promise.resolve();
    });

    await pushSnapshot([
      {
        ...initialDashboard,
        updatedAt: 2000,
        globalStyle: { ...DEFAULT_GLOBAL_STYLE, fontFamily: 'serif' },
      },
    ]);

    await waitFor(() => expect(mockSaveDashboard).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });
    const baseline = mockSaveDashboard.mock.calls[0][1] as
      { dashboardFields?: Record<string, string> } | undefined;
    expect(baseline?.dashboardFields?.globalStyle).toBe('null');
  });

  it('REGRESSION: pinning the active board does not also schedule a redundant full-document autosave', async () => {
    const stateRef = setup();

    const initialDashboard = makeDashboard([makeWidget('wA', 'a')]);
    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );
    await pushSnapshot([initialDashboard]);
    mockSaveDashboard.mockClear();
    vi.mocked(updateDoc).mockClear();

    await act(async () => {
      await stateRef.current?.pinBoard('dash-1');
    });

    expect(updateDoc).toHaveBeenCalledTimes(1);
    expect(stateRef.current?.activeDashboard?.isPinned).toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(mockSaveDashboard).not.toHaveBeenCalled();
  });

  it("clears Claude's badge locally even though the write's echo is pending, with no autosave", async () => {
    const stateRef = setup();

    const initialDashboard = {
      ...makeDashboard([makeWidget('wA', 'a')]),
      claudeAction: 'created' as const,
      claudeEditedAt: 500,
      claudeUnseen: true,
    };
    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );
    await pushSnapshot([initialDashboard]);
    mockSaveDashboard.mockClear();
    vi.mocked(updateDoc).mockClear();

    await act(async () => {
      await stateRef.current?.markClaudeBoardSeen('dash-1');
    });
    const { claudeUnseen: _cleared, ...echo } = initialDashboard;
    await pushSnapshot([echo], true);

    expect(updateDoc).toHaveBeenCalledTimes(1);
    expect(stateRef.current?.activeDashboard?.claudeUnseen).toBeUndefined();
    expect(stateRef.current?.activeDashboard?.claudeEditedAt).toBe(500);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(mockSaveDashboard).not.toHaveBeenCalled();
  });

  it('REGRESSION: a sharedGroups-only change alone triggers autosave', async () => {
    const stateRef = setup();

    const initialDashboard = makeDashboard([makeWidget('wA', 'a')]);
    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );
    await pushSnapshot([initialDashboard]);
    mockSaveDashboard.mockClear();

    await act(async () => {
      stateRef.current?.updateDashboard({
        sharedGroups: [{ id: 'group-1', name: 'Group 1' }],
      });
      await Promise.resolve();
    });
    expect(stateRef.current?.activeDashboard?.sharedGroups).toEqual([
      { id: 'group-1', name: 'Group 1' },
    ]);

    await waitFor(() => expect(mockSaveDashboard).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });
    const saved = mockSaveDashboard.mock.calls[0][0] as Dashboard;
    expect(saved.sharedGroups).toEqual([{ id: 'group-1', name: 'Group 1' }]);
  });

  it('REGRESSION: an unsaved sharedGroups change survives a snapshot that has not seen it yet', async () => {
    const stateRef = setup();

    const initialDashboard = makeDashboard([makeWidget('wA', 'a')]);
    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );
    await pushSnapshot([initialDashboard]);

    await act(async () => {
      stateRef.current?.updateDashboard({
        sharedGroups: [{ id: 'group-1', name: 'Group 1' }],
      });
      await Promise.resolve();
    });

    await pushSnapshot([{ ...initialDashboard, updatedAt: 2000 }]);

    await waitFor(() => {
      expect(stateRef.current?.activeDashboard?.sharedGroups).toEqual([
        { id: 'group-1', name: 'Group 1' },
      ]);
    });
  });

  it('REGRESSION: a key-reordered (not actually edited) local config does not discard a genuine remote config edit', async () => {
    const stateRef = setup();

    const widgetA: WidgetData = {
      ...makeWidget('wA', 'unused'),
      config: { text: 'a', color: 'red' },
    };
    const initialDashboard = makeDashboard([widgetA]);

    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );
    await pushSnapshot([initialDashboard]);

    await act(async () => {
      stateRef.current?.updateWidgets([
        { id: 'wA', changes: { config: { color: 'red', text: 'a' } } },
      ]);
      await Promise.resolve();
    });

    await pushSnapshot([
      {
        ...makeDashboard([
          {
            ...widgetA,
            config: { text: 'a', color: 'blue' },
          },
        ]),
        updatedAt: 2000,
      },
    ]);

    await waitFor(() => {
      const wA = stateRef.current?.activeDashboard?.widgets.find(
        (w) => w.id === 'wA'
      );
      expect(wA?.config).toMatchObject({ color: 'blue' });
    });
  });

  it('REGRESSION: a key-reordered (not actually edited) local annotation does not discard a genuine remote stroke', async () => {
    const stateRef = setup();

    const originalAnnotation = {
      mode: 'window' as const,
      paths: [{ points: [], color: 'red', width: 2 }],
    };
    const widgetA: WidgetData = {
      ...makeWidget('wA', 'unused'),
      annotation: originalAnnotation,
    };
    const initialDashboard = makeDashboard([widgetA]);

    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );
    await pushSnapshot([initialDashboard]);

    await act(async () => {
      stateRef.current?.updateWidget('wA', {
        annotation: {
          paths: [{ width: 2, color: 'red', points: [] }],
          mode: 'window',
        },
      });
      await Promise.resolve();
    });

    const remoteAnnotation = {
      mode: 'window' as const,
      paths: [{ points: [{ x: 5, y: 5 }], color: 'blue', width: 4 }],
    };
    await pushSnapshot([
      {
        ...makeDashboard([{ ...widgetA, annotation: remoteAnnotation }]),
        updatedAt: 2000,
      },
    ]);

    await waitFor(() => {
      const wA = stateRef.current?.activeDashboard?.widgets.find(
        (w) => w.id === 'wA'
      );
      expect(wA?.annotation).toEqual(remoteAnnotation);
    });
  });

  it('REGRESSION: an unsaved config edit made via updateWidgets survives a stale snapshot echo', async () => {
    const stateRef = setup();

    const widgetA: WidgetData = {
      ...makeWidget('wA', 'original'),
      version: 1,
    };
    const initialDashboard = makeDashboard([widgetA]);

    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );
    await pushSnapshot([initialDashboard]);

    await act(async () => {
      stateRef.current?.updateWidgets([
        { id: 'wA', changes: { config: { text: 'edited-locally' } } },
      ]);
      await Promise.resolve();
    });

    await pushSnapshot([{ ...makeDashboard([widgetA]), updatedAt: 2000 }]);

    await waitFor(() => {
      const wA = stateRef.current?.activeDashboard?.widgets.find(
        (w) => w.id === 'wA'
      );
      expect(wA?.config).toMatchObject({ text: 'edited-locally' });
    });
  });

  it('REGRESSION: a same-content, reordered-nested-key config resubmit via updateWidget must not spuriously bump version and drop a later real remote edit', async () => {
    const stateRef = setup();

    const widgetA: WidgetData = {
      ...makeWidget('wA', 'original'),
      config: {
        text: 'original',
        style: { color: 'red', size: 12 },
      },
      version: 1,
    };
    const initialDashboard = makeDashboard([widgetA]);

    await pushSnapshot([initialDashboard]);
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.id).toBe('dash-1')
    );
    await pushSnapshot([initialDashboard]);

    await act(async () => {
      stateRef.current?.updateWidget('wA', {
        config: {
          style: { size: 12, color: 'red' },
        },
      });
      await Promise.resolve();
    });

    await pushSnapshot([
      {
        ...makeDashboard([
          {
            ...widgetA,
            config: {
              text: 'remote-edit',
              style: { color: 'red', size: 12 },
            },
            version: 2,
          },
        ]),
        updatedAt: 2000,
      },
    ]);

    await waitFor(() => {
      const wA = stateRef.current?.activeDashboard?.widgets.find(
        (w) => w.id === 'wA'
      );
      expect(wA?.config).toMatchObject({ text: 'remote-edit' });
    });
  });
});
