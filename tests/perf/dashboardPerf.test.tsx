import React, { Profiler, useEffect } from 'react';
import type { ProfilerOnRenderCallback } from 'react';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { act, fireEvent, render } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DashboardProvider } from '@/context/DashboardContext';
import { useDashboard } from '@/context/useDashboard';
import {
  useDashboardActions,
  useGlobalStyle,
  useIsActiveBoardReadOnly,
  useIsWidgetSelected,
} from '@/context/dashboardCanvasStore';
import { useToolVisibility } from '@/context/useToolVisibility';
import { BoardCanvas } from '@/components/layout/BoardCanvas';
import type {
  Dashboard,
  LiveSession,
  LiveStudent,
  WidgetData,
  WidgetType,
} from '@/types';

const {
  STUB_WIDGET_TYPES,
  shellRenderCounts,
  countShellRender,
  bystanderRenderCounts,
  countBystanderRender,
  actionsProbeRenderCounts,
  countActionsProbeRender,
  globalStyleProbeRenderCounts,
  countGlobalStyleProbeRender,
  selectionProbeRenderCounts,
  countSelectionProbeRender,
  readOnlyProbeRenderCounts,
  countReadOnlyProbeRender,
} = vi.hoisted(() => {
  const counts = new Map<string, number>();
  const bystanderCounts = new Map<string, number>();
  const actionsProbeCounts = new Map<string, number>();
  const globalStyleProbeCounts = new Map<string, number>();
  const selectionProbeCounts = new Map<string, number>();
  const readOnlyProbeCounts = new Map<string, number>();
  return {
    shellRenderCounts: counts,
    countShellRender: (widgetId: string) => {
      const key = /^w-\d+$/.test(widgetId) ? widgetId : 'added-widget';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    },
    bystanderRenderCounts: bystanderCounts,
    countBystanderRender: (probeId: string) => {
      bystanderCounts.set(probeId, (bystanderCounts.get(probeId) ?? 0) + 1);
    },
    actionsProbeRenderCounts: actionsProbeCounts,
    countActionsProbeRender: (probeId: string) => {
      actionsProbeCounts.set(
        probeId,
        (actionsProbeCounts.get(probeId) ?? 0) + 1
      );
    },
    globalStyleProbeRenderCounts: globalStyleProbeCounts,
    countGlobalStyleProbeRender: (probeId: string) => {
      globalStyleProbeCounts.set(
        probeId,
        (globalStyleProbeCounts.get(probeId) ?? 0) + 1
      );
    },
    selectionProbeRenderCounts: selectionProbeCounts,
    countSelectionProbeRender: (probeId: string) => {
      selectionProbeCounts.set(
        probeId,
        (selectionProbeCounts.get(probeId) ?? 0) + 1
      );
    },
    readOnlyProbeRenderCounts: readOnlyProbeCounts,
    countReadOnlyProbeRender: (probeId: string) => {
      readOnlyProbeCounts.set(
        probeId,
        (readOnlyProbeCounts.get(probeId) ?? 0) + 1
      );
    },
    STUB_WIDGET_TYPES: [
      'clock',
      'text',
      'checklist',
      'poll',
      'weather',
      'schedule',
      'dice',
      'scoreboard',
      'clock',
      'text',
      'checklist',
      'poll',
      'weather',
      'schedule',
      'dice',
    ] as const,
  };
});

vi.mock('@/context/useAuth', () => {
  const stableAuthValue = {
    user: {
      uid: 'perf-user',
      displayName: 'Perf Teacher',
      email: 'perf@example.com',
    },
    isAdmin: false,
    roleId: null,
    isStudentRole: false,
    roleResolved: true,
    refreshGoogleToken: vi.fn(),
    featurePermissions: [],
    selectedBuildings: [],
    savedWidgetConfigs: {},
    saveWidgetConfig: vi.fn(),
    profileLoaded: true,
    setupCompleted: true,
    lastActiveCollectionId: null,
    lastBoardIdByCollection: {},
    remoteControlEnabled: true,
    canAccessFeature: () => false,
    canAccessWidget: () => true,
    disableCloseConfirmation: false,
  };
  return { useAuth: () => stableAuthValue };
});

type SnapshotCb = (dashboards: Dashboard[], hasPendingWrites: boolean) => void;
let capturedSnapshotCb: SnapshotCb | null = null;

