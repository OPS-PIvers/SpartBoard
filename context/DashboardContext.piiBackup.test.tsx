import React, { useEffect } from 'react';
import { render, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { updateDoc, writeBatch } from 'firebase/firestore';
import { BoardSaveError } from '@/utils/boardSaveError';
import { DashboardProvider } from './DashboardContext';
import { useDashboard } from './useDashboard';
import {
  Dashboard,
  Toast,
  WidgetConfig,
  WidgetData,
  WidgetType,
} from '@/types';
import {
  getCentralDayKey,
  submittedMarker,
} from '@/components/widgets/LunchCount/redesign/lunchCountFormat';

// ---------------------------------------------------------------------------
// Mocks (mirrors DashboardContext.immediate.test.tsx)
// ---------------------------------------------------------------------------

// Admin user: exercises the path where the non-admin "full dashboard export"
// backup never runs, so the PII-supplement backup is the ONLY thing standing
// between an admin's roster data and permanent loss.
const authMock = {
  user: {
    uid: 'test-admin',
    displayName: 'Test Admin',
    email: 'admin@example.com',
  },
  isAdmin: true,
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

const uploadFileMock = vi
  .fn()
  .mockResolvedValue({ id: 'pii-file-1', name: 'dash-2-pii.json' });
const updateFileContentMock = vi.fn().mockResolvedValue(undefined);
const exportDashboardMock = vi.fn().mockResolvedValue('drive-file-id');
const listFilesMock = vi.fn().mockResolvedValue([]);
const downloadFileMock = vi.fn();

const driveMock = {
  driveService: {
    uploadFile: uploadFileMock,
    updateFileContent: updateFileContentMock,
    exportDashboard: exportDashboardMock,
    listFiles: listFilesMock,
    downloadFile: downloadFileMock,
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
  loadSharedDashboard: vi.fn().mockResolvedValue(null),
  rosters: [],
  addRoster: vi.fn(),
  updateRoster: vi.fn(),
  deleteRoster: vi.fn(),
  setActiveRoster: vi.fn(),
  activeRosterId: null,
};

vi.mock('@/hooks/useFirestore', () => ({
  useFirestore: () => firestoreMock,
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
  loading: boolean;
  reorderDashboards: (ids: string[]) => Promise<void>;
  updateWidgetConfigsAcrossBoards: (
    type: WidgetType,
    transform: (config: WidgetConfig) => WidgetConfig | null
  ) => Promise<void>;
  updateWidget: (id: string, updates: Partial<WidgetData>) => void;
  renameDashboard: (id: string, name: string) => Promise<void>;
  toasts: Toast[];
  saveRetrying: boolean;
  readWidgetPii?: (
    widgetId: string,
    boardId: string
  ) => Promise<Record<string, unknown> | null>;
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
      reorderDashboards: ctx.reorderDashboards,
      updateWidgetConfigsAcrossBoards: ctx.updateWidgetConfigsAcrossBoards,
      updateWidget: ctx.updateWidget,
      renameDashboard: ctx.renameDashboard,
      toasts: ctx.toasts,
      saveRetrying: ctx.saveRetrying,
      readWidgetPii: ctx.readWidgetPii,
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

function makePiiWidget(id: string): WidgetData {
  return {
    id,
    type: 'seating-chart',
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    z: 1,
    flipped: false,
    // `names` is a roster PII field (see utils/dashboardPII.ts PII_WIDGET_FIELDS).
    config: { names: 'Alice\nBob' },
  };
}

const bumpSeatCount = (config: WidgetConfig): WidgetConfig => ({
  ...config,
  seatCount: 30,
});

function makeDashboard(id: string, widgets: WidgetData[]): Dashboard {
  return {
    id,
    name: `Board ${id}`,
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

describe('DashboardContext plural saveDashboards PII backup', () => {
  beforeEach(() => {
    capturedSnapshotCb = null;
    saveDashboardMock.mockClear();
    saveDashboardsMock.mockClear();
    uploadFileMock.mockClear();
    updateFileContentMock.mockClear();
    exportDashboardMock.mockClear();
    listFilesMock.mockClear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('backs up an admin board containing PII to Drive before a plural save scrubs it from Firestore', async () => {
    const stateRef = setup();
    const dash1 = makeDashboard('dash-1', []);
    const dash2 = makeDashboard('dash-2', [makePiiWidget('w-pii')]);
    await settleSnapshot(stateRef, [dash1, dash2]);
    saveDashboardsMock.mockClear();
    uploadFileMock.mockClear();

    await act(async () => {
      await stateRef.current?.updateWidgetConfigsAcrossBoards(
        'seating-chart',
        bumpSeatCount
      );
    });

    // The admin path never calls exportDashboard (that's non-admin only) —
    // the PII-supplement Drive upload must be the backup for admins.
    expect(exportDashboardMock).not.toHaveBeenCalled();
    expect(uploadFileMock).toHaveBeenCalledTimes(1);
    expect(uploadFileMock).toHaveBeenCalledWith(
      expect.any(Blob),
      'dash-2-pii.json',
      'Data/Dashboards'
    );

    // Firestore only ever receives the scrubbed dashboards.
    expect(saveDashboardsMock).toHaveBeenCalledTimes(1);
    const savedDashboards = saveDashboardsMock.mock.calls[0][0] as Dashboard[];
    const savedDash2 = savedDashboards.find((d) => d.id === 'dash-2');
    expect(
      (savedDash2?.widgets[0].config as Record<string, unknown>).names
    ).toBeUndefined();

    // The Drive backup must happen BEFORE the Firestore write, not after —
    // otherwise a crash/reload between the two steps would still lose PII.
    const uploadOrder = uploadFileMock.mock.invocationCallOrder[0];
    const firestoreOrder = saveDashboardsMock.mock.invocationCallOrder[0];
    expect(uploadOrder).toBeLessThan(firestoreOrder);
  });
});

describe('DashboardContext PII backup with no live Drive connection', () => {
  const realDriveService = driveMock.driveService;

  beforeEach(() => {
    capturedSnapshotCb = null;
    saveDashboardMock.mockClear();
    saveDashboardsMock.mockClear();
    uploadFileMock.mockClear();
    updateFileContentMock.mockClear();
    exportDashboardMock.mockClear();
    listFilesMock.mockClear();
    vi.useFakeTimers();
    // Simulates a teacher whose Google access token expired mid-session —
    // useGoogleDrive returns a null driveService until the token refreshes.
    driveMock.driveService = null as unknown as typeof realDriveService;
  });

  afterEach(() => {
    driveMock.driveService = realDriveService;
    vi.useRealTimers();
  });

  it('never writes scrubbed PII to Firestore when there is no Drive connection to back it up to', async () => {
    const stateRef = setup();
    const dash1 = makeDashboard('dash-1', []);
    const dash2 = makeDashboard('dash-2', [makePiiWidget('w-pii')]);
    await settleSnapshot(stateRef, [dash1, dash2]);
    saveDashboardsMock.mockClear();

    await act(async () => {
      await stateRef.current?.updateWidgetConfigsAcrossBoards(
        'seating-chart',
        bumpSeatCount
      );
    });

    // No Drive backup was possible, so the PII-bearing board must never be
    // handed to Firestore in scrubbed form — that would permanently lose the
    // roster names (no Drive copy exists, and Firestore only holds the
    // scrubbed version).
    expect(uploadFileMock).not.toHaveBeenCalled();
    expect(saveDashboardsMock).not.toHaveBeenCalled();

    // The save must fail loudly (matching the existing Drive-upload-failure
    // path) rather than silently succeeding with data loss.
    const errorToasts =
      stateRef.current?.toasts.filter((t) => t.type === 'error') ?? [];
    expect(
      errorToasts.some((t) =>
        t.message.includes('syncing it to other boards failed')
      )
    ).toBe(true);

    // The abort routes through `authError`, so the teacher also gets the
    // actionable "Reconnect" toast rather than only a generic sync failure.
    const reconnectToast = errorToasts.find((t) =>
      t.message.includes('Google Drive connection expired')
    );
    expect(reconnectToast?.action?.label).toBe('Reconnect');

    // The in-memory dashboard still has its PII field, ready to be backed up
    // and saved successfully once the Drive connection is restored.
    const liveDash2 = stateRef.current?.dashboards.find(
      (d) => d.id === 'dash-2'
    );
    expect(
      (liveDash2?.widgets[0].config as Record<string, unknown>).names
    ).toBe('Alice\nBob');
  });
});

type MockBatch = {
  update: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
  commit: ReturnType<typeof vi.fn>;
};

const mockNextBatch = (commit: () => Promise<void>): MockBatch => {
  const batch: MockBatch = {
    update: vi.fn(),
    delete: vi.fn(),
    set: vi.fn(),
    commit: vi.fn(commit),
  };
  vi.mocked(writeBatch).mockReturnValueOnce(
    batch as unknown as ReturnType<typeof writeBatch>
  );
  return batch;
};

describe('DashboardContext reorderDashboards', () => {
  beforeEach(() => {
    capturedSnapshotCb = null;
    saveDashboardMock.mockClear();
    saveDashboardsMock.mockClear();
    uploadFileMock.mockClear();
    updateFileContentMock.mockClear();
    exportDashboardMock.mockClear();
    listFilesMock.mockClear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes only order + updatedAt, never the board document', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      { ...makeDashboard('dash-1', []), order: 0 },
      { ...makeDashboard('dash-2', [makePiiWidget('w-pii')]), order: 1 },
    ]);
    const batch = mockNextBatch(() => Promise.resolve());

    await act(async () => {
      await stateRef.current?.reorderDashboards(['dash-2', 'dash-1']);
    });

    expect(saveDashboardsMock).not.toHaveBeenCalled();
    expect(uploadFileMock).not.toHaveBeenCalled();
    expect(batch.update).toHaveBeenCalledTimes(2);
    for (const call of batch.update.mock.calls) {
      expect(Object.keys(call[1] as object).sort()).toEqual([
        'order',
        'updatedAt',
      ]);
    }
    expect(stateRef.current?.dashboards.map((d) => d.id)).toEqual([
      'dash-2',
      'dash-1',
    ]);
  });

  it('re-sequences a subset inside the slots it already holds', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      { ...makeDashboard('a', []), order: 0 },
      { ...makeDashboard('b', []), order: 1 },
      { ...makeDashboard('c', []), order: 2 },
      { ...makeDashboard('d', []), order: 3 },
    ]);
    const batch = mockNextBatch(() => Promise.resolve());

    await act(async () => {
      await stateRef.current?.reorderDashboards(['d', 'b']);
    });

    expect(stateRef.current?.dashboards.map((d) => d.id)).toEqual([
      'a',
      'd',
      'c',
      'b',
    ]);
    // Boards outside the subset keep their order, so only the two swapped docs are written.
    expect(batch.update).toHaveBeenCalledTimes(2);
  });

  it('reverts the local order and toasts an error when the Firestore save fails', async () => {
    const stateRef = setup();
    const dash1 = { ...makeDashboard('dash-1', []), order: 0 };
    const dash2 = { ...makeDashboard('dash-2', []), order: 1 };
    await settleSnapshot(stateRef, [dash1, dash2]);
    const orderBefore = stateRef.current?.dashboards.map((d) => d.id);
    mockNextBatch(() => Promise.reject(new Error('offline')));

    await act(async () => {
      await stateRef.current?.reorderDashboards(['dash-2', 'dash-1']);
    });

    expect(stateRef.current?.dashboards.map((d) => d.id)).toEqual(orderBefore);
    const errorToast = stateRef.current?.toasts.find((t) => t.type === 'error');
    expect(errorToast?.message).toContain('Failed to save');
  });

  it('does not clobber a dashboard added by a concurrent snapshot while the save is in flight', async () => {
    const stateRef = setup();
    const dash1 = { ...makeDashboard('dash-1', []), order: 0 };
    const dash2 = { ...makeDashboard('dash-2', []), order: 1 };
    await settleSnapshot(stateRef, [dash1, dash2]);

    let rejectSave: (err: Error) => void = () => undefined;
    mockNextBatch(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectSave = reject;
        })
    );

    const reorderPromise = act(async () => {
      await stateRef.current?.reorderDashboards(['dash-2', 'dash-1']);
    });

    const dash3 = { ...makeDashboard('dash-3', []), order: 2 };
    await pushSnapshot([dash1, dash2, dash3]);

    rejectSave(new Error('offline'));
    await reorderPromise;

    expect(stateRef.current?.dashboards.map((d) => d.id)).toContain('dash-3');
  });
});

function makeMaterialsWidget(id: string, selectedItems: string[]): WidgetData {
  return {
    id,
    type: 'materials',
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    z: 1,
    flipped: false,
    config: { selectedItems, activeItems: [] },
  };
}

describe('DashboardContext updateWidgetConfigsAcrossBoards rollback', () => {
  beforeEach(() => {
    capturedSnapshotCb = null;
    saveDashboardMock.mockClear();
    saveDashboardsMock.mockClear();
    uploadFileMock.mockClear();
    updateFileContentMock.mockClear();
    exportDashboardMock.mockClear();
    listFilesMock.mockClear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reverts the optimistic config update on other boards, but not the active board, and toasts when the save fails', async () => {
    const stateRef = setup();
    // dash-1 becomes the active board (first loaded) and rides the normal
    // autosave, not this call's saveDashboards batch — its own optimistic
    // update must survive even though the other boards' save fails.
    const dashActive = makeDashboard('dash-1', [
      makeMaterialsWidget('w1', ['m1']),
    ]);
    const dash2 = makeDashboard('dash-2', [makeMaterialsWidget('w2', ['m1'])]);
    const dash3 = makeDashboard('dash-3', [makeMaterialsWidget('w3', ['m1'])]);
    await settleSnapshot(stateRef, [dashActive, dash2, dash3]);
    saveDashboardsMock.mockRejectedValueOnce(new Error('offline'));

    await act(async () => {
      await stateRef.current?.updateWidgetConfigsAcrossBoards(
        'materials',
        (config) => {
          const materialsConfig = config as unknown as {
            selectedItems: string[];
            activeItems: string[];
          };
          if (!materialsConfig.selectedItems.includes('m1')) return null;
          return {
            ...materialsConfig,
            selectedItems: materialsConfig.selectedItems.filter(
              (id) => id !== 'm1'
            ),
          };
        }
      );
    });

    // Without a revert, the teacher's own UI would show "m1" as already
    // removed from dash-2/dash-3 even though nothing was ever persisted.
    const reverted2 = stateRef.current?.dashboards
      .find((d) => d.id === 'dash-2')
      ?.widgets.find((w) => w.id === 'w2')?.config as unknown as {
      selectedItems: string[];
    };
    const reverted3 = stateRef.current?.dashboards
      .find((d) => d.id === 'dash-3')
      ?.widgets.find((w) => w.id === 'w3')?.config as unknown as {
      selectedItems: string[];
    };
    expect(reverted2.selectedItems).toEqual(['m1']);
    expect(reverted3.selectedItems).toEqual(['m1']);

    // The active board's update was never part of the failed save — it must
    // NOT be reverted, or a local, already-independently-persisted change
    // would visibly snap back in the UI for an unrelated failure.
    const activeConfig = stateRef.current?.dashboards
      .find((d) => d.id === 'dash-1')
      ?.widgets.find((w) => w.id === 'w1')?.config as unknown as {
      selectedItems: string[];
    };
    expect(activeConfig.selectedItems).toEqual([]);

    const errorToast = stateRef.current?.toasts.find((t) => t.type === 'error');
    expect(errorToast?.message).toContain('syncing it to other boards failed');
  });

  it('keeps the change on boards that saved when only some boards fail', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard('dash-1', [makeMaterialsWidget('w1', ['m1'])]),
      makeDashboard('dash-2', [makeMaterialsWidget('w2', ['m1'])]),
      makeDashboard('dash-3', [makeMaterialsWidget('w3', ['m1'])]),
    ]);
    saveDashboardsMock.mockRejectedValueOnce(
      new BoardSaveError(new Error('too big'), ['dash-3'])
    );

    await act(async () => {
      await stateRef.current?.updateWidgetConfigsAcrossBoards(
        'materials',
        (config) => ({ ...config, selectedItems: [] })
      );
    });

    const itemsOn = (boardId: string, widgetId: string) =>
      (
        stateRef.current?.dashboards
          .find((d) => d.id === boardId)
          ?.widgets.find((w) => w.id === widgetId)?.config as unknown as {
          selectedItems: string[];
        }
      ).selectedItems;
    expect(itemsOn('dash-2', 'w2')).toEqual([]);
    expect(itemsOn('dash-3', 'w3')).toEqual(['m1']);
  });
});

