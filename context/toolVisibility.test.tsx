import React, { useEffect } from 'react';
import { render, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DashboardProvider } from './DashboardContext';
import { useDashboard } from './useDashboard';
import { useToolVisibility } from './useToolVisibility';
import { Dashboard, WidgetData, WidgetType, DockItem } from '@/types';

vi.mock('./useAuth', () => {
  const stableAuthValue = {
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
    materialsPreferences: {
      selectedItems: ['pencil', 'notebook'],
      title: 'Bring to class',
      hiddenMaterialIds: ['calculator'],
    },
    refreshGoogleToken: vi.fn(),
    remoteControlEnabled: true,
    profileLoaded: true,
    setupCompleted: true,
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
    rosters: [],
    addRoster: vi.fn(),
    updateRoster: vi.fn(),
    deleteRoster: vi.fn(),
    setViewerRoster: vi.fn(),
    viewerRosterId: null,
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

const probeRenders = new Map<string, number>();
const bumpProbe = (label: string): void => {
  probeRenders.set(label, (probeRenders.get(label) ?? 0) + 1);
};
const probeCount = (label: string): number => probeRenders.get(label) ?? 0;

const DashboardProbe: React.FC = React.memo(() => {
  const { updateWidget, activeDashboard } = useDashboard();
  bumpProbe('dashboard');
  void updateWidget;
  void activeDashboard;
  return null;
});
DashboardProbe.displayName = 'DashboardProbe';

const ToolVisProbe: React.FC = React.memo(() => {
  const { visibleTools, toggleToolVisibility } = useToolVisibility();
  bumpProbe('toolVis');
  void visibleTools;
  void toggleToolVisibility;
  return null;
});
ToolVisProbe.displayName = 'ToolVisProbe';

interface Captured {
  dashboard: ReturnType<typeof useDashboard> | null;
  toolVis: ReturnType<typeof useToolVisibility> | null;
}

const captured: Captured = { dashboard: null, toolVis: null };

const CaptureProbe: React.FC = () => {
  const dashboard = useDashboard();
  const toolVis = useToolVisibility();
  useEffect(() => {
    captured.dashboard = dashboard;
    captured.toolVis = toolVis;
  });
  return null;
};

function getDashboard(): ReturnType<typeof useDashboard> {
  if (!captured.dashboard) throw new Error('Dashboard context not captured');
  return captured.dashboard;
}

function getToolVis(): ReturnType<typeof useToolVisibility> {
  if (!captured.toolVis)
    throw new Error('Tool-visibility context not captured');
  return captured.toolVis;
}

function makeWidget(id: string, z: number): WidgetData {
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

async function settleDock(): Promise<void> {
  await waitFor(() => {
    expect(getToolVis().dockItems.length).toBeGreaterThan(0);
  });
  await act(async () => {
    await Promise.resolve();
  });
}

function setup(): void {
  render(
    <DashboardProvider>
      <CaptureProbe />
      <DashboardProbe />
      <ToolVisProbe />
    </DashboardProvider>
  );
}

const TWO_WIDGETS = (): WidgetData[] => [
  makeWidget('w-1', 1),
  makeWidget('w-2', 2),
];

beforeEach(() => {
  vi.clearAllMocks();
  capturedSnapshotCb = null;
  probeRenders.clear();
  captured.dashboard = null;
  captured.toolVis = null;
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('tool-visibility isolation — useDashboard() consumers stay put', () => {
  it('does not re-render a useDashboard() consumer on toggleToolVisibility', async () => {
    setup();
    await pushSnapshot([makeDashboard(TWO_WIDGETS())]);
    await settleDock();

    const baseline = probeCount('dashboard');
    act(() => {
      getToolVis().toggleToolVisibility('clock');
    });

    expect(probeCount('dashboard')).toBe(baseline);
  });

  it('does not re-render a useDashboard() consumer on reorderDockItems', async () => {
    setup();
    await pushSnapshot([makeDashboard(TWO_WIDGETS())]);
    await settleDock();

    const baseline = probeCount('dashboard');
    const reordered: DockItem[] = [
      { type: 'tool', toolType: 'text' },
      { type: 'tool', toolType: 'clock' },
    ];
    act(() => {
      getToolVis().reorderDockItems(reordered);
    });

    expect(probeCount('dashboard')).toBe(baseline);
  });

  it('reorderLibrary dual-writes order onto the active dashboard', async () => {
    setup();
    await pushSnapshot([makeDashboard(TWO_WIDGETS())]);
    await settleDock();

    const order: WidgetType[] = ['text', 'clock', 'poll'];
    act(() => {
      getToolVis().reorderLibrary(order);
    });

    await waitFor(() => {
      expect(getToolVis().libraryOrder).toEqual(order);
    });
    expect(getDashboard().activeDashboard?.libraryOrder).toEqual(order);
  });
});

describe('canvas isolation — useToolVisibility() consumers stay put', () => {
  it('does not re-render a useToolVisibility() consumer on addWidget', async () => {
    setup();
    await pushSnapshot([makeDashboard(TWO_WIDGETS())]);
    await settleDock();

    const baseline = probeCount('toolVis');
    act(() => {
      getDashboard().addWidget('text');
    });

    await waitFor(() => {
      expect(getDashboard().activeDashboard?.widgets.length).toBe(3);
    });

    expect(probeCount('toolVis')).toBe(baseline);
  });

  it('does not re-render a useToolVisibility() consumer on updateWidget', async () => {
    setup();
    await pushSnapshot([makeDashboard(TWO_WIDGETS())]);
    await settleDock();

    const baseline = probeCount('toolVis');
    act(() => {
      getDashboard().updateWidget('w-1', {
        config: { text: 'edited' },
      });
    });

    await waitFor(() => {
      const w = getDashboard().activeDashboard?.widgets.find(
        (x) => x.id === 'w-1'
      );
      expect((w?.config as { text?: string }).text).toBe('edited');
    });

    expect(probeCount('toolVis')).toBe(baseline);
  });
});

describe('addWidget — Materials seeds from the teacher preferences', () => {
  it('starts a new Materials widget from the saved selection and title', async () => {
    setup();
    await pushSnapshot([makeDashboard(TWO_WIDGETS())]);
    await settleDock();

    act(() => {
      getDashboard().addWidget('materials');
    });

    await waitFor(() => {
      expect(getDashboard().activeDashboard?.widgets.length).toBe(3);
    });
    const added = getDashboard().activeDashboard?.widgets.find(
      (w) => w.type === 'materials'
    );
    expect(added?.config).toMatchObject({
      selectedItems: ['pencil', 'notebook'],
      activeItems: [],
      title: 'Bring to class',
    });
    expect(added?.config).not.toHaveProperty('hiddenMaterialIds');
  });

  it('lets explicit overrides win over the seed', async () => {
    setup();
    await pushSnapshot([makeDashboard(TWO_WIDGETS())]);
    await settleDock();

    act(() => {
      getDashboard().addWidget('materials', {
        config: { selectedItems: ['paper'], activeItems: [] },
      });
    });

    await waitFor(() => {
      expect(getDashboard().activeDashboard?.widgets.length).toBe(3);
    });
    const added = getDashboard().activeDashboard?.widgets.find(
      (w) => w.type === 'materials'
    );
    expect(added?.config).toMatchObject({
      selectedItems: ['paper'],
      title: 'Bring to class',
    });
  });
});

describe('addWidget — placement', () => {
  const rectsOverlap = (a: WidgetData, b: WidgetData): boolean =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it('centers the first widget and puts the next one in open space', async () => {
    setup();
    await pushSnapshot([makeDashboard(TWO_WIDGETS())]);
    await settleDock();

    act(() => {
      getDashboard().addWidget('clock');
    });
    act(() => {
      getDashboard().addWidget('clock');
    });

    await waitFor(() => {
      expect(getDashboard().activeDashboard?.widgets.length).toBe(4);
    });
    const [first, second] =
      getDashboard().activeDashboard?.widgets.filter(
        (w) => w.type === 'clock'
      ) ?? [];
    const centerX = first.x + first.w / 2;
    expect(Math.abs(centerX - window.innerWidth / 2)).toBeLessThan(2);
    expect(rectsOverlap(first, second)).toBe(false);
  });

  it('pulls an explicit position that would open off screen back into view', async () => {
    setup();
    await pushSnapshot([makeDashboard(TWO_WIDGETS())]);
    await settleDock();

    act(() => {
      getDashboard().addWidget('clock', { x: window.innerWidth - 50, y: 200 });
    });

    await waitFor(() => {
      expect(getDashboard().activeDashboard?.widgets.length).toBe(3);
    });
    const added = getDashboard().activeDashboard?.widgets.find(
      (w) => w.type === 'clock'
    );
    expect((added?.x ?? -1) + (added?.w ?? 0)).toBeLessThanOrEqual(
      window.innerWidth
    );
    expect(added?.x ?? -1).toBeGreaterThanOrEqual(0);
  });

  it('keeps an explicit position', async () => {
    setup();
    await pushSnapshot([makeDashboard(TWO_WIDGETS())]);
    await settleDock();

    act(() => {
      getDashboard().addWidget('clock', { x: 300, y: 200 });
    });

    await waitFor(() => {
      expect(getDashboard().activeDashboard?.widgets.length).toBe(3);
    });
    const added = getDashboard().activeDashboard?.widgets.find(
      (w) => w.type === 'clock'
    );
    expect(added).toMatchObject({ x: 300, y: 200 });
  });
});

describe('correctness — tool-visibility state + persistence', () => {
  const dockHasClock = (items: DockItem[]): boolean =>
    items.some((i) => i.type === 'tool' && i.toolType === 'clock');

  it('toggleToolVisibility flips state and writes both localStorage keys', async () => {
    setup();
    await pushSnapshot([makeDashboard(TWO_WIDGETS())]);

    const visibleBefore = getToolVis().visibleTools.includes('clock');

    act(() => {
      getToolVis().toggleToolVisibility('clock');
    });

    await waitFor(() => {
      expect(getToolVis().visibleTools.includes('clock')).toBe(!visibleBefore);
    });

    expect(dockHasClock(getToolVis().dockItems)).toBe(!visibleBefore);

    const visibleRaw = localStorage.getItem('classroom_visible_tools');
    const dockRaw = localStorage.getItem('classroom_dock_items');
    expect(visibleRaw).not.toBeNull();
    expect(dockRaw).not.toBeNull();
    expect(
      (JSON.parse(visibleRaw as string) as string[]).includes('clock')
    ).toBe(!visibleBefore);
    expect(dockHasClock(JSON.parse(dockRaw as string) as DockItem[])).toBe(
      !visibleBefore
    );

    act(() => {
      getToolVis().toggleToolVisibility('clock');
    });
    await waitFor(() => {
      expect(getToolVis().visibleTools.includes('clock')).toBe(visibleBefore);
    });
    expect(
      (
        JSON.parse(
          localStorage.getItem('classroom_visible_tools') as string
        ) as string[]
      ).includes('clock')
    ).toBe(visibleBefore);
  });

  it('reorderDockItems sets state and persists classroom_dock_items', async () => {
    setup();
    await pushSnapshot([makeDashboard(TWO_WIDGETS())]);

    const reordered: DockItem[] = [
      { type: 'tool', toolType: 'text' },
      { type: 'tool', toolType: 'clock' },
    ];
    act(() => {
      getToolVis().reorderDockItems(reordered);
    });

    await waitFor(() => {
      expect(getToolVis().dockItems).toEqual(reordered);
    });
    expect(
      JSON.parse(localStorage.getItem('classroom_dock_items') as string)
    ).toEqual(reordered);
  });

  it('reorderLibrary sets state and persists spartboard_library_order', async () => {
    setup();
    await pushSnapshot([makeDashboard(TWO_WIDGETS())]);

    const order: WidgetType[] = ['text', 'clock', 'poll'];
    act(() => {
      getToolVis().reorderLibrary(order);
    });

    await waitFor(() => {
      expect(getToolVis().libraryOrder).toEqual(order);
    });
    expect(
      JSON.parse(localStorage.getItem('spartboard_library_order') as string)
    ).toEqual(order);
  });
});

describe('useToolVisibility provider guard', () => {
  it('throws a clear error when used outside DashboardProvider', () => {
    const ThrowProbe: React.FC = () => {
      useToolVisibility();
      return null;
    };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<ThrowProbe />)).toThrow(
      'useToolVisibility must be used within DashboardProvider'
    );
  });
});