vi.mock('@/hooks/useFirestore', () => {
  const value = {
    saveDashboard: vi.fn().mockResolvedValue(Date.now()),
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
  };
  return { useFirestore: () => value };
});

vi.mock('@/hooks/useRosters', () => {
  const value = {
    rosters: [],
    viewerRosterId: null,
    addRoster: vi.fn(),
    updateRoster: vi.fn(),
    deleteRoster: vi.fn(),
    setViewerRoster: vi.fn(),
    setAbsentStudents: vi.fn(),
  };
  return { useRosters: () => value };
});

vi.mock('@/hooks/useCollections', () => {
  const value = {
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
  return { useCollections: () => value };
});

vi.mock('@/hooks/useSharedCollection', () => {
  const value = {
    shareCollection: vi.fn().mockResolvedValue('mock-collection-share-id'),
    shareSubstituteCollection: vi
      .fn()
      .mockResolvedValue('mock-collection-sub-share-id'),
    loadSharedCollection: vi
      .fn()
      .mockResolvedValue({ ok: false, reason: 'not-found' }),
    loadSharedCollectionBoards: vi.fn().mockResolvedValue([]),
  };
  return { useSharedCollection: () => value };
});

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

vi.mock('@/components/widgets/WidgetLayout', async () => {
  const ReactActual = await import('react');
  const Stub = ({ widget }: { widget: { id: string; type: string } }) =>
    ReactActual.createElement(
      'div',
      { 'data-testid': `stub-widget-${widget.id}` },
      widget.type
    );
  return { WidgetLayout: Stub, WidgetLayoutWrapper: Stub };
});

vi.mock('@/components/widgets/WidgetRegistry', () => {
  const scaling: Record<string, { skipScaling: boolean }> = {};
  for (const type of STUB_WIDGET_TYPES) {
    scaling[type] = { skipScaling: true };
  }
  return {
    WIDGET_COMPONENTS: {},
    WIDGET_SETTINGS_COMPONENTS: {},
    WIDGET_APPEARANCE_COMPONENTS: {},
    WIDGET_SETTINGS_SCHEMAS: {},
    DEFAULT_SCALING_CONFIG: {
      baseWidth: 300,
      baseHeight: 200,
      canSpread: true,
    },
    WIDGET_SCALING_CONFIG: scaling,
  };
});

vi.mock('@/components/common/DraggableWindow', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('@/components/common/DraggableWindow')
    >();
  const ReactActual = await import('react');
  const RealDraggableWindow = actual.DraggableWindow;
  const CountingDraggableWindow: typeof actual.DraggableWindow = (props) => {
    countShellRender(props.widget.id);
    return ReactActual.createElement(RealDraggableWindow, props);
  };
  return { ...actual, DraggableWindow: CountingDraggableWindow };
});

vi.mock('@/components/widgets/LiveControl', () => ({
  LiveControl: () => null,
}));

vi.mock('@/components/widgets/stickers/StickerItemWidget', () => ({
  StickerItemWidget: () => null,
}));

vi.mock('@/hooks/useScreenshot', () => ({
  useScreenshot: () => ({
    takeScreenshot: vi.fn(),
    isFlashing: false,
    isCapturing: false,
  }),
}));

const originalElementsFromPointDescriptor = Object.getOwnPropertyDescriptor(
  Document.prototype,
  'elementsFromPoint'
);

beforeAll(() => {
  Object.defineProperty(Document.prototype, 'elementsFromPoint', {
    configurable: true,
    value: () => [],
  });
  vi.useFakeTimers({
    toFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'Date',
      'requestAnimationFrame',
      'cancelAnimationFrame',
    ],
  });
});

afterAll(() => {
  vi.useRealTimers();
  if (originalElementsFromPointDescriptor) {
    Object.defineProperty(
      Document.prototype,
      'elementsFromPoint',
      originalElementsFromPointDescriptor
    );
  } else {
    Reflect.deleteProperty(Document.prototype, 'elementsFromPoint');
  }
});

interface ScenarioMetric {
  scenario: string;
  commits: number;
  actualDurationMs: number;
  totalShellRenders: number;
  shellRendersByWidget: Record<string, number>;
  bystanderRenders: number;
  bystanderRendersById: Record<string, number>;
  actionsProbeRenders: number;
  actionsProbeRendersById: Record<string, number>;
  globalStyleProbeRenders: number;
  globalStyleProbeRendersById: Record<string, number>;
  selectionProbeRenders: number;
  selectionProbeRendersById: Record<string, number>;
  readOnlyProbeRenders: number;
  readOnlyProbeRendersById: Record<string, number>;
}

