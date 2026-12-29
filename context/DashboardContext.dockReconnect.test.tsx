import React, { useEffect } from 'react';
import { render, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DashboardProvider } from './DashboardContext';
import { useToolVisibility } from './useToolVisibility';
import { FirstRunSetup } from '@/components/gettingStarted/FirstRunSetup';
import { Dashboard, DockItem } from '@/types';

const signedInUser = {
  uid: 'test-user',
  displayName: 'Test User',
  email: 'test@example.com',
};

const authValue = {
  user: signedInUser as typeof signedInUser | null,
  isAdmin: false,
  featurePermissions: [],
  selectedBuildings: [],
  savedWidgetConfigs: {},
  saveWidgetConfig: vi.fn(),
  materialsPreferences: {
    selectedItems: [],
    title: 'Bring to class',
    hiddenMaterialIds: [],
  },
  refreshGoogleToken: vi.fn(),
  remoteControlEnabled: true,
  profileLoaded: true,
  setupCompleted: true,
  canAccessWidget: () => true,
  completeSetup: () => Promise.resolve(),
};

vi.mock('./useAuth', () => ({ useAuth: () => ({ ...authValue }) }));

const boards: { emit: ((list: Dashboard[]) => void) | null } = { emit: null };

vi.mock('@/hooks/useFirestore', () => {
  const value = {
    saveDashboard: vi.fn().mockResolvedValue(Date.now()),
    saveDashboards: vi.fn().mockResolvedValue(undefined),
    deleteDashboard: vi.fn().mockResolvedValue(undefined),
    subscribeToDashboards: vi.fn(
      (cb: (list: Dashboard[], hasPendingWrites: boolean) => void) => {
        boards.emit = (list) => cb(list, false);
        return () => undefined;
      }
    ),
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

const getDocMock = vi.fn<(...args: unknown[]) => unknown>();
const getDocFromServerMock = vi.fn<(...args: unknown[]) => unknown>();
const setDocMock = vi.fn<(...args: unknown[]) => Promise<void>>();

vi.mock('firebase/firestore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('firebase/firestore')>();
  return {
    ...actual,
    doc: vi.fn((_db: unknown, ...segments: string[]) => ({
      __path: segments.join('/'),
    })),
    getDoc: (...args: unknown[]): unknown => getDocMock(...args),
    getDocFromServer: (...args: unknown[]): unknown =>
      getDocFromServerMock(...args),
    setDoc: (...args: unknown[]): unknown => setDocMock(...args),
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

const captured: { toolVis: ReturnType<typeof useToolVisibility> | null } = {
  toolVis: null,
};

const CaptureProbe: React.FC = () => {
  const toolVis = useToolVisibility();
  useEffect(() => {
    captured.toolVis = toolVis;
  });
  return null;
};

function getToolVis(): ReturnType<typeof useToolVisibility> {
  if (!captured.toolVis) throw new Error('Tool-visibility not captured');
  return captured.toolVis;
}

const SAVED: DockItem[] = [
  { type: 'tool', toolType: 'dice' },
  { type: 'tool', toolType: 'clock' },
];
const EDITED: DockItem[] = [SAVED[1], SAVED[0]];

const failure = (code: string) => Object.assign(new Error(code), { code });

const snapshot = (
  data: Record<string, unknown>,
  metadata = { fromCache: false }
) => ({ exists: () => true, data: () => data, metadata });

const savedSnapshot = () =>
  snapshot({
    dockItems: SAVED,
    libraryOrder: ['dice', 'clock'],
    hiddenTools: [],
    dockInitialized: true,
  });

const cacheDock = (dock: DockItem[], uid = signedInUser.uid) => {
  localStorage.setItem('classroom_dock_cache_uid', uid);
  localStorage.setItem('classroom_dock_items', JSON.stringify(dock));
  localStorage.setItem('classroom_dock_initialized', 'true');
};

const dockWrites = () =>
  setDocMock.mock.calls
    .map((call) => (call[1] as { dockItems?: DockItem[] }).dockItems)
    .filter((items) => items !== undefined);

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const edit = async (items: DockItem[]) => {
  act(() => getToolVis().reorderDockItems(items));
  await wait(600);
};

const tree = (firstRun = false) => (
  <DashboardProvider>
    <CaptureProbe />
    {firstRun && <FirstRunSetup fallback={null} />}
  </DashboardProvider>
);

const mount = async () => {
  const view = render(tree());
  await wait(0);
  return view;
};

const setOnline = (online: boolean) =>
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);

const reconnect = async () => {
  setOnline(true);
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  await wait(0);
};

beforeEach(() => {
  vi.clearAllMocks();
  getDocMock.mockReset();
  setDocMock.mockResolvedValue(undefined);
  captured.toolVis = null;
  localStorage.clear();
  authValue.user = signedInUser;
  authValue.profileLoaded = true;
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('dock read after a dropped connection', () => {
  it('retries, applies the saved dock and writes a later edit', async () => {
    getDocMock.mockRejectedValueOnce(failure('unavailable'));
    getDocMock.mockResolvedValue(savedSnapshot());
    await mount();
    expect(dockWrites()).toEqual([]);

    await wait(3000);
    expect(getToolVis().dockItems).toEqual(SAVED);
    expect(dockWrites()).toEqual([]);

    await edit(EDITED);
    expect(dockWrites()).toEqual([EDITED]);
  });

  it('writes nothing after an offline start until the saved dock is read', async () => {
    setOnline(false);
    getDocMock.mockRejectedValue(failure('unavailable'));
    await mount();
    await edit([{ type: 'tool', toolType: 'weather' }]);
    await wait(300000);
    expect(dockWrites()).toEqual([]);

    getDocMock.mockResolvedValue(savedSnapshot());
    await reconnect();
    await wait(600);
    expect(getToolVis().dockItems).toEqual(SAVED);
    expect(dockWrites()).toEqual([]);
  });

  it('saves an edit made on the unchanged saved dock while disconnected', async () => {
    cacheDock(SAVED);
    setOnline(false);
    getDocMock.mockRejectedValueOnce(failure('unavailable'));
    getDocMock.mockResolvedValue(savedSnapshot());
    await mount();
    await edit(EDITED);
    expect(dockWrites()).toEqual([]);

    await reconnect();
    await wait(600);
    expect(getToolVis().dockItems).toEqual(EDITED);
    expect(dockWrites()).toEqual([EDITED]);
  });

  it('keeps the saved dock when the cached copy was out of date', async () => {
    cacheDock([{ type: 'tool', toolType: 'weather' }]);
    let reply: (value: unknown) => void = () => undefined;
    getDocMock.mockReturnValue(
      new Promise((resolve) => {
        reply = resolve;
      })
    );
    await mount();
    await edit([{ type: 'tool', toolType: 'time-tool' }]);

    await act(async () => {
      reply(savedSnapshot());
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(getToolVis().dockItems).toEqual(SAVED);
    expect(dockWrites()).toEqual([]);
  });

  it('never retries or writes after a refused read', async () => {
    getDocMock.mockRejectedValue(failure('permission-denied'));
    await mount();
    await edit(EDITED);
    await wait(300000);
    await reconnect();
    expect(getDocMock).toHaveBeenCalledTimes(1);
    expect(dockWrites()).toEqual([]);
  });

  it('keeps retrying every 30 seconds until the server answers', async () => {
    getDocMock.mockRejectedValue(failure('unavailable'));
    await mount();
    await wait(3000 + 6000 + 12000 + 30000 * 4);
    expect(getDocMock).toHaveBeenCalledTimes(8);

    getDocMock.mockResolvedValue(savedSnapshot());
    await wait(30000);
    expect(getToolVis().dockItems).toEqual(SAVED);
    await edit(EDITED);
    await wait(600000);
    expect(getDocMock).toHaveBeenCalledTimes(9);
    expect(dockWrites()).toEqual([EDITED]);
  });

  it('keeps an edit made after first-run setup applied the saved dock', async () => {
    cacheDock([{ type: 'tool', toolType: 'weather' }]);
    getDocMock.mockRejectedValueOnce(failure('unavailable'));
    getDocMock.mockResolvedValue(savedSnapshot());
    getDocFromServerMock.mockResolvedValue(savedSnapshot());
    render(tree(true));
    await wait(0);
    expect(getToolVis().dockItems).toEqual(SAVED);

    await edit(EDITED);
    expect(dockWrites()).toEqual([]);

    await wait(3000);
    await wait(600);
    expect(getDocMock).toHaveBeenCalledTimes(2);
    expect(getToolVis().dockItems).toEqual(EDITED);
    expect(dockWrites()).toEqual([EDITED]);
  });

  it('stops retrying when unmounted', async () => {
    getDocMock.mockRejectedValue(failure('unavailable'));
    const view = await mount();
    view.unmount();
    await wait(600000);
    await reconnect();
    expect(getDocMock).toHaveBeenCalledTimes(1);
  });

  it('does not start a second read when the connection returns mid-read', async () => {
    let refuse: (reason: Error) => void = () => undefined;
    getDocMock.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        refuse = reject;
      })
    );
    getDocMock.mockResolvedValue(savedSnapshot());
    await mount();
    await reconnect();
    expect(getDocMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      refuse(failure('unavailable'));
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(getDocMock).toHaveBeenCalledTimes(2);
    expect(getToolVis().dockItems).toEqual(SAVED);
  });

  it('does not trust a profile served from the local cache', async () => {
    getDocMock.mockResolvedValueOnce(
      snapshot({ setupCompleted: true }, { fromCache: true })
    );
    getDocMock.mockResolvedValue(savedSnapshot());
    await mount();
    await edit(EDITED);
    expect(dockWrites()).toEqual([]);

    await wait(3000);
    expect(getToolVis().dockItems).toEqual(SAVED);
    expect(dockWrites()).toEqual([]);
  });

  it('stops retrying on sign-out', async () => {
    getDocMock.mockRejectedValue(failure('unavailable'));
    const view = await mount();
    authValue.user = null;
    view.rerender(tree());
    await wait(600000);
    await reconnect();
    expect(getDocMock).toHaveBeenCalledTimes(1);
  });

  const switchTo = async (view: ReturnType<typeof render>, uid: string) => {
    authValue.user = { ...signedInUser, uid };
    view.rerender(tree());
    await wait(0);
  };

  it('does not write over the next user when their read fails', async () => {
    getDocMock.mockResolvedValueOnce(savedSnapshot());
    getDocMock.mockRejectedValue(failure('permission-denied'));
    const view = await mount();
    await switchTo(view, 'other-user');
    await edit(EDITED);
    expect(dockWrites()).toEqual([]);
  });

  it('does not write on switching back until the dock is read again', async () => {
    getDocMock.mockResolvedValueOnce(savedSnapshot());
    getDocMock.mockRejectedValueOnce(failure('permission-denied'));
    getDocMock.mockReturnValue(new Promise(() => undefined));
    const view = await mount();
    await switchTo(view, 'other-user');
    await switchTo(view, signedInUser.uid);
    expect(getDocMock).toHaveBeenCalledTimes(3);
    await edit(EDITED);
    expect(dockWrites()).toEqual([]);
  });

  it('does not save one user’s dock to a next user who has none', async () => {
    getDocMock.mockResolvedValueOnce(savedSnapshot());
    getDocMock.mockResolvedValue(snapshot({ setupCompleted: true }));
    const view = await mount();
    await switchTo(view, 'other-user');
    await wait(6000);
    expect(getToolVis().dockItems).not.toEqual(SAVED);
    expect(dockWrites()).not.toContainEqual(SAVED);
    expect(localStorage.getItem('classroom_dock_items')).not.toBe(
      JSON.stringify(SAVED)
    );
  });

  it('keeps this tab’s own Library order and hidden tools edited while disconnected', async () => {
    cacheDock(SAVED);
    localStorage.setItem('spartboard_library_order', '["dice","clock"]');
    localStorage.setItem('spartboard_hidden_tools', '[]');
    setOnline(false);
    getDocMock.mockRejectedValueOnce(failure('unavailable'));
    getDocMock.mockResolvedValue(savedSnapshot());
    await mount();
    act(() => {
      getToolVis().reorderLibrary(['clock', 'dice']);
      getToolVis().toggleToolHidden('dice');
    });
    await wait(600);

    await reconnect();
    await wait(600);
    expect(getToolVis().libraryOrder).toEqual(['clock', 'dice']);
    expect(getToolVis().hiddenTools).toEqual(['dice']);
  });

  it('does not take another tab’s edit as its own after an account switch', async () => {
    let reply: (value: unknown) => void = () => undefined;
    getDocMock.mockResolvedValueOnce(savedSnapshot());
    getDocMock.mockReturnValue(
      new Promise((resolve) => {
        reply = resolve;
      })
    );
    const view = await mount();
    cacheDock(SAVED, 'other-user');
    localStorage.setItem('spartboard_library_order', '["dice","clock"]');
    localStorage.setItem('spartboard_hidden_tools', '["dice"]');
    await switchTo(view, 'other-user');

    localStorage.setItem('classroom_dock_items', JSON.stringify(EDITED));
    localStorage.setItem('spartboard_library_order', '["clock","dice"]');
    localStorage.setItem('spartboard_hidden_tools', '["clock"]');
    await act(async () => {
      reply(
        snapshot({
          dockItems: SAVED,
          libraryOrder: ['dice', 'clock'],
          hiddenTools: ['dice'],
          dockInitialized: true,
        })
      );
      await vi.advanceTimersByTimeAsync(6000);
    });

    expect(getToolVis().dockItems).toEqual(SAVED);
    expect(getToolVis().libraryOrder).toEqual(['dice', 'clock']);
    expect(getToolVis().hiddenTools).toEqual(['dice']);
    expect(dockWrites()).toEqual([]);
  });

  const mountTab = async () => {
    let tab: ReturnType<typeof useToolVisibility> | null = null;
    const Probe: React.FC = () => {
      const toolVis = useToolVisibility();
      useEffect(() => {
        tab = toolVis;
      });
      return null;
    };
    render(
      <DashboardProvider>
        <Probe />
      </DashboardProvider>
    );
    await wait(0);
    return () => {
      if (!tab) throw new Error('Tool-visibility not captured');
      return tab;
    };
  };

  const mountTwoTabs = async () => {
    cacheDock(SAVED);
    localStorage.setItem('classroom_visible_tools', '["dice","clock"]');
    localStorage.setItem('spartboard_library_order', '["dice","clock"]');
    localStorage.setItem('spartboard_hidden_tools', '[]');
    const replies: ((value: unknown) => void)[] = [];
    getDocMock.mockImplementation(
      () => new Promise((resolve) => replies.push(resolve))
    );
    const first = await mountTab();
    const second = await mountTab();
    const answer = async (tab: number) => {
      await act(async () => {
        replies[tab](savedSnapshot());
        await vi.advanceTimersByTimeAsync(0);
      });
      await wait(600);
    };
    return { first, second, answer };
  };

  const stored = (key: string): unknown =>
    JSON.parse(localStorage.getItem(key) ?? 'null');

  it('keeps an edit in the second tab when the first tab reads first', async () => {
    const { first, second, answer } = await mountTwoTabs();
    const added: DockItem[] = [
      ...EDITED,
      { type: 'tool', toolType: 'weather' },
    ];
    act(() => {
      second().reorderDockItems(added);
      second().reorderLibrary(['clock', 'dice']);
      second().toggleToolHidden('dice');
    });

    await answer(0);
    expect(first().dockItems).toEqual(SAVED);
    expect(stored('classroom_dock_items')).toEqual(added);
    expect(stored('spartboard_library_order')).toEqual(['clock', 'dice']);
    expect(stored('spartboard_hidden_tools')).toEqual(['dice']);
    expect(dockWrites()).toEqual([]);

    await answer(1);
    expect(second().dockItems).toEqual(added);
    expect(second().libraryOrder).toEqual(['clock', 'dice']);
    expect(second().hiddenTools).toEqual(['dice']);
    expect(setDocMock.mock.calls.map((call) => call[1])).toContainEqual(
      expect.objectContaining({
        dockItems: added,
        libraryOrder: ['clock', 'dice'],
        hiddenTools: ['dice'],
      })
    );
  });

  it('keeps the later Dock edit when both tabs edit while loading', async () => {
    const { first, second, answer } = await mountTwoTabs();
    const later: DockItem[] = [{ type: 'tool', toolType: 'weather' }];
    act(() => first().reorderDockItems(EDITED));
    act(() => second().reorderDockItems(later));

    await answer(0);
    await answer(1);
    expect(second().dockItems).toEqual(later);
    expect(stored('classroom_dock_items')).toEqual(later);
    expect(dockWrites()).toEqual([later]);
  });

  it('keeps an unsaved Library order when the board is read again', async () => {
    getDocMock.mockResolvedValue(savedSnapshot());
    await mount();
    const board: Dashboard = {
      id: 'board-1',
      name: 'Board',
      background: 'bg-slate-900',
      widgets: [],
      createdAt: 1,
      libraryOrder: ['dice', 'clock'],
    };
    await act(async () => {
      boards.emit?.([board]);
      await vi.advanceTimersByTimeAsync(0);
    });
    act(() => getToolVis().reorderLibrary(['clock', 'dice']));
    await act(async () => {
      boards.emit?.([{ ...board }]);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(getToolVis().libraryOrder).toEqual(['clock', 'dice']);
  });
});
