import React, { useEffect } from 'react';
import { render, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DashboardProvider } from '@/context/DashboardContext';
import { useDashboard } from '@/context/useDashboard';
import { Dashboard, WidgetData, WidgetType } from '@/types';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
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
    remoteControlEnabled: true,
    profileLoaded: true,
  }),
}));

type SnapshotCb = (dashboards: Dashboard[], hasPendingWrites: boolean) => void;
let capturedSnapshotCb: SnapshotCb | null = null;

vi.mock('@/hooks/useFirestore', () => ({
  useFirestore: () => ({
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
    setActiveRoster: vi.fn(),
    activeRosterId: null,
  }),
}));

vi.mock('@/hooks/useRosters', () => ({
  useRosters: () => ({
    rosters: [],
    activeRosterId: null,
    addRoster: vi.fn(),
    updateRoster: vi.fn(),
    deleteRoster: vi.fn(),
    setActiveRoster: vi.fn(),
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

// ---------------------------------------------------------------------------
// Test consumer
// ---------------------------------------------------------------------------

interface ContextSnapshot {
  dashboards: Dashboard[];
  activeDashboard: Dashboard | null;
  removeWidget: (id: string) => void;
  removeWidgets: (ids: string[]) => void;
  addWidget: (type: WidgetType) => void;
  undoWidgets: () => void;
  redoWidgets: () => void;
}

const TestConsumer: React.FC<{
  stateRef: { current: ContextSnapshot | null };
}> = ({ stateRef }) => {
  const ctx = useDashboard();
  useEffect(() => {
    stateRef.current = {
      dashboards: ctx.dashboards,
      activeDashboard: ctx.activeDashboard,
      removeWidget: ctx.removeWidget,
      removeWidgets: ctx.removeWidgets,
      addWidget: ctx.addWidget,
      undoWidgets: ctx.undoWidgets,
      redoWidgets: ctx.redoWidgets,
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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeWidget(
  id: string,
  groupId?: string,
  config?: WidgetData['config'],
  type: WidgetData['type'] = 'text'
): WidgetData {
  return {
    id,
    type,
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    z: 1,
    flipped: false,
    groupId,
    config: config ?? { text: 'test' },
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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('DashboardContext removeWidgets regression tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedSnapshotCb = null;
  });

  it('removes non-grouped widgets correctly', async () => {
    const stateRef = setup();
    const w1 = makeWidget('w1');
    const w2 = makeWidget('w2');
    await pushSnapshot([makeDashboard([w1, w2])]);

    act(() => {
      stateRef.current?.removeWidgets(['w1']);
    });

    await waitFor(() => {
      const widgets = stateRef.current?.activeDashboard?.widgets;
      expect(widgets?.length).toBe(1);
      expect(widgets?.[0].id).toBe('w2');
    });
  });

  it('announces a removed widget id', async () => {
    const stateRef = setup();
    await pushSnapshot([makeDashboard([makeWidget('w1'), makeWidget('w2')])]);
    const heard: string[] = [];
    const onRemoved = (e: Event) =>
      heard.push((e as CustomEvent<{ id: string }>).detail.id);
    window.addEventListener('spart-widget-removed', onRemoved);
    act(() => {
      stateRef.current?.removeWidget('w1');
      stateRef.current?.removeWidgets(['w2']);
    });
    window.removeEventListener('spart-widget-removed', onRemoved);
    expect(heard).toEqual(['w1', 'w2']);
  });

  it('announces a widget whose add is undone, and not one an undo restores', async () => {
    const stateRef = setup();
    await pushSnapshot([makeDashboard([makeWidget('w1')])]);
    const heard: string[] = [];
    const onRemoved = (e: Event) =>
      heard.push((e as CustomEvent<{ id: string }>).detail.id);
    window.addEventListener('spart-widget-removed', onRemoved);
    act(() => {
      stateRef.current?.addWidget('clock');
    });
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.widgets.length).toBe(2)
    );
    const added = stateRef.current?.activeDashboard?.widgets[1].id;
    act(() => {
      stateRef.current?.undoWidgets();
    });
    await waitFor(() =>
      expect(stateRef.current?.activeDashboard?.widgets.length).toBe(1)
    );
    act(() => {
      stateRef.current?.redoWidgets();
    });
    window.removeEventListener('spart-widget-removed', onRemoved);
    expect(heard).toEqual([added]);
  });

  it('dissolves a group when only one member remains', async () => {
    const stateRef = setup();
    const w1 = makeWidget('w1', 'group-1');
    const w2 = makeWidget('w2', 'group-1');
    await pushSnapshot([makeDashboard([w1, w2])]);

    act(() => {
      stateRef.current?.removeWidgets(['w1']);
    });

    await waitFor(() => {
      const widgets = stateRef.current?.activeDashboard?.widgets;
      expect(widgets?.length).toBe(1);
      expect(widgets?.[0].id).toBe('w2');
      expect(widgets?.[0].groupId).toBeUndefined(); // Dissolved
    });
  });

  it('preserves a group when more than one member remains', async () => {
    const stateRef = setup();
    const w1 = makeWidget('w1', 'group-1');
    const w2 = makeWidget('w2', 'group-1');
    const w3 = makeWidget('w3', 'group-1');
    await pushSnapshot([makeDashboard([w1, w2, w3])]);

    act(() => {
      stateRef.current?.removeWidgets(['w1']);
    });

    await waitFor(() => {
      const widgets = stateRef.current?.activeDashboard?.widgets;
      expect(widgets?.length).toBe(2);
      expect(widgets?.every((w) => w.groupId === 'group-1')).toBe(true);
    });
  });

  it('handles multiple groups and mixed removal', async () => {
    const stateRef = setup();
    // Group A: 2 members -> will dissolve if 1 removed
    const wA1 = makeWidget('wA1', 'group-A');
    const wA2 = makeWidget('wA2', 'group-A');
    // Group B: 3 members -> will preserve if 1 removed
    const wB1 = makeWidget('wB1', 'group-B');
    const wB2 = makeWidget('wB2', 'group-B');
    const wB3 = makeWidget('wB3', 'group-B');
    // No group
    const wC1 = makeWidget('wC1');

    await pushSnapshot([makeDashboard([wA1, wA2, wB1, wB2, wB3, wC1])]);

    act(() => {
      stateRef.current?.removeWidgets(['wA1', 'wB1', 'wC1']);
    });

    await waitFor(() => {
      const widgets = stateRef.current?.activeDashboard?.widgets;
      expect(widgets?.length).toBe(3);

      const resA2 = widgets?.find((w) => w.id === 'wA2');
      const resB2 = widgets?.find((w) => w.id === 'wB2');
      const resB3 = widgets?.find((w) => w.id === 'wB3');

      expect(resA2?.groupId).toBeUndefined(); // Dissolved
      expect(resB2?.groupId).toBe('group-B'); // Preserved
      expect(resB3?.groupId).toBe('group-B'); // Preserved
    });
  });

  it('handles dissolving multiple groups at once', async () => {
    const stateRef = setup();
    const wA1 = makeWidget('wA1', 'group-A');
    const wA2 = makeWidget('wA2', 'group-A');
    const wB1 = makeWidget('wB1', 'group-B');
    const wB2 = makeWidget('wB2', 'group-B');

    await pushSnapshot([makeDashboard([wA1, wA2, wB1, wB2])]);

    act(() => {
      stateRef.current?.removeWidgets(['wA1', 'wB1']);
    });

    await waitFor(() => {
      const widgets = stateRef.current?.activeDashboard?.widgets;
      expect(widgets?.length).toBe(2);
      expect(widgets?.every((w) => w.groupId === undefined)).toBe(true);
    });
  });

  it('does nothing when ids array is empty', async () => {
    const stateRef = setup();
    const w1 = makeWidget('w1');
    await pushSnapshot([makeDashboard([w1])]);

    act(() => {
      stateRef.current?.removeWidgets([]);
    });

    await waitFor(() => {
      const widgets = stateRef.current?.activeDashboard?.widgets;
      expect(widgets?.length).toBe(1);
    });
  });

  // Regression: closing a pyramid used to strand its blooms-detail companion
  // (config.parentWidgetId pointing back at the removed widget) on the board
  // forever. removeWidget now cascades to companions instead of relying on
  // the companion to self-detect its own orphaning.
  it('removeWidget cascades to a companion widget whose parentWidgetId points at it', async () => {
    const stateRef = setup();
    const pyramid = makeWidget('pyramid-1');
    const detail = makeWidget(
      'detail-1',
      undefined,
      { parentWidgetId: 'pyramid-1' },
      'blooms-detail'
    );
    await pushSnapshot([makeDashboard([pyramid, detail])]);

    act(() => {
      stateRef.current?.removeWidget('pyramid-1');
    });

    await waitFor(() => {
      const widgets = stateRef.current?.activeDashboard?.widgets;
      expect(widgets?.length).toBe(0);
    });
  });

  it('removeWidget does not touch an unrelated widget with no matching parentWidgetId', async () => {
    const stateRef = setup();
    const pyramid = makeWidget('pyramid-1');
    const unrelated = makeWidget(
      'other-1',
      undefined,
      {
        parentWidgetId: 'some-other-widget',
      },
      'blooms-detail'
    );
    await pushSnapshot([makeDashboard([pyramid, unrelated])]);

    act(() => {
      stateRef.current?.removeWidget('pyramid-1');
    });

    await waitFor(() => {
      const widgets = stateRef.current?.activeDashboard?.widgets;
      expect(widgets?.length).toBe(1);
      expect(widgets?.[0].id).toBe('other-1');
    });
  });

  // Regression: the cascade is scoped to blooms-detail specifically — a
  // different widget type independently using a `parentWidgetId` config key
  // for an unrelated purpose must never be silently cascade-deleted.
  it('removeWidget does not cascade-delete a non-blooms-detail widget even with a matching parentWidgetId', async () => {
    const stateRef = setup();
    const pyramid = makeWidget('pyramid-1');
    const lookalike = makeWidget('other-1', undefined, {
      parentWidgetId: 'pyramid-1',
    });
    await pushSnapshot([makeDashboard([pyramid, lookalike])]);

    act(() => {
      stateRef.current?.removeWidget('pyramid-1');
    });

    await waitFor(() => {
      const widgets = stateRef.current?.activeDashboard?.widgets;
      expect(widgets?.length).toBe(1);
      expect(widgets?.[0].id).toBe('other-1');
    });
  });

  it('removeWidgets (multi-select) also cascades to a companion widget', async () => {
    const stateRef = setup();
    const pyramid = makeWidget('pyramid-1');
    const detail = makeWidget(
      'detail-1',
      undefined,
      { parentWidgetId: 'pyramid-1' },
      'blooms-detail'
    );
    const other = makeWidget('other-1');
    await pushSnapshot([makeDashboard([pyramid, detail, other])]);

    act(() => {
      stateRef.current?.removeWidgets(['pyramid-1']);
    });

    await waitFor(() => {
      const widgets = stateRef.current?.activeDashboard?.widgets;
      expect(widgets?.length).toBe(1);
      expect(widgets?.[0].id).toBe('other-1');
    });
  });
});