const metrics: ScenarioMetric[] = [];

function shellRenderDeltas(
  baseline: ReadonlyMap<string, number>
): Record<string, number> {
  const deltas: Record<string, number> = {};
  for (const key of [...shellRenderCounts.keys()].sort()) {
    const delta = (shellRenderCounts.get(key) ?? 0) - (baseline.get(key) ?? 0);
    if (delta > 0) deltas[key] = delta;
  }
  return deltas;
}

function bystanderRenderDeltas(
  baseline: ReadonlyMap<string, number>
): Record<string, number> {
  const deltas: Record<string, number> = {};
  for (const key of [...bystanderRenderCounts.keys()].sort()) {
    const delta =
      (bystanderRenderCounts.get(key) ?? 0) - (baseline.get(key) ?? 0);
    if (delta > 0) deltas[key] = delta;
  }
  return deltas;
}

function actionsProbeRenderDeltas(
  baseline: ReadonlyMap<string, number>
): Record<string, number> {
  const deltas: Record<string, number> = {};
  for (const key of [...actionsProbeRenderCounts.keys()].sort()) {
    const delta =
      (actionsProbeRenderCounts.get(key) ?? 0) - (baseline.get(key) ?? 0);
    if (delta > 0) deltas[key] = delta;
  }
  return deltas;
}

function globalStyleProbeRenderDeltas(
  baseline: ReadonlyMap<string, number>
): Record<string, number> {
  const deltas: Record<string, number> = {};
  for (const key of [...globalStyleProbeRenderCounts.keys()].sort()) {
    const delta =
      (globalStyleProbeRenderCounts.get(key) ?? 0) - (baseline.get(key) ?? 0);
    if (delta > 0) deltas[key] = delta;
  }
  return deltas;
}

function selectionProbeRenderDeltas(
  baseline: ReadonlyMap<string, number>
): Record<string, number> {
  const deltas: Record<string, number> = {};
  for (const key of [...selectionProbeRenderCounts.keys()].sort()) {
    const delta =
      (selectionProbeRenderCounts.get(key) ?? 0) - (baseline.get(key) ?? 0);
    if (delta > 0) deltas[key] = delta;
  }
  return deltas;
}

function readOnlyProbeRenderDeltas(
  baseline: ReadonlyMap<string, number>
): Record<string, number> {
  const deltas: Record<string, number> = {};
  for (const key of [...readOnlyProbeRenderCounts.keys()].sort()) {
    const delta =
      (readOnlyProbeRenderCounts.get(key) ?? 0) - (baseline.get(key) ?? 0);
    if (delta > 0) deltas[key] = delta;
  }
  return deltas;
}

function createRecorder() {
  let commits = 0;
  let duration = 0;
  let shellBaseline: ReadonlyMap<string, number> = new Map();
  let bystanderBaseline: ReadonlyMap<string, number> = new Map();
  let actionsProbeBaseline: ReadonlyMap<string, number> = new Map();
  let globalStyleProbeBaseline: ReadonlyMap<string, number> = new Map();
  let selectionProbeBaseline: ReadonlyMap<string, number> = new Map();
  let readOnlyProbeBaseline: ReadonlyMap<string, number> = new Map();
  const onRender: ProfilerOnRenderCallback = (_id, _phase, actualDuration) => {
    commits += 1;
    duration += actualDuration;
  };
  return {
    onRender,
    start() {
      commits = 0;
      duration = 0;
      shellBaseline = new Map(shellRenderCounts);
      bystanderBaseline = new Map(bystanderRenderCounts);
      actionsProbeBaseline = new Map(actionsProbeRenderCounts);
      globalStyleProbeBaseline = new Map(globalStyleProbeRenderCounts);
      selectionProbeBaseline = new Map(selectionProbeRenderCounts);
      readOnlyProbeBaseline = new Map(readOnlyProbeRenderCounts);
    },
    record(scenario: string) {
      const shellRendersByWidget = shellRenderDeltas(shellBaseline);
      const bystanderRendersById = bystanderRenderDeltas(bystanderBaseline);
      const actionsProbeRendersById =
        actionsProbeRenderDeltas(actionsProbeBaseline);
      const globalStyleProbeRendersById = globalStyleProbeRenderDeltas(
        globalStyleProbeBaseline
      );
      const selectionProbeRendersById = selectionProbeRenderDeltas(
        selectionProbeBaseline
      );
      const readOnlyProbeRendersById = readOnlyProbeRenderDeltas(
        readOnlyProbeBaseline
      );
      metrics.push({
        scenario,
        commits,
        actualDurationMs: Number(duration.toFixed(3)),
        totalShellRenders: Object.values(shellRendersByWidget).reduce(
          (sum, n) => sum + n,
          0
        ),
        shellRendersByWidget,
        bystanderRenders: Object.values(bystanderRendersById).reduce(
          (sum, n) => sum + n,
          0
        ),
        bystanderRendersById,
        actionsProbeRenders: Object.values(actionsProbeRendersById).reduce(
          (sum, n) => sum + n,
          0
        ),
        actionsProbeRendersById,
        globalStyleProbeRenders: Object.values(
          globalStyleProbeRendersById
        ).reduce((sum, n) => sum + n, 0),
        globalStyleProbeRendersById,
        selectionProbeRenders: Object.values(selectionProbeRendersById).reduce(
          (sum, n) => sum + n,
          0
        ),
        selectionProbeRendersById,
        readOnlyProbeRenders: Object.values(readOnlyProbeRendersById).reduce(
          (sum, n) => sum + n,
          0
        ),
        readOnlyProbeRendersById,
      });
    },
  };
}

