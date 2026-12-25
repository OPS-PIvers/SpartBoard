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

interface ContextSnapshot {
  dashboards: Dashboard[];
  activeDashboard: Dashboard | null;
  loading: boolean;
  updateWidget: (
    id: string,
    updates: Partial<WidgetData>,
    opts?: {
      immediate?: boolean;
      skipHistory?: boolean;
      joinHistory?: boolean;
    }
  ) => void;
  updateWidgets: (
    updates: Array<{
      id: string;
      changes: Partial<Pick<WidgetData, 'x' | 'y' | 'w' | 'h'>>;
    }>,
    opts?: { skipHistory?: boolean; joinHistory?: boolean }
  ) => void;
  addWidget: ReturnType<typeof useDashboard>['addWidget'];
  addWidgets: ReturnType<typeof useDashboard>['addWidgets'];
  removeWidget: (id: string, opts?: { forget?: boolean }) => void;
  clearAllWidgets: () => void;
  undoWidgets: (boardId?: string) => void;
  redoWidgets: (boardId?: string) => void;
  recordWidgetSnapshot: () => void;
  moveWidgetLayer: (id: string, direction: 'up' | 'down') => void;
  minimizeAllWidgets: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

const TestConsumer: React.FC<{
  stateRef: { current: ContextSnapshot | null };
}> = ({ stateRef }) => {
  const ctx = useDashboard();
  useEffect(() => {
    stateRef.current = {
      dashboards: ctx.dashboards,
      activeDashboard: ctx.activeDashboard,
      loading: ctx.loading,
      updateWidget: ctx.updateWidget,
      updateWidgets: ctx.updateWidgets,
      addWidget: ctx.addWidget,
      addWidgets: ctx.addWidgets,
      removeWidget: ctx.removeWidget,
      clearAllWidgets: ctx.clearAllWidgets,
      undoWidgets: ctx.undoWidgets,
      redoWidgets: ctx.redoWidgets,
      recordWidgetSnapshot: ctx.recordWidgetSnapshot,
      moveWidgetLayer: ctx.moveWidgetLayer,
      minimizeAllWidgets: ctx.minimizeAllWidgets,
      canUndo: ctx.canUndo,
      canRedo: ctx.canRedo,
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

function makeWidget(id: string, z = 1): WidgetData {
  return {
    id,
    type: 'text',
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    z,
    flipped: false,
    config: { text: 'test' },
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

async function pushSnapshot(dashboards: Dashboard[]): Promise<void> {
  if (!capturedSnapshotCb) throw new Error('Provider not mounted');
  const cb = capturedSnapshotCb;
  await act(async () => {
    cb(dashboards, false);
    await Promise.resolve();
  });
}

async function settleSnapshot(
  stateRef: { current: ContextSnapshot | null },
  dashboards: Dashboard[]
): Promise<void> {
  await pushSnapshot(dashboards);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  if (!stateRef.current?.activeDashboard)
    throw new Error('active dashboard not loaded');
  if (stateRef.current?.loading)
    throw new Error('loading did not settle to false');
}

describe('DashboardContext widget undo/redo', () => {
  beforeEach(() => {
    capturedSnapshotCb = null;
    saveDashboardMock.mockClear();
    saveDashboardMock.mockResolvedValue(Date.now());
    firestoreMock.subscribeToDashboards.mockClear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const widgetIds = (ref: { current: ContextSnapshot | null }) =>
    ref.current?.activeDashboard?.widgets.map((w) => w.id) ?? [];

  it('restores a closed widget on undo and removes it again on redo', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard([makeWidget('w1'), makeWidget('w2')]),
    ]);
    expect(stateRef.current?.canUndo).toBe(false);

    act(() => stateRef.current?.removeWidget('w2'));
    expect(widgetIds(stateRef)).toEqual(['w1']);
    expect(stateRef.current?.canUndo).toBe(true);

    act(() => stateRef.current?.undoWidgets());
    expect(widgetIds(stateRef)).toEqual(['w1', 'w2']);
    expect(stateRef.current?.canRedo).toBe(true);

    act(() => stateRef.current?.redoWidgets());
    expect(widgetIds(stateRef)).toEqual(['w1']);
    expect(stateRef.current?.canRedo).toBe(false);
  });

  it('leaves no undo step for a widget a cancelled import added', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [makeDashboard([makeWidget('w1')])]);
    act(() => stateRef.current?.updateWidget('w1', { x: 100 }));
    act(() => stateRef.current?.addWidget('text', { id: 'imported' }));
    act(() => stateRef.current?.updateWidget('imported', { x: 40 }));
    expect(widgetIds(stateRef)).toEqual(['w1', 'imported']);

    act(() => stateRef.current?.removeWidget('imported', { forget: true }));
    expect(widgetIds(stateRef)).toEqual(['w1']);
    act(() => stateRef.current?.undoWidgets());
    expect(widgetIds(stateRef)).toEqual(['w1']);
    expect(stateRef.current?.activeDashboard?.widgets[0].x).not.toBe(100);
    expect(stateRef.current?.canUndo).toBe(false);
    act(() => stateRef.current?.redoWidgets());
    expect(widgetIds(stateRef)).toEqual(['w1']);
  });

  it('undoes clear-all in one step', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard([makeWidget('w1'), makeWidget('w2')]),
    ]);
    act(() => stateRef.current?.clearAllWidgets());
    expect(widgetIds(stateRef)).toEqual([]);
    act(() => stateRef.current?.undoWidgets());
    expect(widgetIds(stateRef)).toEqual(['w1', 'w2']);
  });

  it('coalesces a burst of updates to one widget and bumps version on undo', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [makeDashboard([makeWidget('w1')])]);
    const initialX = stateRef.current?.activeDashboard?.widgets[0].x;

    for (const x of [100, 200, 300]) {
      act(() => stateRef.current?.updateWidget('w1', { x }));
    }
    act(() => {
      stateRef.current?.updateWidget('w1', {
        config: { text: 'edited' },
      });
    });
    expect(stateRef.current?.activeDashboard?.widgets[0].x).toBe(300);

    act(() => stateRef.current?.undoWidgets());
    const restored = stateRef.current?.activeDashboard?.widgets[0];
    expect(restored?.x).toBe(initialX);
    expect(restored?.config).toEqual({ text: 'test' });
    expect(restored?.version).toBeGreaterThan(1);
    expect(stateRef.current?.canUndo).toBe(false);
  });