describe('DashboardContext save baseline PII scrub', () => {
  beforeEach(() => {
    capturedSnapshotCb = null;
    saveDashboardMock.mockClear();
    saveDashboardsMock.mockClear();
    uploadFileMock.mockClear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('strips PII from the baseline it hands the save transaction', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard('dash-1', [makePiiWidget('w-pii')]),
    ]);
    saveDashboardMock.mockClear();

    act(() => {
      stateRef.current?.updateWidget('w-pii', {
        config: { seatCount: 24 },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });

    expect(saveDashboardMock).toHaveBeenCalled();
    const baseline = saveDashboardMock.mock.calls.at(-1)?.[1] as
      { widgets: WidgetData[] } | undefined;
    expect(baseline).toBeDefined();
    const baselineConfig = baseline?.widgets[0].config as Record<
      string,
      unknown
    >;
    // The saved document is scrubbed; a baseline still carrying `names` would
    // make this widget read as locally changed on every save.
    expect(baselineConfig.names).toBeUndefined();
  });

  it('re-baselines board fields the snapshot merge accepted from the server', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      { ...makeDashboard('dash-1', [makePiiWidget('w-pii')]), isPinned: false },
    ]);

    // Local widget drift sends the next snapshot down the conflict-merge
    // branch, which takes every board-level field straight from the server.
    act(() => {
      stateRef.current?.updateWidget('w-pii', {
        config: { seatCount: 24 },
      });
    });

    // Another device pins the board with a targeted updateDoc.
    await pushSnapshot([
      {
        ...makeDashboard('dash-1', [makePiiWidget('w-pii')]),
        isPinned: true,
        updatedAt: 2000,
      },
    ]);
    expect(stateRef.current?.activeDashboard?.isPinned).toBe(true);

    saveDashboardMock.mockClear();
    act(() => {
      stateRef.current?.updateWidget('w-pii', {
        config: { seatCount: 25 },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });

    const baseline = saveDashboardMock.mock.calls.at(-1)?.[1] as
      { dashboardFields: Record<string, string> } | undefined;
    // A baseline still reading "false" would make the accepted pin look like a
    // local edit and clobber a newer server value on the next save.
    expect(baseline?.dashboardFields.isPinned).toBe('true');
  });
});