const SETTLE_MS = 8000;
async function settle(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
  });
}

async function frame(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(16);
  });
}

function q<T extends Element>(selector: string): T {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`Element not found: ${selector}`);
  return el as T;
}

function buildWidgets(): WidgetData[] {
  return STUB_WIDGET_TYPES.map((type, i) => {
    const n = i + 1;
    return {
      id: `w-${n}`,
      type: type,
      x: 40 + (i % 5) * 190,
      y: 40 + Math.floor(i / 5) * 230,
      w: 260 + (i % 3) * 40,
      h: 180 + (i % 2) * 60,
      z: n,
      flipped: false,
      config: {},
    };
  });
}

function buildDashboard(widgets: WidgetData[]): Dashboard {
  return {
    id: 'perf-dash',
    name: 'Perf Baseline Board',
    background: 'bg-slate-900',
    widgets,
    createdAt: 1000,
    updatedAt: 1000,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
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

const EMPTY_STUDENTS: LiveStudent[] = [];
const noopAsync = (): Promise<void> => Promise.resolve();
const startSessionStub = (): Promise<LiveSession> => {
  throw new Error('startSession is not exercised by the perf harness');
};

const ctxRef: { current: ReturnType<typeof useDashboard> | null } = {
  current: null,
};

function getCtx(): ReturnType<typeof useDashboard> {
  if (!ctxRef.current) throw new Error('Dashboard context not captured');
  return ctxRef.current;
}

const toolVisRef: { current: ReturnType<typeof useToolVisibility> | null } = {
  current: null,
};

function getToolVis(): ReturnType<typeof useToolVisibility> {
  if (!toolVisRef.current)
    throw new Error('Tool-visibility context not captured');
  return toolVisRef.current;
}

const BystanderProbe: React.FC<{ id: string }> = React.memo(({ id }) => {
  const { updateWidget, activeDashboard } = useDashboard();
  countBystanderRender(id);
  void updateWidget;
  void activeDashboard;
  return null;
});
BystanderProbe.displayName = 'BystanderProbe';

const BYSTANDER_IDS = [
  'bystander-1',
  'bystander-2',
  'bystander-3',
  'bystander-4',
  'bystander-5',
] as const;

const ActionsProbe: React.FC<{ id: string }> = React.memo(({ id }) => {
  const { updateWidget } = useDashboardActions();
  countActionsProbeRender(id);
  void updateWidget;
  return null;
});
ActionsProbe.displayName = 'ActionsProbe';

const ACTIONS_PROBE_IDS = [
  'actions-1',
  'actions-2',
  'actions-3',
  'actions-4',
  'actions-5',
] as const;

const GlobalStyleProbe: React.FC<{ id: string }> = React.memo(({ id }) => {
  const globalStyle = useGlobalStyle();
  countGlobalStyleProbeRender(id);
  void globalStyle;
  return null;
});
GlobalStyleProbe.displayName = 'GlobalStyleProbe';

const GLOBALSTYLE_PROBE_IDS = ['gs-1', 'gs-2', 'gs-3', 'gs-4', 'gs-5'] as const;

const SelectionProbe: React.FC<{ id: string; widgetId: string }> = React.memo(
  ({ id, widgetId }) => {
    const isSelected = useIsWidgetSelected(widgetId);
    countSelectionProbeRender(id);
    void isSelected;
    return null;
  }
);
SelectionProbe.displayName = 'SelectionProbe';

const SELECTION_PROBE_IDS = [
  'sel-1',
  'sel-2',
  'sel-3',
  'sel-4',
  'sel-5',
] as const;

const SELECTION_PROBE_WIDGET_ID = 'w-8';

const ReadOnlyProbe: React.FC<{ id: string }> = React.memo(({ id }) => {
  const isReadOnly = useIsActiveBoardReadOnly();
  countReadOnlyProbeRender(id);
  void isReadOnly;
  return null;
});
ReadOnlyProbe.displayName = 'ReadOnlyProbe';

const RO_PROBE_IDS = ['ro-1', 'ro-2', 'ro-3', 'ro-4', 'ro-5'] as const;

const BoardHarness: React.FC = () => {
  const ctx = useDashboard();
  const toolVis = useToolVisibility();
  useEffect(() => {
    ctxRef.current = ctx;
    toolVisRef.current = toolVis;
  });
  if (!ctx.activeDashboard) return null;
  return (
    <>
      {BYSTANDER_IDS.map((id) => (
        <BystanderProbe key={id} id={id} />
      ))}
      {ACTIONS_PROBE_IDS.map((id) => (
        <ActionsProbe key={id} id={id} />
      ))}
      {GLOBALSTYLE_PROBE_IDS.map((id) => (
        <GlobalStyleProbe key={id} id={id} />
      ))}
      {SELECTION_PROBE_IDS.map((id) => (
        <SelectionProbe key={id} id={id} widgetId={SELECTION_PROBE_WIDGET_ID} />
      ))}
      {RO_PROBE_IDS.map((id) => (
        <ReadOnlyProbe key={id} id={id} />
      ))}
      <BoardCanvas
        dashboard={ctx.activeDashboard}
        isActive
        isMinimized={false}
        animationClass=""
        session={null}
        students={EMPTY_STUDENTS}
        emptyStudents={EMPTY_STUDENTS}
        updateSessionConfig={noopAsync}
        updateSessionBackground={noopAsync}
        startSession={startSessionStub}
        endSession={noopAsync}
        removeStudent={noopAsync}
        toggleFreezeStudent={noopAsync}
        toggleGlobalFreeze={noopAsync}
        updateWidget={ctx.updateWidget}
        removeWidget={ctx.removeWidget}
        duplicateWidget={ctx.duplicateWidget}
        bringToFront={ctx.bringToFront}
        addToast={ctx.addToast}
        updateDashboardSettings={ctx.updateDashboardSettings}
      />
    </>
  );
};

const MOUSE = { pointerType: 'mouse' } as const;

describe('dashboard canvas performance baseline', () => {
  it('mount15, drag30, resize30, bringToFront5, addRemove, minimizeRestore', async () => {
    const rec = createRecorder();
    const widgets = buildWidgets();

    rec.start();
    render(
      <Profiler id="dashboard-canvas" onRender={rec.onRender}>
        <DashboardProvider>
          <BoardHarness />
        </DashboardProvider>
      </Profiler>
    );
    await pushSnapshot([buildDashboard(widgets)]);
    await settle();
    rec.record('mount15');
    expect(document.querySelectorAll('[data-widget-id]')).toHaveLength(15);

    const mountedWidgets = getCtx().activeDashboard?.widgets ?? [];
    const w5Start = mountedWidgets.find((w) => w.id === 'w-5');
    const w7Start = mountedWidgets.find((w) => w.id === 'w-7');
    if (!w5Start || !w7Start) throw new Error('seed widgets missing');

    const dragSurface = q<HTMLElement>(
      '[data-widget-id="w-5"] [data-testid="drag-surface"]'
    );
    rec.start();
    fireEvent.pointerDown(dragSurface, {
      ...MOUSE,
      pointerId: 11,
      clientX: 500,
      clientY: 300,
    });
    await settle();
    rec.record('drag.press');

    rec.start();
    for (let i = 1; i <= 30; i++) {
      fireEvent.pointerMove(dragSurface, {
        ...MOUSE,
        pointerId: 11,
        clientX: 500 + i * 5,
        clientY: 300,
      });
      await frame();
    }
    rec.record('drag.move30');

    rec.start();
    fireEvent.pointerUp(dragSurface, {
      ...MOUSE,
      pointerId: 11,
      clientX: 650,
      clientY: 300,
    });
    await settle();
    rec.record('drag.release');

    const draggedW5 = getCtx().activeDashboard?.widgets.find(
      (w) => w.id === 'w-5'
    );
    expect(draggedW5?.x).toBe(w5Start.x + 150);
    expect(draggedW5?.y).toBe(w5Start.y);

    const seHandle = q<HTMLElement>(
      '[data-widget-id="w-7"] .resize-handle.cursor-se-resize'
    );
    rec.start();
    fireEvent.pointerDown(seHandle, {
      ...MOUSE,
      pointerId: 22,
      clientX: 600,
      clientY: 500,
    });
    await settle();
    rec.record('resize.press');

    rec.start();
    for (let i = 1; i <= 30; i++) {
      fireEvent.pointerMove(seHandle, {
        ...MOUSE,
        pointerId: 22,
        clientX: 600 + i * 5,
        clientY: 500 + i * 5,
      });
      await frame();
    }
    rec.record('resize.move30');

    rec.start();
    fireEvent.pointerUp(seHandle, {
      ...MOUSE,
      pointerId: 22,
      clientX: 750,
      clientY: 650,
    });
    await settle();
    rec.record('resize.release');

    const resizedW7 = getCtx().activeDashboard?.widgets.find(
      (w) => w.id === 'w-7'
    );
    expect(resizedW7?.w).toBe(w7Start.w + 150);
    expect(resizedW7?.h).toBe(w7Start.h + 150);

    rec.start();
    for (const id of ['w-1', 'w-2', 'w-3', 'w-4', 'w-6']) {
      const root = q<HTMLElement>(`[data-widget-id="${id}"]`);
      fireEvent.pointerDown(root, {
        ...MOUSE,
        pointerId: 33,
        clientX: 100,
        clientY: 100,
      });
      fireEvent.pointerUp(root, {
        ...MOUSE,
        pointerId: 33,
        clientX: 100,
        clientY: 100,
      });
      await settle();
    }
    rec.record('bringToFront5');
    const zOfW6 = getCtx().activeDashboard?.widgets.find(
      (w) => w.id === 'w-6'
    )?.z;
    const maxZ = Math.max(
      ...(getCtx().activeDashboard?.widgets.map((w) => w.z) ?? [0])
    );
    expect(zOfW6).toBe(maxZ);

    const seededIds = new Set(
      getCtx().activeDashboard?.widgets.map((w) => w.id)
    );
    rec.start();
    act(() => {
      getCtx().addWidget('text');
    });
    await settle();
    rec.record('addWidget');

    const added = getCtx().activeDashboard?.widgets.find(
      (w) => !seededIds.has(w.id)
    );
    if (!added) throw new Error('addWidget did not add a widget');
    rec.start();
    act(() => {
      getCtx().removeWidget(added.id);
    });
    await settle();
    rec.record('removeWidget');
    expect(getCtx().activeDashboard?.widgets).toHaveLength(15);

    rec.start();
    act(() => {
      getCtx().updateWidget('w-3', { minimized: true, flipped: false });
    });
    await settle();
    rec.record('minimize');

    rec.start();
    act(() => {
      getCtx().updateWidget('w-3', { minimized: false });
    });
    await settle();
    rec.record('restore');
    expect(
      getCtx().activeDashboard?.widgets.find((w) => w.id === 'w-3')?.minimized
    ).toBe(false);

    const toolToToggle: WidgetType = 'clock';
    const visibleBefore = getToolVis().visibleTools.includes(toolToToggle);
    rec.start();
    act(() => {
      getToolVis().toggleToolVisibility(toolToToggle);
    });
    await settle();
    rec.record('toggleToolVisibility');
    expect(getToolVis().visibleTools.includes(toolToToggle)).toBe(
      !visibleBefore
    );

    rec.start();
    act(() => {
      getCtx().setGlobalStyle({ fontFamily: 'handwritten' });
    });
    await settle();
    rec.record('setGlobalStyle');
    expect(getCtx().activeDashboard?.globalStyle?.fontFamily).toBe(
      'handwritten'
    );

    rec.start();
    act(() => {
      getCtx().setSelectedWidgetId('w-9');
    });
    await settle();
    rec.record('selectOther');
    expect(getCtx().selectedWidgetId).toBe('w-9');

    rec.start();
    act(() => {
      getCtx().setSelectedWidgetId('w-8');
    });
    await settle();
    rec.record('selectSelf');
    expect(getCtx().selectedWidgetId).toBe('w-8');

    const readOnlyBoard: Dashboard = {
      ...buildDashboard(buildWidgets()),
      id: 'perf-dash-ro',
      name: 'Perf Read-Only Board',
      linkedShareRole: 'viewer',
      linkedShareEnded: false,
    };
    rec.start();
    await pushSnapshot([
      buildDashboard(getCtx().activeDashboard?.widgets ?? []),
      readOnlyBoard,
    ]);
    act(() => {
      getCtx().loadDashboard('perf-dash-ro');
    });
    await settle();
    rec.record('loadReadOnlyBoard');
    expect(getCtx().activeDashboard?.id).toBe('perf-dash-ro');
    expect(getCtx().isActiveBoardReadOnly).toBe(true);

    expect(metrics).toHaveLength(17);
    for (const m of metrics) {
      expect(m.commits).toBeGreaterThanOrEqual(0);
      expect(m.actualDurationMs).toBeGreaterThanOrEqual(0);
      expect(m.totalShellRenders).toBeGreaterThanOrEqual(0);
      expect(m.bystanderRenders).toBeGreaterThanOrEqual(0);
    }
    const mount = metrics.find((m) => m.scenario === 'mount15');
    expect(Object.keys(mount?.shellRendersByWidget ?? {})).toHaveLength(15);

    const shellDiff = (scenario: string): string[] => {
      const m = metrics.find((x) => x.scenario === scenario);
      if (!m) throw new Error(`scenario ${scenario} not recorded`);
      return Object.keys(m.shellRendersByWidget).sort();
    };
    expect(shellDiff('bringToFront5')).toEqual([
      'w-1',
      'w-2',
      'w-3',
      'w-4',
      'w-6',
    ]);
    expect(shellDiff('addWidget')).toEqual(['added-widget']);
    expect(shellDiff('removeWidget')).toEqual([]);
    expect(shellDiff('minimize')).toEqual(['w-3']);
    expect(shellDiff('restore')).toEqual(['w-3']);

    const metricFor = (scenario: string): ScenarioMetric => {
      const m = metrics.find((x) => x.scenario === scenario);
      if (!m) throw new Error(`scenario ${scenario} not recorded`);
      return m;
    };

    const sanityAddWidgetProbeDelta = metricFor('addWidget').bystanderRenders;
    expect(sanityAddWidgetProbeDelta).toBeGreaterThan(0);

    const toggle = metricFor('toggleToolVisibility');
    expect(toggle.bystanderRenders).toBe(0);
    expect(toggle.bystanderRendersById).toEqual({});
    expect(shellDiff('toggleToolVisibility')).toEqual([]);

    expect(
      Object.keys(metricFor('mount15').actionsProbeRendersById)
    ).toHaveLength(5);

    const bringToFront = metricFor('bringToFront5');
    expect(bringToFront.bystanderRenders).toBe(25);
    expect(bringToFront.actionsProbeRenders).toBe(0);
    expect(bringToFront.actionsProbeRendersById).toEqual({});

    const dragRelease = metricFor('drag.release');
    expect(dragRelease.bystanderRenders).toBe(5);
    expect(dragRelease.actionsProbeRenders).toBe(0);
    expect(dragRelease.actionsProbeRendersById).toEqual({});

    expect(
      Object.keys(metricFor('mount15').globalStyleProbeRendersById)
    ).toHaveLength(5);

    expect(metricFor('bringToFront5').globalStyleProbeRenders).toBe(0);
    expect(metricFor('drag.release').globalStyleProbeRenders).toBe(0);

    const setStyle = metricFor('setGlobalStyle');
    expect(setStyle.globalStyleProbeRenders).toBe(5);
    expect(setStyle.actionsProbeRenders).toBe(0);

    expect(
      Object.keys(metricFor('mount15').selectionProbeRendersById)
    ).toHaveLength(5);

    expect(metricFor('selectOther').selectionProbeRenders).toBe(0);

    expect(metricFor('selectSelf').selectionProbeRenders).toBe(5);

    expect(metricFor('bringToFront5').selectionProbeRenders).toBe(0);
    expect(metricFor('drag.release').selectionProbeRenders).toBe(0);

    expect(
      Object.keys(metricFor('mount15').readOnlyProbeRendersById)
    ).toHaveLength(5);

    expect(metricFor('bringToFront5').readOnlyProbeRenders).toBe(0);
    expect(metricFor('drag.release').readOnlyProbeRenders).toBe(0);

    expect(metricFor('selectOther').readOnlyProbeRenders).toBe(0);
    expect(metricFor('selectSelf').readOnlyProbeRenders).toBe(0);

    const loadReadOnly = metricFor('loadReadOnlyBoard');
    expect(loadReadOnly.readOnlyProbeRenders).toBe(5);
    expect(loadReadOnly.actionsProbeRenders).toBe(0);
  });
});

afterAll(() => {
  const resultsDir = resolve(process.cwd(), 'tests/perf/results');
  mkdirSync(resultsDir, { recursive: true });
  writeFileSync(
    join(resultsDir, 'dashboard-baseline.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        runCommand: 'pnpm exec vitest run tests/perf/dashboardPerf.test.tsx',
        note:
          'Profiler commit counts and per-shell render counts are the ' +
          'deterministic primary metrics and must be identical across runs. ' +
          'totalShellRenders sums DraggableWindow render invocations across ' +
          'all widgets per scenario; shellRendersByWidget shows which shells ' +
          'rendered (widgets added mid-test are keyed "added-widget"). ' +
          'bystanderRenders/bystanderRendersById count how many of the 5 ' +
          'legacy-DashboardContext consumer probes re-rendered per scenario — ' +
          'this is the F9 context-split ruler: post-split the ' +
          'toggleToolVisibility scenario reads 0 (tool visibility lives on its ' +
          'own ToolVisibilityContext, so a toggle no longer churns the ' +
          'DashboardContext value the probes subscribe to), while addWidget ' +
          'still churns the probes (sanity that the instrument is live). ' +
          'actionsProbeRenders/actionsProbeRendersById count how many of the 5 ' +
          'ActionsProbe consumers (which read the mount-stable ' +
          'useDashboardActions() surface, modeling a MIGRATED content ' +
          'component) re-rendered per scenario — the migration contrast-proof: ' +
          'on bringToFront5 and drag.release the actions probes read 0 while ' +
          'the legacy bystander probes read 25 and 5 respectively, showing the ' +
          'useDashboard()→useDashboardActions() swap isolates content consumers ' +
          'from the per-op DashboardContext fan-out. ' +
          'globalStyleProbeRenders/globalStyleProbeRendersById count how many of ' +
          'the 5 GlobalStyleProbe consumers (which read the active board ' +
          'globalStyle via the mount-stable useGlobalStyle() selector) ' +
          're-rendered per scenario — the selector-isolation proof: on ' +
          'bringToFront5 and drag.release they read 0 (those ops never touch the ' +
          'nested globalStyle object, so the selector Object.is cache bails), ' +
          'while the setGlobalStyle scenario reads 5 (a real style change ' +
          'allocates a new style identity) with the actions probes still at 0. ' +
          'selectionProbeRenders/selectionProbeRendersById count how many of the ' +
          '5 SelectionProbe consumers (each reading useIsWidgetSelected("w-8"), a ' +
          'PER-INSTANCE selector projecting selectedWidgetId === id) re-rendered ' +
          'per scenario — the per-instance isolation proof: on selectOther (a ' +
          'DIFFERENT widget is selected), bringToFront5, and drag.release they ' +
          'read 0 (the w-8 boolean stays false, so the selector Object.is cache ' +
          'bails), while selectSelf (w-8 itself is selected) reads 5. ' +
          'readOnlyProbeRenders/readOnlyProbeRendersById count how many of the 5 ' +
          'ReadOnlyProbe consumers (each reading useIsActiveBoardReadOnly(), a ' +
          'selector over the active board read-only boolean) re-rendered per ' +
          'scenario — the read-only isolation proof: on bringToFront5 and ' +
          'drag.release they read 0 (those ops never touch the linkedShareRole the ' +
          'flag is derived from), while loadReadOnlyBoard (a viewer-role board is ' +
          'pushed and activated) reads 5 with the actions probes still at 0. ' +
          'actualDurationMs is machine-dependent and indicative only — ' +
          'compare medians of 3 runs.',
        skipped:
          'Snap-overlay edge snapping and the snap-layout menu need real ' +
          'viewport geometry, so they are not exercised in jsdom; the drag ' +
          'path deliberately stays away from screen edges.',
        scenarios: metrics,
      },
      null,
      2
    ) + '\n'
  );
});