  it('skips history for updates flagged skipHistory', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [makeDashboard([makeWidget('w1')])]);
    act(() => {
      stateRef.current?.updateWidget('w1', { x: 5 }, { skipHistory: true });
    });
    expect(stateRef.current?.canUndo).toBe(false);
  });

  it('drops history when a remote change lands on the active board', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [makeDashboard([makeWidget('w1')])]);
    act(() => stateRef.current?.removeWidget('w1'));
    expect(stateRef.current?.canUndo).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    await pushSnapshot([makeDashboard([makeWidget('remote')])]);
    expect(widgetIds(stateRef)).toEqual(['remote']);
    expect(stateRef.current?.canUndo).toBe(false);
  });

  it('preserves undo history on a remote echo that reorders widget keys without changing content', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [makeDashboard([makeWidget('w1')])]);
    act(() => stateRef.current?.updateWidget('w1', { x: 999 }));
    expect(stateRef.current?.canUndo).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    const current = stateRef.current?.activeDashboard?.widgets[0];
    if (!current) throw new Error('missing widget');
    const currentAsRecord = current as unknown as Record<string, unknown>;
    const reordered = Object.keys(current)
      .reverse()
      .reduce<Record<string, unknown>>((acc, k) => {
        acc[k] = currentAsRecord[k];
        return acc;
      }, {}) as unknown as WidgetData;

    await pushSnapshot([makeDashboard([reordered])]);
    expect(stateRef.current?.canUndo).toBe(true);
  });

  it('undoes a just-added widget after its save echo', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [makeDashboard([makeWidget('w1')])]);
    act(() => stateRef.current?.addWidget('text', { id: 'added' }));
    expect(widgetIds(stateRef)).toEqual(['w1', 'added']);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    const echoed = stateRef.current?.activeDashboard?.widgets;
    if (!echoed) throw new Error('missing widgets');
    await pushSnapshot([makeDashboard(echoed.map((w) => ({ ...w })))]);
    expect(stateRef.current?.canUndo).toBe(true);

    act(() => stateRef.current?.undoWidgets());
    expect(widgetIds(stateRef)).toEqual(['w1']);
  });

  it('undoes a just-added drawing after its save echo', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [makeDashboard([makeWidget('w1')])]);
    act(() => stateRef.current?.addWidget('drawing', { id: 'sketch' }));
    expect(widgetIds(stateRef)).toEqual(['w1', 'sketch']);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    const echoed = stateRef.current?.activeDashboard?.widgets;
    if (!echoed) throw new Error('missing widgets');
    await pushSnapshot([
      makeDashboard(JSON.parse(JSON.stringify(echoed)) as WidgetData[]),
    ]);
    expect(stateRef.current?.canUndo).toBe(true);

    act(() => stateRef.current?.undoWidgets());
    expect(widgetIds(stateRef)).toEqual(['w1']);
  });

  it('keeps undo for a batch-added drawing across a snapshot that predates its save', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [makeDashboard([makeWidget('w1')])]);
    act(() => stateRef.current?.addWidgets([{ type: 'drawing' }]));
    expect(widgetIds(stateRef)).toHaveLength(2);

    await pushSnapshot([makeDashboard([makeWidget('w1')])]);
    expect(widgetIds(stateRef)).toHaveLength(2);
    expect(stateRef.current?.canUndo).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    const echoed = stateRef.current?.activeDashboard?.widgets;
    if (!echoed) throw new Error('missing widgets');
    await pushSnapshot([
      makeDashboard(JSON.parse(JSON.stringify(echoed)) as WidgetData[]),
    ]);
    expect(stateRef.current?.canUndo).toBe(true);

    act(() => stateRef.current?.undoWidgets());
    expect(widgetIds(stateRef)).toEqual(['w1']);
  });

  it('keeps undo when a local poll edit without option ids meets an older snapshot', async () => {
    const poll: WidgetData = {
      ...makeWidget('p1'),
      type: 'poll',
      version: 1,
      config: {
        questions: [
          {
            id: 'q1',
            question: 'Q',
            options: [{ id: 'o1', label: 'A', votes: 0 }],
          },
        ],
      },
    };
    const stateRef = setup();
    await settleSnapshot(stateRef, [makeDashboard([poll])]);
    act(() =>
      stateRef.current?.updateWidget('p1', {
        config: {
          questions: [
            {
              id: 'q1',
              question: 'Q',
              options: [{ label: 'B', votes: 0 }],
            },
          ],
        },
      })
    );
    expect(stateRef.current?.canUndo).toBe(true);

    await pushSnapshot([makeDashboard([poll])]);
    expect(stateRef.current?.canUndo).toBe(true);
  });

  it('keeps undo when a saved drawing without pages arrives again', async () => {
    const drawing: WidgetData = {
      ...makeWidget('sketch', 2),
      type: 'drawing',
      config: {},
    };
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard([makeWidget('w1'), drawing]),
    ]);
    const initialX = stateRef.current?.activeDashboard?.widgets[0].x;
    act(() => stateRef.current?.updateWidget('w1', { x: 300 }));
    expect(stateRef.current?.canUndo).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    const editedText = stateRef.current?.activeDashboard?.widgets[0];
    if (!editedText) throw new Error('missing widget');
    await pushSnapshot([makeDashboard([{ ...editedText }, { ...drawing }])]);
    expect(stateRef.current?.canUndo).toBe(true);

    act(() => stateRef.current?.undoWidgets());
    expect(stateRef.current?.activeDashboard?.widgets[0].x).toBe(initialX);
  });

  it('keeps undo when a saved poll without ids arrives again', async () => {
    const poll: WidgetData = {
      ...makeWidget('p1', 2),
      type: 'poll',
      config: {
        questions: [{ question: 'Q', options: [{ label: 'A', votes: 0 }] }],
      },
    };
    const stateRef = setup();
    await settleSnapshot(stateRef, [makeDashboard([makeWidget('w1'), poll])]);
    const initialX = stateRef.current?.activeDashboard?.widgets[0].x;
    act(() => stateRef.current?.updateWidget('w1', { x: 300 }));
    expect(stateRef.current?.canUndo).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    const editedText = stateRef.current?.activeDashboard?.widgets[0];
    if (!editedText) throw new Error('missing widget');
    await pushSnapshot([
      makeDashboard([
        { ...editedText },
        JSON.parse(JSON.stringify(poll)) as WidgetData,
      ]),
    ]);
    expect(stateRef.current?.canUndo).toBe(true);

    act(() => stateRef.current?.undoWidgets());
    expect(stateRef.current?.activeDashboard?.widgets[0].x).toBe(initialX);
  });

  it('does not record a no-op layer move over the previous entry', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard([makeWidget('w1', 1), makeWidget('w2', 2)]),
    ]);
    const initialX = stateRef.current?.activeDashboard?.widgets[0].x;

    act(() => stateRef.current?.updateWidget('w1', { x: 300 }));
    act(() => stateRef.current?.moveWidgetLayer('w2', 'up'));

    act(() => stateRef.current?.undoWidgets());
    expect(stateRef.current?.activeDashboard?.widgets[0].x).toBe(initialX);
    expect(stateRef.current?.canUndo).toBe(false);
  });

  it('does not record minimize-all when every widget is already minimized', async () => {
    const stateRef = setup();
    const minimized = { ...makeWidget('w1'), minimized: true };
    await settleSnapshot(stateRef, [makeDashboard([minimized])]);
    act(() => stateRef.current?.minimizeAllWidgets());
    expect(stateRef.current?.canUndo).toBe(false);
  });

  it('collapses a snapshot plus skipHistory writes into one undo step', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard([makeWidget('w1'), makeWidget('w2')]),
    ]);
    const before = stateRef.current?.activeDashboard?.widgets.map((w) => w.x);

    act(() => stateRef.current?.recordWidgetSnapshot());
    act(() =>
      stateRef.current?.updateWidget('w1', { x: 400 }, { joinHistory: true })
    );
    act(() =>
      stateRef.current?.updateWidgets([{ id: 'w2', changes: { x: 400 } }], {
        joinHistory: true,
      })
    );
    expect(stateRef.current?.activeDashboard?.widgets.map((w) => w.x)).toEqual([
      400, 400,
    ]);

    act(() => stateRef.current?.undoWidgets());
    expect(stateRef.current?.activeDashboard?.widgets.map((w) => w.x)).toEqual(
      before
    );
    expect(stateRef.current?.canUndo).toBe(false);

    act(() => stateRef.current?.redoWidgets());
    expect(stateRef.current?.activeDashboard?.widgets.map((w) => w.x)).toEqual([
      400, 400,
    ]);
  });

  const timerWidget = (): WidgetData => ({
    ...makeWidget('timer', 2),
    type: 'time-tool',
    config: { duration: 60, isRunning: false, startTime: null },
  });
  const configOf = (ref: { current: ContextSnapshot | null }, id: string) =>
    ref.current?.activeDashboard?.widgets.find((w) => w.id === id)?.config;
  const xOf = (ref: { current: ContextSnapshot | null }, id: string) =>
    ref.current?.activeDashboard?.widgets.find((w) => w.id === id)?.x;

  it('undo and redo of a move leave a later system write on another widget alone', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard([makeWidget('w1'), timerWidget()]),
    ]);
    const initialX = xOf(stateRef, 'w1');

    act(() => stateRef.current?.updateWidget('w1', { x: 300 }));
    act(() =>
      stateRef.current?.updateWidget(
        'timer',
        { config: { isRunning: true, startTime: 5000 } },
        { skipHistory: true }
      )
    );

    act(() => stateRef.current?.undoWidgets());
    expect(xOf(stateRef, 'w1')).toBe(initialX);
    expect(configOf(stateRef, 'timer')).toMatchObject({
      isRunning: true,
      startTime: 5000,
    });

    act(() => stateRef.current?.redoWidgets());
    expect(xOf(stateRef, 'w1')).toBe(300);
    expect(configOf(stateRef, 'timer')).toMatchObject({
      isRunning: true,
      startTime: 5000,
    });
  });

  it('undo of a config edit keeps a later system write to other keys of the same widget', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [makeDashboard([timerWidget()])]);

    act(() =>
      stateRef.current?.updateWidget('timer', { config: { duration: 120 } })
    );
    act(() =>
      stateRef.current?.updateWidget(
        'timer',
        { config: { isRunning: true, startTime: 5000 } },
        { skipHistory: true }
      )
    );

    act(() => stateRef.current?.undoWidgets());
    expect(configOf(stateRef, 'timer')).toEqual({
      duration: 60,
      isRunning: true,
      startTime: 5000,
    });
  });

  it('undo of a removal keeps a system write made after it', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard([makeWidget('w1'), timerWidget()]),
    ]);
    act(() => stateRef.current?.removeWidget('w1'));
    act(() =>
      stateRef.current?.updateWidget(
        'timer',
        { config: { isRunning: true, startTime: 5000 } },
        { skipHistory: true }
      )
    );
    act(() => stateRef.current?.undoWidgets());
    expect(widgetIds(stateRef)).toEqual(['w1', 'timer']);
    expect(configOf(stateRef, 'timer')).toMatchObject({ isRunning: true });
  });

  it('a coalesced edit does not pull in a system write made between its parts', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard([makeWidget('w1'), timerWidget()]),
    ]);
    const initialX = xOf(stateRef, 'w1');
    act(() => stateRef.current?.updateWidget('w1', { x: 100 }));
    act(() =>
      stateRef.current?.updateWidget(
        'timer',
        { config: { isRunning: true, startTime: 5000 } },
        { skipHistory: true }
      )
    );
    act(() => stateRef.current?.updateWidget('w1', { x: 200 }));
    act(() => stateRef.current?.undoWidgets());
    expect(xOf(stateRef, 'w1')).toBe(initialX);
    expect(configOf(stateRef, 'timer')).toMatchObject({ isRunning: true });
    expect(stateRef.current?.canUndo).toBe(false);
    act(() => stateRef.current?.redoWidgets());
    expect(xOf(stateRef, 'w1')).toBe(200);
  });

  it('a system write to the widget being moved is not undone with the move', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [makeDashboard([timerWidget()])]);
    const initialX = xOf(stateRef, 'timer');
    act(() => stateRef.current?.updateWidget('timer', { x: 100 }));
    act(() =>
      stateRef.current?.updateWidget(
        'timer',
        { config: { isRunning: true, startTime: 5000 } },
        { skipHistory: true }
      )
    );
    act(() => stateRef.current?.updateWidget('timer', { x: 200 }));
    act(() => stateRef.current?.undoWidgets());
    expect(xOf(stateRef, 'timer')).toBe(initialX);
    expect(configOf(stateRef, 'timer')).toMatchObject({
      isRunning: true,
      startTime: 5000,
    });
  });

  it('removing and restoring a widget by undo and redo keeps its later system writes', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard([makeWidget('w1'), timerWidget()]),
    ]);
    act(() => stateRef.current?.removeWidget('timer'));
    act(() => stateRef.current?.undoWidgets());
    act(() =>
      stateRef.current?.updateWidget(
        'timer',
        { config: { isRunning: true, startTime: 5000 } },
        { skipHistory: true }
      )
    );
    act(() => stateRef.current?.redoWidgets());
    expect(widgetIds(stateRef)).toEqual(['w1']);
    act(() => stateRef.current?.undoWidgets());
    expect(widgetIds(stateRef)).toEqual(['w1', 'timer']);
    expect(configOf(stateRef, 'timer')).toMatchObject({ isRunning: true });
  });

  it('gesture writes after an undo mid-gesture do not land on an older step', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard([makeWidget('w1'), makeWidget('w2')]),
    ]);
    const initialX = xOf(stateRef, 'w1');
    act(() =>
      stateRef.current?.updateWidget('w2', { config: { text: 'edited' } })
    );
    act(() => stateRef.current?.recordWidgetSnapshot());
    act(() =>
      stateRef.current?.updateWidget('w1', { x: 400 }, { joinHistory: true })
    );
    act(() => stateRef.current?.undoWidgets());
    act(() =>
      stateRef.current?.updateWidget('w1', { x: 500 }, { joinHistory: true })
    );
    act(() => stateRef.current?.undoWidgets());
    expect(configOf(stateRef, 'w2')).toEqual({ text: 'test' });
    expect(xOf(stateRef, 'w1')).toBe(500);
    expect(widgetIds(stateRef)).toEqual(['w1', 'w2']);
    expect(initialX).not.toBe(500);
  });

  it('a system write during a group drag is not undone with the drag', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard([makeWidget('w1'), timerWidget()]),
    ]);
    const initialX = xOf(stateRef, 'w1');
    act(() => stateRef.current?.recordWidgetSnapshot());
    act(() =>
      stateRef.current?.updateWidget('w1', { x: 400 }, { joinHistory: true })
    );
    act(() =>
      stateRef.current?.updateWidget(
        'timer',
        { config: { isRunning: true, startTime: 5000 } },
        { skipHistory: true }
      )
    );
    act(() =>
      stateRef.current?.updateWidget('w1', { x: 500 }, { joinHistory: true })
    );
    act(() => stateRef.current?.undoWidgets());
    expect(xOf(stateRef, 'w1')).toBe(initialX);
    expect(configOf(stateRef, 'timer')).toMatchObject({ isRunning: true });
    act(() => stateRef.current?.redoWidgets());
    expect(xOf(stateRef, 'w1')).toBe(500);
  });

  it('ignores an undo pinned to a board that is no longer active', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard([makeWidget('w1'), makeWidget('w2')]),
    ]);
    act(() => stateRef.current?.removeWidget('w2'));
    act(() => stateRef.current?.undoWidgets('some-other-board'));
    expect(widgetIds(stateRef)).toEqual(['w1']);

    act(() => stateRef.current?.undoWidgets('dash-1'));
    expect(widgetIds(stateRef)).toEqual(['w1', 'w2']);
  });
});

describe('DashboardContext appearance defaults', () => {
  beforeEach(() => {
    capturedSnapshotCb = null;
    authMock.saveWidgetConfig.mockClear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const editFontColor = (stateRef: { current: ContextSnapshot | null }) =>
    act(() =>
      stateRef.current?.updateWidget('w1', {
        config: { fontColor: '#ffffff' },
      })
    );

  it('leaves defaults alone; teachers save them explicitly (D28)', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [makeDashboard([makeWidget('w1')])]);
    editFontColor(stateRef);
    expect(stateRef.current?.activeDashboard?.widgets[0].config).toMatchObject({
      fontColor: '#ffffff',
    });
    expect(authMock.saveWidgetConfig).not.toHaveBeenCalled();
  });
});