function makeTextWidget(id: string, text: string): WidgetData {
  return {
    id,
    type: 'text',
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    z: 1,
    flipped: false,
    config: { content: text },
  };
}

const configOf = (d: Dashboard | null | undefined, widgetId: string) =>
  (d?.widgets.find((w) => w.id === widgetId)?.config ?? {}) as Record<
    string,
    unknown
  >;

describe('DashboardContext transaction self-echo', () => {
  beforeEach(() => {
    capturedSnapshotCb = null;
    saveDashboardMock.mockClear();
    saveDashboardsMock.mockClear();
    uploadFileMock.mockClear();
    updateFileContentMock.mockClear();
    exportDashboardMock.mockClear();
    listFilesMock.mockClear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps roster names and the Drive supplement when its own transaction write echoes back', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard('dash-1', [
        makePiiWidget('w-pii'),
        makeTextWidget('w-text', 'v0'),
      ]),
    ]);

    // Edit an unrelated widget so the autosave fires without touching the roster.
    saveDashboardMock.mockResolvedValueOnce(4242);
    act(() => {
      stateRef.current?.updateWidget('w-text', {
        config: { content: 'v1' },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });

    // Firestore only ever receives the scrubbed board.
    const scrubbed = saveDashboardMock.mock.calls.at(-1)?.[0] as Dashboard;
    expect(configOf(scrubbed, 'w-pii').names).toBeUndefined();

    // A transaction commit bypasses the local mutation queue, so it comes back
    // as a real snapshot (hasPendingWrites false), not a suppressed local echo.
    // It also carries an edit the transaction folded in from another device.
    await pushSnapshot([
      {
        ...scrubbed,
        updatedAt: 4242,
        widgets: scrubbed.widgets.map((w) =>
          w.id === 'w-text'
            ? {
                ...w,
                config: {
                  content: 'from-other-device',
                },
              }
            : w
        ),
      },
    ]);

    const live = stateRef.current?.activeDashboard;
    // The roster must survive — Firestore holds only the scrubbed config.
    expect(configOf(live, 'w-pii').names).toBe('Alice\nBob');
    // ...and the echo must not be dropped wholesale, or the edit the
    // transaction merged in from another device would be lost.
    expect(configOf(live, 'w-text').content).toBe('from-other-device');

    // The next save must still find PII to back up — writing `{}` over the
    // supplement is what made the loss permanent.
    updateFileContentMock.mockClear();
    uploadFileMock.mockClear();
    act(() => {
      stateRef.current?.updateWidget('w-text', {
        config: { content: 'v2' },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });

    const blobs = [
      ...updateFileContentMock.mock.calls.map((c) => c[1] as Blob),
      ...uploadFileMock.mock.calls.map((c) => c[0] as Blob),
    ];
    // The roster didn't change, so Drive is left as it is; any write must still carry it.
    // An empty supplement serializes to the two bytes of `{}`. (jsdom Blob has no `.text()`.)
    for (const blob of blobs) expect(blob.size).toBeGreaterThan(2);
    expect(configOf(stateRef.current?.activeDashboard, 'w-pii').names).toBe(
      'Alice\nBob'
    );
  });
});

describe('DashboardContext renameDashboard', () => {
  beforeEach(() => {
    capturedSnapshotCb = null;
    saveDashboardMock.mockClear();
    saveDashboardsMock.mockClear();
    uploadFileMock.mockClear();
    vi.mocked(updateDoc).mockClear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes only the name, not the whole board', async () => {
    const stateRef = setup();
    // dash-1 becomes active; dash-2 is the one being renamed, and this device
    // has no save baseline for it — a full-document write would push a stale
    // widget array over whatever is actually stored.
    await settleSnapshot(stateRef, [
      makeDashboard('dash-1', []),
      makeDashboard('dash-2', [makePiiWidget('w-pii')]),
    ]);
    saveDashboardMock.mockClear();
    vi.mocked(updateDoc).mockClear();

    await act(async () => {
      await stateRef.current?.renameDashboard('dash-2', 'Period 3');
    });

    expect(saveDashboardMock).not.toHaveBeenCalled();
    const call = vi
      .mocked(updateDoc)
      .mock.calls.find((c) =>
        (c[0] as unknown as { __path?: string }).__path?.endsWith('dash-2')
      );
    expect(call).toBeDefined();
    const patch = (call?.[1] ?? {}) as Record<string, unknown>;
    expect(Object.keys(patch).sort()).toEqual(['name', 'updatedAt']);
    expect(
      stateRef.current?.dashboards.find((d) => d.id === 'dash-2')?.name
    ).toBe('Period 3');
  });
});

describe('DashboardContext save baseline vs concurrent snapshot', () => {
  beforeEach(() => {
    capturedSnapshotCb = null;
    saveDashboardMock.mockClear();
    saveDashboardsMock.mockClear();
    uploadFileMock.mockClear();
    updateFileContentMock.mockClear();
    listFilesMock.mockResolvedValue([]);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps a baseline the mid-flight snapshot advanced instead of regressing it', async () => {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard('dash-1', [
        { ...makeTextWidget('w-local', 'l0'), version: 1 },
        { ...makeTextWidget('w-remote', 'r0'), version: 1 },
      ]),
    ]);

    // Hold the autosave in flight so a snapshot can land mid-write.
    let resolveSave: (updatedAt: number) => void = () => undefined;
    saveDashboardMock.mockReturnValueOnce(
      new Promise<number>((resolve) => {
        resolveSave = resolve;
      })
    );
    act(() => {
      stateRef.current?.updateWidget('w-local', {
        config: { content: 'l1' },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(saveDashboardMock).toHaveBeenCalled();

    // Another device edits the widget this one has NOT touched. The snapshot
    // merge adopts it into local state and advances the baseline with it.
    await pushSnapshot([
      makeDashboard('dash-1', [
        { ...makeTextWidget('w-local', 'l0'), version: 1 },
        { ...makeTextWidget('w-remote', 'r1'), version: 2 },
      ]),
    ]);
    expect(
      configOf(stateRef.current?.activeDashboard, 'w-remote').content
    ).toBe('r1');

    await act(async () => {
      resolveSave(1234);
      await Promise.resolve();
    });

    saveDashboardMock.mockClear();
    act(() => {
      stateRef.current?.updateWidget('w-local', {
        config: { content: 'l2' },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });

    const baseline = saveDashboardMock.mock.calls.at(-1)?.[1] as
      { widgets: WidgetData[] } | undefined;
    const baseRemote = baseline?.widgets.find((w) => w.id === 'w-remote');
    // The settled save's pre-write capture still held version 1. Restoring it
    // would make the adopted remote edit read as a local change, so the next
    // transaction would write r1 back over whatever that device wrote next.
    expect(baseRemote?.version).toBe(2);
    expect((baseRemote?.config as Record<string, unknown>).content).toBe('r1');
  });
});

const piiBlob = (supplement: Record<string, unknown>) =>
  ({
    text: () => Promise.resolve(JSON.stringify(supplement)),
  }) as unknown as Blob;

describe('DashboardContext stale PII supplement', () => {
  beforeEach(() => {
    capturedSnapshotCb = null;
    saveDashboardMock.mockClear();
    saveDashboardsMock.mockClear();
    uploadFileMock.mockClear();
    updateFileContentMock.mockClear();
    listFilesMock.mockReset();
    downloadFileMock.mockReset();
    vi.useFakeTimers();
  });

  afterEach(() => {
    listFilesMock.mockResolvedValue([]);
    vi.useRealTimers();
  });

  it('drops a cached roster once another device moves the widget version, then re-reads Drive', async () => {
    listFilesMock.mockResolvedValue([{ id: 'pii-1', name: 'dash-1-pii.json' }]);
    downloadFileMock.mockResolvedValue(
      piiBlob({ 'w-pii': { names: 'Alice\nBob' } })
    );

    const stateRef = setup();
    // Firestore only ever holds the scrubbed config; Drive supplies the roster.
    const scrubbedWidget = {
      ...makePiiWidget('w-pii'),
      version: 1,
      config: {} as WidgetConfig,
    };
    await settleSnapshot(stateRef, [makeDashboard('dash-1', [scrubbedWidget])]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(configOf(stateRef.current?.activeDashboard, 'w-pii').names).toBe(
      'Alice\nBob'
    );

    // Device A deletes "Bob": the widget version moves, Firestore gets the
    // scrubbed doc and the Drive supplement is rewritten with just "Alice".
    // Hold the re-read open so the window between the two is observable.
    let releaseReread: () => void = () => undefined;
    listFilesMock.mockReturnValueOnce(
      new Promise((resolve) => {
        releaseReread = () =>
          resolve([{ id: 'pii-1', name: 'dash-1-pii.json' }]);
      })
    );
    downloadFileMock.mockResolvedValue(
      piiBlob({ 'w-pii': { names: 'Alice' } })
    );
    listFilesMock.mockClear();
    await pushSnapshot([
      makeDashboard('dash-1', [{ ...scrubbedWidget, version: 2 }]),
    ]);

    // Re-overlaying the version-1 cache here is what resurrected "Bob" and
    // wrote him straight back to the same Drive file on the next autosave.
    expect(
      configOf(stateRef.current?.activeDashboard, 'w-pii').names
    ).toBeUndefined();
    // ...and the authoritative supplement is re-read rather than waiting for
    // the next board switch.
    expect(listFilesMock).toHaveBeenCalled();

    await act(async () => {
      releaseReread();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(configOf(stateRef.current?.activeDashboard, 'w-pii').names).toBe(
      'Alice'
    );
  });
});

describe('DashboardContext lunch notes sent from another device', () => {
  beforeEach(() => {
    capturedSnapshotCb = null;
    listFilesMock.mockReset();
    downloadFileMock.mockReset();
    vi.useFakeTimers();
  });

  afterEach(() => {
    listFilesMock.mockResolvedValue([]);
    vi.useRealTimers();
  });

  it('re-reads Drive once when the marker lists a class whose notes this device lacks', async () => {
    listFilesMock.mockResolvedValue([]);
    const stateRef = setup();
    const lunch = (version: number, config: Record<string, unknown>) =>
      ({
        id: 'w-lunch',
        type: 'lunchCount',
        x: 0,
        y: 0,
        w: 1,
        h: 1,
        z: 1,
        flipped: false,
        version,
        config,
      }) as unknown as WidgetData;
    await settleSnapshot(stateRef, [makeDashboard('dash-1', [lunch(1, {})])]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    // The smartboard sent a class: Firestore carries the marker and pizza count, Drive the notes.
    const day = getCentralDayKey();
    const notes = {
      '11:30 - GR1': { notes: 'Sam: gluten free', extraPizza: 2, sentAt: 1 },
    };
    listFilesMock.mockClear();
    listFilesMock.mockResolvedValue([{ id: 'pii-1', name: 'dash-1-pii.json' }]);
    downloadFileMock.mockResolvedValue(
      piiBlob({ 'w-lunch': { lastSubmittedDetails: notes } })
    );
    const marker = {
      lastSubmittedDate: day,
      lastSubmittedWidgetId: 'w-lunch',
      lastSubmittedClasses: ['11:30 - GR1'],
      lastSubmittedPizza: { '11:30 - GR1': 2 },
    };
    await pushSnapshot([makeDashboard('dash-1', [lunch(2, marker)])]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(listFilesMock).toHaveBeenCalled();
    const config = configOf(stateRef.current?.activeDashboard, 'w-lunch');
    expect(config.lastSubmittedDetails).toEqual(notes);
    expect(config.lastSubmittedPizza).toEqual({ '11:30 - GR1': 2 });

    // A marker Drive has no notes for is read once, not on every snapshot.
    const later = {
      ...marker,
      lastSubmittedClasses: ['11:30 - GR1', '12:00 - GR2'],
    };
    listFilesMock.mockResolvedValue([]);
    await pushSnapshot([makeDashboard('dash-1', [lunch(3, later)])]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(listFilesMock).toHaveBeenCalled();
    listFilesMock.mockClear();
    await pushSnapshot([makeDashboard('dash-1', [lunch(4, later)])]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(listFilesMock).not.toHaveBeenCalled();
  });
});

describe('DashboardContext autosave when the Drive PII backup fails', () => {
  beforeEach(() => {
    capturedSnapshotCb = null;
    saveDashboardMock.mockClear();
    uploadFileMock.mockReset();
    updateFileContentMock.mockReset();
    listFilesMock.mockReset();
    downloadFileMock.mockReset();
    vi.useFakeTimers();
  });

  afterEach(() => {
    uploadFileMock.mockResolvedValue({ id: 'pii-file-1', name: 'x' });
    updateFileContentMock.mockResolvedValue(undefined);
    listFilesMock.mockResolvedValue([]);
    vi.useRealTimers();
  });

  const serverRandom = (): WidgetData => ({
    id: 'w-rand',
    type: 'random',
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    z: 1,
    flipped: false,
    version: 1,
    // Firestore only ever holds the scrubbed config.
    config: { rosterMode: 'custom' },
  });

  const typeNames = (
    stateRef: { current: ContextSnapshot | null },
    firstNames: string
  ) =>
    act(() => {
      stateRef.current?.updateWidget('w-rand', {
        config: { rosterMode: 'custom', firstNames },
      });
    });

  it('keeps names being typed, retries, and never writes them to Firestore', async () => {
    listFilesMock.mockResolvedValue([{ id: 'pii-1', name: 'dash-1-pii.json' }]);
    downloadFileMock.mockResolvedValue(
      piiBlob({ 'w-rand': { firstNames: 'Ada' } })
    );
    updateFileContentMock.mockRejectedValue(
      new Error('Google Drive request timed out.')
    );

    const stateRef = setup();
    const server = makeDashboard('dash-1', [serverRandom()]);
    await settleSnapshot(stateRef, [server]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(
      configOf(stateRef.current?.activeDashboard, 'w-rand').firstNames
    ).toBe('Ada');
    saveDashboardMock.mockClear();

    typeNames(stateRef, 'Ada\nGrace');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(updateFileContentMock).toHaveBeenCalled();
    expect(stateRef.current?.saveRetrying).toBe(true);

    // Any snapshot (another board, another tab) still carries widget version 1.
    // It used to read as another device's edit and restore Drive's "Ada" over the typing.
    await pushSnapshot([{ ...server, updatedAt: 2000 }]);
    typeNames(stateRef, 'Ada\nGrace\nAlan');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(
      configOf(stateRef.current?.activeDashboard, 'w-rand').firstNames
    ).toBe('Ada\nGrace\nAlan');

    // The PII guarantee holds: a failed backup never reaches Firestore.
    expect(saveDashboardMock).not.toHaveBeenCalled();
    // One non-blocking notice per failure streak, not one per attempt.
    const notices =
      stateRef.current?.toasts.filter((t) =>
        t.message.startsWith("Couldn't save yet")
      ) ?? [];
    expect(notices).toHaveLength(1);
    expect(notices[0].type).toBe('warning');

    // Drive recovers: the backoff retry saves without another keystroke.
    updateFileContentMock.mockReset();
    updateFileContentMock.mockResolvedValue(undefined);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(updateFileContentMock).toHaveBeenCalledTimes(1);
    expect(saveDashboardMock).toHaveBeenCalledTimes(1);
    const written = saveDashboardMock.mock.calls[0][0] as Dashboard;
    expect(configOf(written, 'w-rand').firstNames).toBeUndefined();
    expect(stateRef.current?.saveRetrying).toBe(false);
    expect(
      stateRef.current?.toasts.some((t) =>
        t.message.startsWith("Couldn't save yet")
      )
    ).toBe(false);
    expect(
      configOf(stateRef.current?.activeDashboard, 'w-rand').firstNames
    ).toBe('Ada\nGrace\nAlan');
  });

  it('backs off between retries instead of re-hitting Drive on every debounce', async () => {
    listFilesMock.mockResolvedValue([]);
    uploadFileMock.mockRejectedValue(
      new Error('Google Drive request timed out.')
    );
    const stateRef = setup();
    await settleSnapshot(stateRef, [makeDashboard('dash-1', [serverRandom()])]);

    typeNames(stateRef, 'Grace');
    // First attempt after the debounce, then retries at +2s, +4s, +8s.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(uploadFileMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    expect(uploadFileMock).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(uploadFileMock).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(uploadFileMock).toHaveBeenCalledTimes(3);
    expect(
      configOf(stateRef.current?.activeDashboard, 'w-rand').firstNames
    ).toBe('Grace');
  });
});

describe('DashboardContext PII supplement shared with another device', () => {
  const lunchConfig = {
    rosterMode: 'custom',
    roster: ['Ada', 'Ben'],
    assignments: { Ada: 'hot' },
  };
  const scrubbedLunch = (version: number): WidgetData => ({
    ...makePiiWidget('w-lunch'),
    type: 'lunchCount',
    version,
    config: { rosterMode: 'custom' },
  });
  const driveWrites = () => [
    ...updateFileContentMock.mock.calls.map((c) => c[1] as Blob),
    ...uploadFileMock.mock.calls.map((c) => c[0] as Blob),
  ];

  beforeEach(() => {
    capturedSnapshotCb = null;
    saveDashboardMock.mockClear();
    uploadFileMock.mockClear();
    updateFileContentMock.mockClear();
    listFilesMock.mockReset();
    downloadFileMock.mockReset();
    listFilesMock.mockResolvedValue([{ id: 'pii-1', name: 'dash-1-pii.json' }]);
    downloadFileMock.mockResolvedValue(
      piiBlob({
        'w-lunch': { roster: lunchConfig.roster, assignments: { Ada: 'hot' } },
      })
    );
    vi.useFakeTimers();
  });

  afterEach(() => {
    listFilesMock.mockResolvedValue([]);
    vi.useRealTimers();
  });

  async function loadLunchBoard() {
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard('dash-1', [
        scrubbedLunch(1),
        { ...makeTextWidget('w-text', 'v0'), version: 1 },
      ]),
    ]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(configOf(stateRef.current?.activeDashboard, 'w-lunch')).toEqual(
      expect.objectContaining({ assignments: { Ada: 'hot' } })
    );
    return stateRef;
  }

  it('does not rewrite the Drive copy when a save leaves names and picks unchanged', async () => {
    const stateRef = await loadLunchBoard();

    // The daily menu sync rewrites the whole config from this device's copy.
    saveDashboardMock.mockResolvedValueOnce(5151);
    act(() => {
      stateRef.current?.updateWidget('w-lunch', {
        config: {
          ...configOf(stateRef.current?.activeDashboard, 'w-lunch'),
          lastSyncDate: '2026-10-20T12:00:00.000Z',
        },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });

    expect(saveDashboardMock).toHaveBeenCalled();
    // Another device may have saved newer picks to Drive; this copy must not land over them.
    expect(driveWrites()).toHaveLength(0);

    // Its own echo still shows the names and picks.
    const saved = saveDashboardMock.mock.calls.at(-1)?.[0] as Dashboard;
    await pushSnapshot([{ ...saved, updatedAt: 5151 }]);
    expect(configOf(stateRef.current?.activeDashboard, 'w-lunch')).toEqual(
      expect.objectContaining({
        roster: ['Ada', 'Ben'],
        assignments: { Ada: 'hot' },
      })
    );
  });

  it('still writes the Drive copy when a pick changes', async () => {
    const stateRef = await loadLunchBoard();

    act(() => {
      stateRef.current?.updateWidget('w-lunch', {
        config: { assignments: { Ada: 'hot', Ben: 'home' } },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });

    expect(driveWrites()).toHaveLength(1);
  });

  it('still restores names and picks when the menu sync edits the widget before Drive answers', async () => {
    let releaseRestore: () => void = () => undefined;
    listFilesMock.mockReturnValueOnce(
      new Promise((resolve) => {
        releaseRestore = () =>
          resolve([{ id: 'pii-1', name: 'dash-1-pii.json' }]);
      })
    );
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard('dash-1', [
        scrubbedLunch(1),
        { ...makeTextWidget('w-text', 'v0'), version: 1 },
      ]),
    ]);

    act(() => {
      stateRef.current?.updateWidget('w-lunch', {
        config: { lastSyncDate: '2026-10-20T12:00:00.000Z' },
      });
    });
    await act(async () => {
      releaseRestore();
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(configOf(stateRef.current?.activeDashboard, 'w-lunch')).toEqual(
      expect.objectContaining({
        roster: ['Ada', 'Ben'],
        assignments: { Ada: 'hot' },
        lastSyncDate: '2026-10-20T12:00:00.000Z',
      })
    );
  });

  it('retries clearing the Drive copy when the first clear fails', async () => {
    const stateRef = await loadLunchBoard();
    updateFileContentMock.mockRejectedValueOnce(new Error('offline'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    act(() => {
      stateRef.current?.updateWidget('w-lunch', {
        config: { roster: [], assignments: {} },
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(updateFileContentMock).toHaveBeenCalledTimes(1);

    // Its own save echoes back at the new version; Drive still has the old names.
    const saved = saveDashboardMock.mock.calls.at(-1)?.[0] as Dashboard;
    await pushSnapshot([saved]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(
      configOf(stateRef.current?.activeDashboard, 'w-lunch').roster ?? []
    ).toEqual([]);

    act(() => {
      stateRef.current?.updateWidget('w-text', { config: { content: 'v1' } });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(updateFileContentMock).toHaveBeenCalledTimes(2);
    expect((updateFileContentMock.mock.calls[1][1] as Blob).size).toBe(2);
  });

  it('never blanks the Drive copy after a snapshot dropped names it had not reloaded yet', async () => {
    const stateRef = await loadLunchBoard();

    // Another device moves the widget version; the re-read of Drive stays pending.
    listFilesMock.mockReturnValue(new Promise(() => undefined));
    await pushSnapshot([
      makeDashboard('dash-1', [
        scrubbedLunch(2),
        { ...makeTextWidget('w-text', 'v0'), version: 1 },
      ]),
    ]);
    expect(
      configOf(stateRef.current?.activeDashboard, 'w-lunch').roster
    ).toBeUndefined();

    act(() => {
      stateRef.current?.updateWidget('w-text', { config: { content: 'v1' } });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });

    expect(saveDashboardMock).toHaveBeenCalled();
    expect(driveWrites()).toHaveLength(0);
  });
});

describe('DashboardContext quiz Scoreboard teams when Drive fails', () => {
  const realDriveService = driveMock.driveService;
  const quizTeams = [{ id: 'pin-0042', name: 'Ada Lovelace', score: 9 }];
  const quizBoard = () =>
    makeDashboard('dash-q', [
      {
        id: 'sb',
        type: 'scoreboard',
        x: 0,
        y: 0,
        w: 1,
        h: 1,
        z: 1,
        flipped: false,
        config: { teams: quizTeams },
      },
    ]);

  beforeEach(() => {
    capturedSnapshotCb = null;
    saveDashboardsMock.mockClear();
    uploadFileMock.mockClear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    driveMock.driveService = realDriveService;
    uploadFileMock.mockReset();
    uploadFileMock.mockResolvedValue({
      id: 'pii-file-1',
      name: 'dash-2-pii.json',
    });
    vi.useRealTimers();
  });

  const saveAndEcho = async (stateRef: { current: ContextSnapshot | null }) => {
    await act(async () => {
      await stateRef.current?.updateWidgetConfigsAcrossBoards(
        'scoreboard',
        (config) => ({ ...config, layout: 'rows' })
      );
    });
    const saved = saveDashboardsMock.mock.calls[0]?.[0] as
      Dashboard[] | undefined;
    expect(saved).toBeDefined();
    const savedBoard = saved?.find((d) => d.id === 'dash-q');
    expect(
      (savedBoard?.widgets[0].config as { teams: unknown[] }).teams
    ).toEqual([]);
    if (savedBoard) await pushSnapshot([savedBoard]);
    const live = stateRef.current?.dashboards.find((d) => d.id === 'dash-q');
    expect((live?.widgets[0].config as { teams: unknown[] }).teams).toEqual(
      quizTeams
    );
  };

  it('still saves, and keeps the teams on screen, with no Drive connection', async () => {
    driveMock.driveService = null as unknown as typeof realDriveService;
    const stateRef = setup();
    await settleSnapshot(stateRef, [makeDashboard('dash-1', []), quizBoard()]);
    saveDashboardsMock.mockClear();
    await saveAndEcho(stateRef);
  });

  it('still saves, and keeps the teams on screen, when the Drive upload fails', async () => {
    uploadFileMock.mockRejectedValue(new Error('drive down'));
    const stateRef = setup();
    await settleSnapshot(stateRef, [makeDashboard('dash-1', []), quizBoard()]);
    saveDashboardsMock.mockClear();
    await saveAndEcho(stateRef);
  });
});

describe('DashboardContext lunch notes on copied boards and partial loads', () => {
  const lunchWidget = (
    version: number,
    config: Record<string, unknown>
  ): WidgetData =>
    ({
      id: 'w-lunch',
      type: 'lunchCount',
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      z: 1,
      flipped: false,
      version,
      config,
    }) as unknown as WidgetData;
  const classA = '10:45 - GR1';
  const classB = '11:30 - GR1';
  const driveWrites = async () =>
    Promise.all(
      [
        ...updateFileContentMock.mock.calls.map((c) => c[1] as Blob),
        ...uploadFileMock.mock.calls.map((c) => c[0] as Blob),
      ].map(
        async (blob) => JSON.parse(await blob.text()) as Record<string, unknown>
      )
    );

  beforeEach(() => {
    capturedSnapshotCb = null;
    saveDashboardMock.mockClear();
    uploadFileMock.mockClear();
    updateFileContentMock.mockClear();
    listFilesMock.mockReset();
    downloadFileMock.mockReset();
    vi.useFakeTimers();
  });

  afterEach(() => {
    listFilesMock.mockResolvedValue([]);
    vi.useRealTimers();
  });

  it("reads a copied board's own Drive file even though it shares the widget id", async () => {
    listFilesMock.mockResolvedValue([
      { id: 'pii-orig', name: 'dash-1-pii.json' },
      { id: 'pii-copy', name: 'dash-copy-pii.json' },
    ]);
    downloadFileMock.mockImplementation((id: string) =>
      Promise.resolve(
        piiBlob({
          'w-lunch': {
            lastSubmittedDetails: {
              [classA]: {
                notes: id === 'pii-orig' ? 'original notes' : 'copy notes',
                extraPizza: 0,
              },
            },
          },
        })
      )
    );
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard('dash-1', [lunchWidget(1, {})]),
      makeDashboard('dash-copy', [lunchWidget(1, {})]),
    ]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const read = stateRef.current?.readWidgetPii;
    let copy: Record<string, unknown> | null | undefined;
    let missing: Record<string, unknown> | null | undefined;
    await act(async () => {
      copy = await read?.('w-lunch', 'dash-copy');
      missing = await read?.('w-lunch', 'dash-gone');
    });
    expect(JSON.stringify(copy)).toContain('copy notes');
    expect(JSON.stringify(copy)).not.toContain('original notes');
    expect(missing).toBeNull();
  });

  async function loadLaptopSend() {
    const day = getCentralDayKey();
    const fromLaptop = submittedMarker({}, 'w-lunch', day, classA, {
      notes: 'Ada: no dairy',
      extraPizza: 0,
    });
    const { lastSubmittedDetails: laptopNotes, ...marker } = fromLaptop;
    listFilesMock.mockResolvedValue([{ id: 'pii-1', name: 'dash-1-pii.json' }]);
    // Drive hasn't got the laptop's notes yet while this board loads.
    downloadFileMock.mockResolvedValue(piiBlob({}));
    const stateRef = setup();
    await settleSnapshot(stateRef, [
      makeDashboard('dash-1', [lunchWidget(1, marker)]),
    ]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(
      configOf(stateRef.current?.activeDashboard, 'w-lunch')
        .lastSubmittedDetails
    ).toBeUndefined();
    return { stateRef, day, laptopNotes };
  }

  it("keeps another device's notes in the Drive copy when a send here never loaded them", async () => {
    const { stateRef, day, laptopNotes } = await loadLaptopSend();
    downloadFileMock.mockResolvedValue(
      piiBlob({ 'w-lunch': { lastSubmittedDetails: laptopNotes } })
    );

    act(() => {
      const config = configOf(stateRef.current?.activeDashboard, 'w-lunch');
      stateRef.current?.updateWidget('w-lunch', {
        config: submittedMarker(config, 'w-lunch', day, classB, {
          notes: 'Ben: gluten free',
          extraPizza: 0,
        }),
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });

    const writes = await driveWrites();
    expect(writes).toHaveLength(1);
    expect(JSON.stringify(writes[0])).toContain('Ada: no dairy');
    expect(JSON.stringify(writes[0])).toContain('Ben: gluten free');
    expect(saveDashboardMock).toHaveBeenCalled();
  });

  it('reads Drive once for a sent list, however many autosaves follow', async () => {
    const { stateRef, day } = await loadLaptopSend();
    // The laptop had no Drive, so Drive never gets class A's notes.
    downloadFileMock.mockClear();
    downloadFileMock.mockResolvedValue(piiBlob({}));
    listFilesMock.mockClear();

    act(() => {
      const config = configOf(stateRef.current?.activeDashboard, 'w-lunch');
      stateRef.current?.updateWidget('w-lunch', {
        config: submittedMarker(config, 'w-lunch', day, classB, {
          notes: 'Ben: gluten free',
          extraPizza: 0,
        }),
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    for (const minute of ['01', '02', '03']) {
      act(() => {
        stateRef.current?.updateWidget('w-lunch', {
          config: { lastSyncDate: `2026-10-20T12:${minute}:00.000Z` },
        });
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4000);
      });
    }

    expect(saveDashboardMock.mock.calls.length).toBeGreaterThanOrEqual(4);
    expect(downloadFileMock).toHaveBeenCalledTimes(1);
    const writes = await driveWrites();
    expect(writes.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(writes.at(-1))).toContain('Ben: gluten free');
  });

  it('leaves the Drive copy alone, and still saves, when it cannot read the notes to keep', async () => {
    const { stateRef, day } = await loadLaptopSend();
    downloadFileMock.mockRejectedValue(new Error('Drive is down'));

    act(() => {
      const config = configOf(stateRef.current?.activeDashboard, 'w-lunch');
      stateRef.current?.updateWidget('w-lunch', {
        config: submittedMarker(config, 'w-lunch', day, classB, {
          notes: 'Ben: gluten free',
          extraPizza: 0,
        }),
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });

    expect(await driveWrites()).toHaveLength(0);
    expect(saveDashboardMock).toHaveBeenCalled();
    const saved = saveDashboardMock.mock.calls.at(-1)?.[0] as Dashboard;
    expect(JSON.stringify(saved)).not.toContain('gluten');
  });
});
