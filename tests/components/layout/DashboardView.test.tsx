import {
  act,
  render,
  renderHook,
  fireEvent,
  screen,
  waitFor,
} from '@testing-library/react';
import {
  closeImportScreen,
  useImportScreenRequest,
} from '@/components/import/importHandoff';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DashboardView } from '@/components/layout/DashboardView';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import {
  DashboardContext,
  type DashboardContextValue,
} from '@/context/DashboardContextValue';
import { useLiveSession } from '@/hooks/useLiveSession';
import { Z_INDEX } from '@/config/zIndex';
import { Dashboard } from '@/types';

vi.mock('@/hooks/useQuizDocumentImportSettings', async () => {
  const { DEFAULT_QUIZ_DOCUMENT_IMPORT_SETTINGS } =
    await import('@/config/quizDocumentImport');
  return {
    useQuizDocumentImportSettings: () => DEFAULT_QUIZ_DOCUMENT_IMPORT_SETTINGS,
  };
});

const legacyCtxValue = {
  activeDashboard: null,
  selectedWidgetId: null,
  selectedWidgetIds: [],
  groupBuildMode: false,
  zoom: 1,
  isActiveBoardReadOnly: false,
} as unknown as DashboardContextValue;

const renderView = () =>
  render(
    <DashboardContext.Provider value={legacyCtxValue}>
      <DashboardView />
    </DashboardContext.Provider>
  );

const focusWidgetRoot = (widgetId: string): HTMLDivElement => {
  const root = document.createElement('div');
  root.className = 'widget';
  root.tabIndex = 0;
  root.dataset.widgetId = widgetId;
  document.body.appendChild(root);
  root.focus();
  return root;
};

type DashboardGestureHandlers = {
  onDrag?: (state: {
    first: boolean;
    last: boolean;
    swipe: [number, number?];
    direction: [number, number?];
    delta: [number, number];
    movement: [number, number];
    touches: number;
    initial: [number, number?];
    event: Event;
  }) => void;
};

const { mockUseGesture, gestureState } = vi.hoisted(() => {
  const handlers: DashboardGestureHandlers = {};
  return { mockUseGesture: vi.fn(), gestureState: { handlers } };
});

const importSettingsRaw = vi.hoisted(() => {
  const holder: { current: unknown } = { current: {} };
  return holder;
});

vi.mock('@/hooks/useImportConversionSettings', async () => {
  const { normalizeImportConversionSettings } =
    await import('@/config/importConversion');
  return {
    useImportConversionSettings: () =>
      normalizeImportConversionSettings(importSettingsRaw.current),
  };
});
vi.mock('@/components/groupReminders/GroupReminderHost', () => ({
  GroupReminderHost: () => null,
}));

vi.mock('@/components/import/ImportScreenHost', () => ({
  ImportScreenHost: () => null,
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: vi.fn(),
}));

vi.mock('@/components/tours/useTourConditions', () => ({
  useTourConditions: () => () => undefined,
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: vi.fn(),
}));

vi.mock('@/hooks/useGuidedLearning', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/useGuidedLearning')>()),
  useLiveTourSetIds: () => new Set<string>(),
}));

vi.mock('@/hooks/useLiveSession', () => ({
  useLiveSession: vi.fn(),
}));

vi.mock('@/hooks/useQuiz', () => ({
  useQuiz: vi.fn().mockReturnValue({
    importSharedQuiz: vi.fn().mockResolvedValue(undefined),
    shareQuiz: vi.fn().mockResolvedValue(''),
    createQuizTemplate: vi.fn().mockResolvedValue(''),
    saveQuiz: vi.fn().mockResolvedValue({ id: 'q1', driveFileId: 'drive-1' }),
  }),
}));

vi.mock('@/hooks/useQuizAssignments', () => ({
  useQuizAssignments: vi.fn().mockReturnValue({
    assignments: [],
    loading: false,
    error: null,
    importSharedAssignment: vi.fn().mockResolvedValue('a1'),
  }),
}));

vi.mock('@/hooks/useVideoActivity', () => ({
  useVideoActivity: vi.fn().mockReturnValue({
    activities: [],
    loading: false,
    error: null,
    saveActivity: vi.fn().mockResolvedValue({ id: 'va1', driveFileId: 'd-1' }),
    deleteActivity: vi.fn().mockResolvedValue(undefined),
    attachSyncLinkage: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock('@/hooks/useVideoActivityAssignments', () => ({
  useVideoActivityAssignments: vi.fn().mockReturnValue({
    assignments: [],
    loading: false,
    error: null,
    importSharedAssignment: vi
      .fn()
      .mockResolvedValue({ assignmentId: 'a1', activityId: 'va1' }),
  }),
}));

vi.mock('@/hooks/usePlcs', () => ({
  usePlcs: vi.fn().mockReturnValue({
    plcs: [],
    loading: false,
    createPlc: vi.fn(),
    renamePlc: vi.fn(),
    removeMember: vi.fn(),
    leavePlc: vi.fn(),
    deletePlc: vi.fn(),
    setPlcSharedSheetUrl: vi.fn(),
    clearPlcSharedSheetUrl: vi.fn(),
    getPlcSharedSheetUrl: vi.fn(),
  }),
}));

vi.mock('@use-gesture/react', () => ({
  useGesture: mockUseGesture,
}));

vi.mock('@/components/layout/sidebar/Sidebar', () => ({
  Sidebar: () => <div data-testid="sidebar">Sidebar</div>,
}));
vi.mock('@/components/layout/Dock', () => ({
  Dock: () => <div data-testid="dock">Dock</div>,
}));
vi.mock('@/components/announcements/AnnouncementOverlay', () => ({
  AnnouncementOverlay: () => <div data-testid="announcement-overlay" />,
}));
vi.mock('@/components/layout/AnnotationOverlay', () => ({
  AnnotationOverlay: () => null,
}));
vi.mock('@/components/widgets/WidgetRenderer', () => ({
  WidgetRenderer: ({
    widget,
    removeWidget,
  }: {
    widget: { id: string };
    removeWidget: (id: string) => void;
  }) => (
    <div data-testid="widget">
      Widget
      <button
        data-testid={`del-${widget.id}`}
        onClick={() => removeWidget(widget.id)}
      >
        del
      </button>
    </div>
  ),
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

const notebookImport = vi.hoisted(() => ({
  importNotebookFile: vi.fn(),
  loadingOptionalChunk: [] as boolean[],
}));
vi.mock('@/utils/notebookImport', async () => {
  const { isLoadingOptionalChunk } = await import('@/utils/chunkLoadError');
  notebookImport.loadingOptionalChunk.push(isLoadingOptionalChunk());
  return {
    importNotebookFile: notebookImport.importNotebookFile,
    formatImportSummary: () => 'Imported 2 pages.',
  };
});
vi.mock('@/utils/notebookUpload', () => ({
  uploadParsedNotebook: vi.fn().mockResolvedValue({ id: 'nb-1' }),
}));

const mockUploadAndRegisterPdf = vi.fn();
vi.mock('@/hooks/useStorage', () => ({
  MAX_PDF_SIZE_BYTES: 50 * 1024 * 1024,
  useStorage: () => ({ uploadAndRegisterPdf: mockUploadAndRegisterPdf }),
}));

vi.mock('@/components/boardsModal/BoardsModal', () => ({
  BoardsModal: () => null,
}));

describe('DashboardView Gestures & Navigation', () => {
  const mockLoadDashboard = vi.fn();
  const mockAddWidget = vi.fn();
  const mockDashboards: Dashboard[] = [
    {
      id: 'db-1',
      name: 'Board 1',
      background: 'bg-slate-900',
      widgets: [],
      createdAt: 1000,
    },
    {
      id: 'db-2',
      name: 'Board 2',
      background: 'bg-slate-900',
      widgets: [],
      createdAt: 2000,
    },
    {
      id: 'db-3',
      name: 'Board 3',
      background: 'bg-slate-900',
      widgets: [],
      createdAt: 3000,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    importSettingsRaw.current = {};
    gestureState.handlers = {};
    mockUseGesture.mockImplementation((handlers: DashboardGestureHandlers) => {
      gestureState.handlers = handlers;
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    (useAuth as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      user: { uid: 'teacher-1' },
      canAccessFeature: vi.fn((id: string) => id !== 'universal-import'),
      canAccessWidget: vi.fn().mockReturnValue(true),
    });
    (useLiveSession as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      session: null,
      students: [],
      startSession: vi.fn(),
      updateSessionConfig: vi.fn(),
      updateSessionBackground: vi.fn(),
      endSession: vi.fn(),
      removeStudent: vi.fn(),
      toggleFreezeStudent: vi.fn(),
      toggleGlobalFreeze: vi.fn(),
    });
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      activeDashboard: mockDashboards[1], // Start at middle board
      dashboards: mockDashboards,
      toasts: [],
      addWidget: mockAddWidget,
      loadDashboard: mockLoadDashboard,
      removeToast: vi.fn(),
      updateWidget: vi.fn(),
      removeWidget: vi.fn(),
      setSelectedWidgetId: vi.fn(),
      duplicateWidget: vi.fn(),
      bringToFront: vi.fn(),
      addToast: vi.fn(),
      minimizeAllWidgets: vi.fn(),
      restoreAllWidgets: vi.fn(),
      deleteAllWidgets: vi.fn(),
      zoom: 1,
      setZoom: vi.fn(),
      collectionsApi: {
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
      },
    });
  });

  describe('live widget lifecycle', () => {
    const liveSession = {
      id: 'teacher-1',
      isActive: true,
      activeWidgetId: 'live-w',
      activeWidgetType: 'poll',
      code: '123456',
      frozen: false,
      createdAt: 1,
    };
    const withSession = (endSession: () => void) =>
      (useLiveSession as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        session: liveSession,
        students: [],
        startSession: vi.fn(),
        updateSessionConfig: vi.fn(),
        updateSessionBackground: vi.fn(),
        endSession,
        removeStudent: vi.fn(),
        toggleFreezeStudent: vi.fn(),
        toggleGlobalFreeze: vi.fn(),
      });

    const boardsWith = (ids: string[]) => {
      const boards = mockDashboards.map((d, i) =>
        i === 1 ? { ...d, widgets: ids.map((id) => ({ id, type: 'poll' })) } : d
      );
      const mocked = useDashboard as unknown as ReturnType<typeof vi.fn>;
      const dash = vi.mocked(useDashboard)() as unknown as Record<
        string,
        unknown
      >;
      mocked.mockReturnValue({
        ...dash,
        activeDashboard: boards[1],
        dashboards: boards,
      });
    };

    it('ends the session when the live widget is deleted', () => {
      const endSession = vi.fn();
      withSession(endSession);
      boardsWith(['live-w']);
      renderView();
      expect(endSession).not.toHaveBeenCalled();
      window.dispatchEvent(
        new CustomEvent('spart-widget-removed', {
          detail: { id: 'live-w', boardId: mockDashboards[1].id },
        })
      );
      expect(endSession).toHaveBeenCalledTimes(1);
    });

    it('keeps the session when a copied board deletes its widget with the same id', () => {
      const endSession = vi.fn();
      withSession(endSession);
      const boards = mockDashboards.map((d) => ({
        ...d,
        widgets: [{ id: 'live-w', type: 'poll' }],
      }));
      const mocked = useDashboard as unknown as ReturnType<typeof vi.fn>;
      const dash = vi.mocked(useDashboard)() as unknown as Record<
        string,
        unknown
      >;
      mocked.mockReturnValue({
        ...dash,
        activeDashboard: boards[1],
        dashboards: boards,
      });
      renderView();
      window.dispatchEvent(
        new CustomEvent('spart-widget-removed', {
          detail: { id: 'live-w', boardId: boards[1].id },
        })
      );
      expect(endSession).not.toHaveBeenCalled();
    });

    it('keeps the session when another widget is deleted', () => {
      const endSession = vi.fn();
      withSession(endSession);
      boardsWith(['live-w', 'other']);
      renderView();
      window.dispatchEvent(
        new CustomEvent('spart-widget-removed', { detail: { id: 'other' } })
      );
      expect(endSession).not.toHaveBeenCalled();
    });
  });

  it('renders correctly', async () => {
    renderView();
    expect(await screen.findByTestId('sidebar')).toBeInTheDocument();
    expect(await screen.findByTestId('dock')).toBeInTheDocument();
  });

  it('does NOT toggle minimize on Alt + M (now handled by widgets)', () => {
    renderView();

    fireEvent.keyDown(window, { key: 'm', altKey: true });

    expect(mockLoadDashboard).not.toHaveBeenCalled();
  });

  it('navigates to previous board on Alt + Left', () => {
    renderView();
    fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });
    expect(mockLoadDashboard).toHaveBeenCalledWith('db-1');
  });

  it('navigates to next board on Alt + Right', () => {
    renderView();
    fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true });
    expect(mockLoadDashboard).toHaveBeenCalledWith('db-3');
  });

  it('skips the slide on an Alt + Right switch and slides on the next switch', () => {
    const dashboardMock = useDashboard as unknown as ReturnType<typeof vi.fn>;
    const view = renderView();
    const base = dashboardMock.mock.results[0].value as Record<string, unknown>;
    const showBoard = (board: Dashboard) => {
      dashboardMock.mockReturnValue({ ...base, activeDashboard: board });
      view.rerender(
        <DashboardContext.Provider value={legacyCtxValue}>
          <DashboardView />
        </DashboardContext.Provider>
      );
      return view.container.querySelector(`[data-board-id="${board.id}"]`);
    };

    fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true });
    expect(mockLoadDashboard).toHaveBeenCalledWith('db-3');
    const keyboardCanvas = showBoard(mockDashboards[2]);
    expect(keyboardCanvas).not.toBeNull();
    expect(keyboardCanvas?.className).not.toContain('animate-slide-left-in');
    expect(keyboardCanvas?.className).not.toContain('animate-slide-right-in');
    expect(keyboardCanvas?.className).not.toContain('animate-fade-in');

    const pointerCanvas = showBoard(mockDashboards[0]);
    expect(pointerCanvas?.className).toContain('animate-slide-right-in');
  });

  it('triggers minimize all on Shift + Escape', () => {
    const mockMinimizeAll = vi.fn();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      activeDashboard: mockDashboards[1],
      dashboards: mockDashboards,
      minimizeAllWidgets: mockMinimizeAll,
      restoreAllWidgets: vi.fn(),
      loadDashboard: mockLoadDashboard,
      toasts: [],
      zoom: 1,
      setZoom: vi.fn(),
      collectionsApi: {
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
      },
    });

    renderView();
    fireEvent.keyDown(window, { key: 'Escape', shiftKey: true });
    expect(mockMinimizeAll).toHaveBeenCalled();
  });

  it('triggers delete all on Shift + Delete', async () => {
    const mockDeleteAll = vi.fn();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      activeDashboard: mockDashboards[1],
      dashboards: mockDashboards,
      deleteAllWidgets: mockDeleteAll,
      loadDashboard: mockLoadDashboard,
      toasts: [],
      zoom: 1,
      setZoom: vi.fn(),
      collectionsApi: {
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
      },
    });

    renderView();
    fireEvent.keyDown(window, { key: 'Delete', shiftKey: true });
    await waitFor(() => expect(mockDeleteAll).toHaveBeenCalled());
  });

  it('wraps around when navigating at boundaries', () => {
    const collectionsStub = {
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
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      activeDashboard: mockDashboards[0],
      dashboards: mockDashboards,
      toasts: [],
      addWidget: mockAddWidget,
      loadDashboard: mockLoadDashboard,
      removeToast: vi.fn(),
      minimizeAllWidgets: vi.fn(),
      restoreAllWidgets: vi.fn(),
      deleteAllWidgets: vi.fn(),
      zoom: 1,
      setZoom: vi.fn(),
      collectionsApi: collectionsStub,
    });

    const { unmount } = renderView();
    fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });
    expect(mockLoadDashboard).toHaveBeenCalledWith('db-3');
    unmount();

    mockLoadDashboard.mockClear();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      activeDashboard: mockDashboards[2],
      dashboards: mockDashboards,
      toasts: [],
      addWidget: mockAddWidget,
      loadDashboard: mockLoadDashboard,
      removeToast: vi.fn(),
      minimizeAllWidgets: vi.fn(),
      restoreAllWidgets: vi.fn(),
      deleteAllWidgets: vi.fn(),
      zoom: 1,
      setZoom: vi.fn(),
      collectionsApi: collectionsStub,
    });

    renderView();
    fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true });
    expect(mockLoadDashboard).toHaveBeenCalledWith('db-1');
  });

  it('calls addWidget with correct config when spart-sticker with url is dropped', () => {
    const { container } = renderView();

    const dashboardRoot = container.querySelector('#dashboard-root');
    if (!dashboardRoot) throw new Error('Dashboard root not found');

    const spartStickerData = JSON.stringify({
      icon: 'Share2',
      color: 'green',
      label: 'SHARE',
      url: 'https://example.com/custom-sticker.png',
    });

    const dataTransfer = {
      getData: vi.fn((type: string) => {
        if (type === 'application/spart-sticker') return spartStickerData;
        return '';
      }),
    };

    fireEvent.drop(dashboardRoot, {
      clientX: 500,
      clientY: 500,
      dataTransfer,
    });

    expect(mockAddWidget).toHaveBeenCalledWith(
      'sticker',
      expect.objectContaining({
        config: expect.objectContaining({
          icon: undefined,
          url: 'https://example.com/custom-sticker.png',
          color: 'green',
          label: 'SHARE',
        }),
      })
    );
  });

  it('calls addWidget with icon when spart-sticker WITHOUT url is dropped', () => {
    const { container } = renderView();

    const dashboardRoot = container.querySelector('#dashboard-root');
    if (!dashboardRoot) throw new Error('Dashboard root not found');

    const spartStickerData = JSON.stringify({
      icon: 'Share2',
      color: 'green',
      label: 'SHARE',
    });

    const dataTransfer = {
      getData: vi.fn((type: string) => {
        if (type === 'application/spart-sticker') return spartStickerData;
        return '';
      }),
    };

    fireEvent.drop(dashboardRoot, {
      clientX: 500,
      clientY: 500,
      dataTransfer,
    });

    expect(mockAddWidget).toHaveBeenCalledWith(
      'sticker',
      expect.objectContaining({
        config: expect.objectContaining({
          icon: 'Share2',
          url: undefined,
          color: 'green',
          label: 'SHARE',
        }),
      })
    );
  });

  it('calls addWidget with correct config when application/sticker is dropped with valid ratio', () => {
    renderView();
    const root = document.getElementById('dashboard-root');
    if (!root) throw new Error('Root not found');
    expect(root).toBeInTheDocument();

    const dataTransfer = {
      types: ['application/sticker'],
      getData: vi.fn((type) => {
        if (type === 'application/sticker')
          return JSON.stringify({
            url: 'https://example.com/sticker.png',
            ratio: 2,
          });
        return '';
      }),
    };

    const dropEvent = Object.assign(new Event('drop', { bubbles: true }), {
      clientX: 500,
      clientY: 500,
      dataTransfer,
    });
    fireEvent(root, dropEvent);

    expect(mockAddWidget).toHaveBeenCalledWith(
      'sticker',
      expect.objectContaining({
        x: 500 - 200 / 2, // 400
        y: 500 - 100 / 2, // 450
        w: 200,
        h: 100,
        config: expect.objectContaining({
          url: 'https://example.com/sticker.png',
          rotation: 0,
        }),
      })
    );
  });

  it('calls addWidget with fallback ratio when application/sticker is dropped with missing/null ratio', () => {
    renderView();
    const root = document.getElementById('dashboard-root');
    if (!root) throw new Error('Root not found');

    const dataTransfer = {
      types: ['application/sticker'],
      getData: vi.fn((type) => {
        if (type === 'application/sticker')
          return JSON.stringify({
            url: 'https://example.com/sticker2.png',
            ratio: null,
          });
        return '';
      }),
    };

    const dropEvent = Object.assign(new Event('drop', { bubbles: true }), {
      clientX: 500,
      clientY: 500,
      dataTransfer,
    });
    fireEvent(root, dropEvent);

    expect(mockAddWidget).toHaveBeenCalledWith(
      'sticker',
      expect.objectContaining({
        x: 500 - 200 / 2, // 400
        y: 500 - 200 / 2, // 400
        w: 200,
        h: 200,
        config: expect.objectContaining({
          url: 'https://example.com/sticker2.png',
          rotation: 0,
        }),
      })
    );
  });

  it('calls addWidget with fallback ratio when application/sticker is dropped with invalid ratio (e.g. 0)', () => {
    renderView();
    const root = document.getElementById('dashboard-root');
    if (!root) throw new Error('Root not found');

    const dataTransfer = {
      types: ['application/sticker'],
      getData: vi.fn((type) => {
        if (type === 'application/sticker')
          return JSON.stringify({
            url: 'https://example.com/sticker3.png',
            ratio: 0,
          });
        return '';
      }),
    };

    const dropEvent = Object.assign(new Event('drop', { bubbles: true }), {
      clientX: 500,
      clientY: 500,
      dataTransfer,
    });
    fireEvent(root, dropEvent);

    expect(mockAddWidget).toHaveBeenCalledWith(
      'sticker',
      expect.objectContaining({
        x: 500 - 200 / 2, // 400
        y: 500 - 200 / 2, // 400
        w: 200,
        h: 200,
        config: expect.objectContaining({
          url: 'https://example.com/sticker3.png',
          rotation: 0,
        }),
      })
    );
  });

  it('unprojects the drop point through the current zoom when placing a spart-sticker', () => {
    Object.defineProperty(window, 'innerWidth', {
      value: 1024,
      writable: true,
    });
    Object.defineProperty(window, 'innerHeight', {
      value: 768,
      writable: true,
    });

    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      activeDashboard: mockDashboards[1],
      dashboards: mockDashboards,
      toasts: [],
      addWidget: mockAddWidget,
      loadDashboard: mockLoadDashboard,
      removeToast: vi.fn(),
      updateWidget: vi.fn(),
      removeWidget: vi.fn(),
      duplicateWidget: vi.fn(),
      bringToFront: vi.fn(),
      addToast: vi.fn(),
      minimizeAllWidgets: vi.fn(),
      restoreAllWidgets: vi.fn(),
      deleteAllWidgets: vi.fn(),
      zoom: 2,
      setZoom: vi.fn(),
      collectionsApi: {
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
      },
    });

    const { container } = renderView();
    const dashboardRoot = container.querySelector('#dashboard-root');
    if (!dashboardRoot) throw new Error('Dashboard root not found');

    const spartStickerData = JSON.stringify({
      icon: 'Share2',
      color: 'green',
      label: 'SHARE',
      url: 'https://example.com/custom-sticker.png',
    });
    const dataTransfer = {
      getData: vi.fn((type: string) => {
        if (type === 'application/spart-sticker') return spartStickerData;
        return '';
      }),
    };

    const dropEvent = Object.assign(new Event('drop', { bubbles: true }), {
      clientX: 500,
      clientY: 500,
      dataTransfer,
    });
    fireEvent(dashboardRoot, dropEvent);

    expect(mockAddWidget).toHaveBeenCalledWith(
      'sticker',
      expect.objectContaining({ x: 431, y: 367 })
    );
  });

  it('unprojects the drop point through the current zoom when placing an application/sticker', () => {
    Object.defineProperty(window, 'innerWidth', {
      value: 1024,
      writable: true,
    });
    Object.defineProperty(window, 'innerHeight', {
      value: 768,
      writable: true,
    });

    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      activeDashboard: mockDashboards[1],
      dashboards: mockDashboards,
      toasts: [],
      addWidget: mockAddWidget,
      loadDashboard: mockLoadDashboard,
      removeToast: vi.fn(),
      updateWidget: vi.fn(),
      removeWidget: vi.fn(),
      duplicateWidget: vi.fn(),
      bringToFront: vi.fn(),
      addToast: vi.fn(),
      minimizeAllWidgets: vi.fn(),
      restoreAllWidgets: vi.fn(),
      deleteAllWidgets: vi.fn(),
      zoom: 2,
      setZoom: vi.fn(),
      collectionsApi: {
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
      },
    });

    renderView();
    const root = document.getElementById('dashboard-root');
    if (!root) throw new Error('Root not found');

    const dataTransfer = {
      types: ['application/sticker'],
      getData: vi.fn((type) => {
        if (type === 'application/sticker')
          return JSON.stringify({
            url: 'https://example.com/sticker.png',
            ratio: 2,
          });
        return '';
      }),
    };
    const dropEvent = Object.assign(new Event('drop', { bubbles: true }), {
      clientX: 500,
      clientY: 500,
      dataTransfer,
    });
    fireEvent(root, dropEvent);

    expect(mockAddWidget).toHaveBeenCalledWith(
      'sticker',
      expect.objectContaining({ x: 406, y: 392, w: 200, h: 100 })
    );
  });

  it('unprojects the drop point through the current zoom when placing a dropped PDF', async () => {
    Object.defineProperty(window, 'innerWidth', {
      value: 1024,
      writable: true,
    });
    Object.defineProperty(window, 'innerHeight', {
      value: 768,
      writable: true,
    });
    mockUploadAndRegisterPdf.mockResolvedValue({
      id: 'pdf-1',
      storageUrl: 'https://example.com/doc.pdf',
      name: 'doc.pdf',
    });

    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      activeDashboard: mockDashboards[1],
      dashboards: mockDashboards,
      toasts: [],
      addWidget: mockAddWidget,
      loadDashboard: mockLoadDashboard,
      removeToast: vi.fn(),
      updateWidget: vi.fn(),
      removeWidget: vi.fn(),
      duplicateWidget: vi.fn(),
      bringToFront: vi.fn(),
      addToast: vi.fn(),
      minimizeAllWidgets: vi.fn(),
      restoreAllWidgets: vi.fn(),
      deleteAllWidgets: vi.fn(),
      zoom: 2,
      setZoom: vi.fn(),
      collectionsApi: {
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
      },
    });

    const { container } = renderView();
    const dashboardRoot = container.querySelector('#dashboard-root');
    if (!dashboardRoot) throw new Error('Dashboard root not found');

    const pdfFile = new File(['%PDF-1.4'], 'doc.pdf', {
      type: 'application/pdf',
    });
    const dataTransfer = { files: [pdfFile], getData: vi.fn(() => '') };
    const dropEvent = Object.assign(new Event('drop', { bubbles: true }), {
      clientX: 500,
      clientY: 500,
      dataTransfer,
    });
    fireEvent(dashboardRoot, dropEvent);

    await waitFor(() =>
      expect(mockAddWidget).toHaveBeenCalledWith(
        'pdf',
        expect.objectContaining({ x: 206, y: 67, w: 600, h: 750 })
      )
    );
  });

  const dropNotebook = () => {
    (useAuth as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      user: { uid: 'teacher-1' },
      canAccessFeature: vi.fn((id: string) => id !== 'universal-import'),
      canAccessWidget: vi.fn().mockReturnValue(true),
      featurePermissions: [],
      selectedBuildings: [],
    });
    const { container } = renderView();
    const dashboardRoot = container.querySelector('#dashboard-root');
    if (!dashboardRoot) throw new Error('Dashboard root not found');
    const drop = Object.assign(
      new Event('drop', { bubbles: true, cancelable: true }),
      {
        clientX: 500,
        clientY: 500,
        dataTransfer: {
          files: [new File(['x'], 'lesson.notebook')],
          getData: vi.fn(() => ''),
        },
      }
    );
    fireEvent(dashboardRoot, drop);
    return drop;
  };

  it('places a dropped notebook, loading its reader without a page reload', async () => {
    notebookImport.importNotebookFile.mockResolvedValue({
      parsed: { pages: [] },
      summary: {},
    });

    expect(dropNotebook().defaultPrevented).toBe(true);

    await waitFor(() =>
      expect(mockAddWidget).toHaveBeenCalledWith(
        'smartNotebook',
        expect.objectContaining({
          config: expect.objectContaining({ activeNotebookId: 'nb-1' }),
        })
      )
    );
    expect(notebookImport.loadingOptionalChunk).toEqual([true]);
  });

  it('opens Import at the drop point instead of placing a PDF when universal-import is on', () => {
    Object.defineProperty(window, 'innerWidth', {
      value: 1024,
      writable: true,
    });
    Object.defineProperty(window, 'innerHeight', {
      value: 768,
      writable: true,
    });
    (useAuth as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      user: { uid: 'teacher-1' },
      canAccessFeature: vi.fn().mockReturnValue(true),
      canAccessWidget: vi.fn().mockReturnValue(true),
    });
    const request = renderHook(() => useImportScreenRequest());
    const { container } = renderView();
    const dashboardRoot = container.querySelector('#dashboard-root');
    if (!dashboardRoot) throw new Error('Dashboard root not found');
    const pdfFile = new File(['%PDF-1.4'], 'doc.pdf', {
      type: 'application/pdf',
    });
    const dropEvent = Object.assign(new Event('drop', { bubbles: true }), {
      clientX: 500,
      clientY: 500,
      dataTransfer: { files: [pdfFile], getData: vi.fn(() => '') },
    });
    fireEvent(dashboardRoot, dropEvent);
    expect(mockAddWidget).not.toHaveBeenCalled();
    expect(request.result.current).toMatchObject({
      source: { file: pdfFile },
      dropPoint: { x: expect.any(Number), y: expect.any(Number) },
    });
    act(() => closeImportScreen());
  });

  it('says course import is off when a course export is dropped without it', () => {
    importSettingsRaw.current = { sources: { course: { enabled: false } } };
    const addToast = vi.fn();
    const dashboard = (
      useDashboard as unknown as () => Record<string, unknown>
    )();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      ...dashboard,
      addToast,
    });
    const { container } = renderView();
    const dashboardRoot = container.querySelector('#dashboard-root');
    if (!dashboardRoot) throw new Error('Dashboard root not found');
    const courseFile = new File(['x'], 'biology.imscc');
    const dropEvent = Object.assign(new Event('drop', { bubbles: true }), {
      clientX: 500,
      clientY: 500,
      dataTransfer: { files: [courseFile], getData: vi.fn(() => '') },
    });
    fireEvent(dashboardRoot, dropEvent);
    expect(addToast).toHaveBeenCalledWith(
      '“biology.imscc” can’t be imported. Course import is turned off.',
      'info'
    );
    expect(mockAddWidget).not.toHaveBeenCalled();
  });

  it('stays quiet about a dropped course export when only board drop import is off', () => {
    const addToast = vi.fn();
    const dashboard = (
      useDashboard as unknown as () => Record<string, unknown>
    )();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      ...dashboard,
      addToast,
    });
    const { container } = renderView();
    const dashboardRoot = container.querySelector('#dashboard-root');
    if (!dashboardRoot) throw new Error('Dashboard root not found');
    const dropEvent = Object.assign(new Event('drop', { bubbles: true }), {
      clientX: 500,
      clientY: 500,
      dataTransfer: {
        files: [new File(['x'], 'biology.imscc')],
        getData: vi.fn(() => ''),
      },
    });
    fireEvent(dashboardRoot, dropEvent);
    expect(addToast).not.toHaveBeenCalled();
  });

  it('stays quiet about a dropped course export without the course import preview', () => {
    importSettingsRaw.current = { sources: { course: { enabled: false } } };
    const addToast = vi.fn();
    const dashboard = (
      useDashboard as unknown as () => Record<string, unknown>
    )();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      ...dashboard,
      addToast,
    });
    (useAuth as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      user: { uid: 'teacher-1' },
      canAccessFeature: vi.fn(
        (id: string) =>
          id !== 'universal-import' && id !== 'import-schoology-course'
      ),
      canAccessWidget: vi.fn().mockReturnValue(true),
    });
    const { container } = renderView();
    const dashboardRoot = container.querySelector('#dashboard-root');
    if (!dashboardRoot) throw new Error('Dashboard root not found');
    const dropEvent = Object.assign(new Event('drop', { bubbles: true }), {
      clientX: 500,
      clientY: 500,
      dataTransfer: {
        files: [new File(['x'], 'biology.imscc')],
        getData: vi.fn(() => ''),
      },
    });
    fireEvent(dashboardRoot, dropEvent);
    expect(addToast).not.toHaveBeenCalled();
  });

  it('leaves text dropped into a dialog field to that field when universal-import is on', () => {
    (useAuth as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      user: { uid: 'teacher-1' },
      canAccessFeature: vi.fn().mockReturnValue(true),
      canAccessWidget: vi.fn().mockReturnValue(true),
    });
    const request = renderHook(() => useImportScreenRequest());
    const { container } = renderView();
    const dashboardRoot = container.querySelector('#dashboard-root');
    if (!dashboardRoot) throw new Error('Dashboard root not found');
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const field = document.createElement('textarea');
    dialog.appendChild(field);
    dashboardRoot.appendChild(dialog);
    const dropEvent = Object.assign(new Event('drop', { bubbles: true }), {
      clientX: 10,
      clientY: 10,
      dataTransfer: {
        files: [],
        types: ['text/plain'],
        getData: vi.fn((t: string) => (t === 'text/plain' ? 'moved text' : '')),
      },
    });
    fireEvent(field, dropEvent);
    expect(request.result.current).toBeNull();
  });

  it('ignores swipe gestures that occur while a widget drag is active', () => {
    const mockUpdateWidget = vi.fn();
    const mockMinimizeAllWidgets = vi.fn();

    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      activeDashboard: {
        ...mockDashboards[1],
        widgets: [
          {
            id: 'widget-1',
            type: 'clock',
            maximized: false,
          },
        ],
      },
      dashboards: mockDashboards,
      toasts: [],
      addWidget: mockAddWidget,
      loadDashboard: mockLoadDashboard,
      removeToast: vi.fn(),
      updateWidget: mockUpdateWidget,
      removeWidget: vi.fn(),
      duplicateWidget: vi.fn(),
      bringToFront: vi.fn(),
      addToast: vi.fn(),
      minimizeAllWidgets: mockMinimizeAllWidgets,
      restoreAllWidgets: vi.fn(),
      deleteAllWidgets: vi.fn(),
      setSelectedWidgetId: vi.fn(),
      updateDashboardSettings: vi.fn(),
      updateDashboard: vi.fn(),
      zoom: 1,
      setZoom: vi.fn(),
      collectionsApi: {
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
      },
    });

    renderView();
    mockUpdateWidget.mockClear();
    mockMinimizeAllWidgets.mockClear();
    mockLoadDashboard.mockClear();
    const widget = document.createElement('div');
    widget.className = 'widget';
    widget.dataset.widgetId = 'widget-1';

    document.body.classList.add('is-dragging-widget');
    gestureState.handlers.onDrag?.({
      first: true,
      last: false,
      swipe: [0, 0],
      direction: [0, 1],
      delta: [0, 20],
      movement: [0, 20],
      touches: 2,
      initial: [100, 100],
      event: new PointerEvent('pointermove', { bubbles: true }),
    });
    document.body.classList.remove('is-dragging-widget');

    const gestureEndEvent = new PointerEvent('pointerup', { bubbles: true });
    Object.defineProperty(gestureEndEvent, 'target', {
      value: widget,
    });

    gestureState.handlers.onDrag?.({
      first: false,
      last: true,
      swipe: [0, 0],
      direction: [0, 1],
      delta: [0, 60],
      movement: [0, 120],
      touches: 0,
      initial: [100, 100],
      event: gestureEndEvent,
    });

    expect(mockUpdateWidget).not.toHaveBeenCalled();
    expect(mockMinimizeAllWidgets).not.toHaveBeenCalled();
    expect(mockLoadDashboard).not.toHaveBeenCalled();
  });

  describe('two-finger swipe-down no longer minimizes (SWIPE_MINIMIZE_ENABLED)', () => {
    const mockUpdateWidget = vi.fn();
    const mockMinimizeAllWidgets = vi.fn();

    const swipeDown = (target: EventTarget | null) => {
      const moveEvent = new PointerEvent('pointermove', { bubbles: true });
      Object.defineProperty(moveEvent, 'target', { value: target });
      gestureState.handlers.onDrag?.({
        first: true,
        last: false,
        swipe: [0, 0],
        direction: [0, 1],
        delta: [0, 20],
        movement: [0, 20],
        touches: 2,
        initial: [100, 100],
        event: moveEvent,
      });

      const endEvent = new PointerEvent('pointerup', { bubbles: true });
      Object.defineProperty(endEvent, 'target', { value: target });
      gestureState.handlers.onDrag?.({
        first: false,
        last: true,
        swipe: [0, 0],
        direction: [0, 1],
        delta: [0, 60],
        movement: [0, 120],
        touches: 0,
        initial: [100, 100],
        event: endEvent,
      });
    };

    const mockCtx = (maximized: boolean) => ({
      activeDashboard: {
        ...mockDashboards[1],
        widgets: [{ id: 'widget-1', type: 'clock', maximized }],
      },
      dashboards: mockDashboards,
      toasts: [],
      addWidget: mockAddWidget,
      loadDashboard: mockLoadDashboard,
      removeToast: vi.fn(),
      updateWidget: mockUpdateWidget,
      removeWidget: vi.fn(),
      duplicateWidget: vi.fn(),
      bringToFront: vi.fn(),
      addToast: vi.fn(),
      minimizeAllWidgets: mockMinimizeAllWidgets,
      restoreAllWidgets: vi.fn(),
      deleteAllWidgets: vi.fn(),
      setSelectedWidgetId: vi.fn(),
      updateDashboardSettings: vi.fn(),
      zoom: 1,
      setZoom: vi.fn(),
      collectionsApi: {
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
      },
    });

    beforeEach(() => {
      mockUpdateWidget.mockClear();
      mockMinimizeAllWidgets.mockClear();
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
        mockCtx(false)
      );
    });

    it('does not minimize the widget the swipe lands on', () => {
      renderView();
      mockUpdateWidget.mockClear();

      const widget = document.createElement('div');
      widget.className = 'widget';
      widget.dataset.widgetId = 'widget-1';
      swipeDown(widget);

      expect(mockUpdateWidget).not.toHaveBeenCalled();
    });

    it('does not minimize every widget when the swipe lands on the background', () => {
      const { container } = renderView();
      mockMinimizeAllWidgets.mockClear();

      swipeDown(container.querySelector('#dashboard-root'));

      expect(mockMinimizeAllWidgets).not.toHaveBeenCalled();
    });

    it('still restores a maximized widget on swipe down', () => {
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
        mockCtx(true)
      );
      renderView();
      mockUpdateWidget.mockClear();

      const widget = document.createElement('div');
      widget.className = 'widget';
      widget.dataset.widgetId = 'widget-1';
      swipeDown(widget);

      expect(mockUpdateWidget).toHaveBeenCalledWith('widget-1', {
        maximized: false,
      });
    });
  });

  describe('touch-origin tracking resets between gestures', () => {
    const touch = (
      el: HTMLElement,
      type: string,
      touchCount: number,
      target: HTMLElement
    ) => {
      const evt = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(evt, 'touches', {
        value: new Array(touchCount).fill({}),
      });
      Object.defineProperty(evt, 'target', { value: target });
      el.dispatchEvent(evt);
      return evt;
    };

    it('does not inherit a scrollable origin from the previous gesture', () => {
      const { container } = renderView();
      const root = container.querySelector('#dashboard-root') as HTMLElement;

      const scrollable = document.createElement('div');
      scrollable.style.overflowY = 'auto';
      Object.defineProperty(scrollable, 'scrollHeight', { value: 500 });
      Object.defineProperty(scrollable, 'clientHeight', { value: 100 });
      root.appendChild(scrollable);

      touch(root, 'touchstart', 1, scrollable);
      expect(touch(root, 'touchmove', 1, scrollable).defaultPrevented).toBe(
        false
      );
      touch(root, 'touchend', 0, scrollable);

      touch(root, 'touchstart', 2, root);
      expect(touch(root, 'touchmove', 2, root).defaultPrevented).toBe(true);
    });
  });

  describe('widget-keyboard-action dispatches correct widgetId when a child element is focused', () => {
    const WIDGET_ID = 'widget-focused-child';

    let widgetRoot: HTMLDivElement;
    let childButton: HTMLButtonElement;

    beforeEach(() => {
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        activeDashboard: {
          ...mockDashboards[1],
          widgets: [
            {
              id: WIDGET_ID,
              type: 'clock',
              x: 100,
              y: 100,
              w: 200,
              h: 200,
              z: 1,
              flipped: false,
              config: {},
            },
          ],
        },
        dashboards: mockDashboards,
        toasts: [],
        addWidget: mockAddWidget,
        loadDashboard: mockLoadDashboard,
        removeToast: vi.fn(),
        updateWidget: vi.fn(),
        removeWidget: vi.fn(),
        duplicateWidget: vi.fn(),
        bringToFront: vi.fn(),
        addToast: vi.fn(),
        minimizeAllWidgets: vi.fn(),
        restoreAllWidgets: vi.fn(),
        deleteAllWidgets: vi.fn(),
        setSelectedWidgetId: vi.fn(),
        updateDashboardSettings: vi.fn(),
        zoom: 1,
        setZoom: vi.fn(),
        collectionsApi: {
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
        },
      });

      widgetRoot = document.createElement('div');
      widgetRoot.className = 'widget';
      widgetRoot.setAttribute('data-widget-id', WIDGET_ID);
      widgetRoot.setAttribute('tabindex', '0');

      childButton = document.createElement('button');
      childButton.setAttribute('type', 'button');
      childButton.textContent = 'Widget Action';
      widgetRoot.appendChild(childButton);

      document.body.appendChild(widgetRoot);

      childButton.focus();
    });

    afterEach(() => {
      if (widgetRoot.parentNode) {
        widgetRoot.parentNode.removeChild(widgetRoot);
      }
    });

    it('dispatches Escape action with correct widgetId when child is focused', () => {
      renderView();

      const dispatched: CustomEvent[] = [];
      const handler = (e: Event) => dispatched.push(e as CustomEvent);
      window.addEventListener('widget-keyboard-action', handler);

      expect(document.activeElement).toBe(childButton);
      expect(childButton.getAttribute('data-widget-id')).toBeNull();

      fireEvent.keyDown(window, { key: 'Escape' });

      window.removeEventListener('widget-keyboard-action', handler);

      expect(dispatched).toHaveLength(1);
      const detail0 = (
        dispatched[0] as CustomEvent<{ widgetId: string; key: string }>
      ).detail;
      expect(detail0.widgetId).toBe(WIDGET_ID);
      expect(detail0.key).toBe('Escape');
    });

    it('dispatches Delete action with correct widgetId when child is focused', () => {
      renderView();

      const dispatched: CustomEvent[] = [];
      const handler = (e: Event) => dispatched.push(e as CustomEvent);
      window.addEventListener('widget-keyboard-action', handler);

      expect(document.activeElement).toBe(childButton);
      expect(childButton.getAttribute('data-widget-id')).toBeNull();

      fireEvent.keyDown(window, { key: 'Delete' });

      window.removeEventListener('widget-keyboard-action', handler);

      expect(dispatched).toHaveLength(1);
      const detail1 = (
        dispatched[0] as CustomEvent<{ widgetId: string; key: string }>
      ).detail;
      expect(detail1.widgetId).toBe(WIDGET_ID);
      expect(detail1.key).toBe('Delete');
    });

    it('dispatches Pin action with correct widgetId when child is focused (Alt+P)', () => {
      renderView();

      const dispatched: CustomEvent[] = [];
      const handler = (e: Event) => dispatched.push(e as CustomEvent);
      window.addEventListener('widget-keyboard-action', handler);

      expect(document.activeElement).toBe(childButton);
      expect(childButton.getAttribute('data-widget-id')).toBeNull();

      fireEvent.keyDown(window, { key: 'p', altKey: true });

      window.removeEventListener('widget-keyboard-action', handler);

      expect(dispatched).toHaveLength(1);
      const detail2 = (
        dispatched[0] as CustomEvent<{ widgetId: string; key: string }>
      ).detail;
      expect(detail2.widgetId).toBe(WIDGET_ID);
      expect(detail2.key).toBe('Pin');
    });

    it('dispatches Pin action with correct widgetId when Alt+P is pressed with CapsLock active (e.key === "P")', () => {
      renderView();

      const dispatched: CustomEvent[] = [];
      const handler = (e: Event) => dispatched.push(e as CustomEvent);
      window.addEventListener('widget-keyboard-action', handler);

      try {
        expect(document.activeElement).toBe(childButton);

        fireEvent.keyDown(window, { key: 'P', altKey: true });
      } finally {
        window.removeEventListener('widget-keyboard-action', handler);
      }

      expect(dispatched).toHaveLength(1);
      const detail = (
        dispatched[0] as CustomEvent<{ widgetId: string; key: string }>
      ).detail;
      expect(detail.widgetId).toBe(WIDGET_ID);
      expect(detail.key).toBe('Pin');
    });
  });

  describe('widget-keyboard-action targets the owning widget when focus is inside a settings-panel portal', () => {
    const TOP_WIDGET_ID = 'widget-topmost';
    const SETTINGS_WIDGET_ID = 'widget-settings-open';

    let portalRoot: HTMLDivElement;
    let portalButton: HTMLButtonElement;

    beforeEach(() => {
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        activeDashboard: {
          ...mockDashboards[1],
          widgets: [
            {
              id: TOP_WIDGET_ID,
              type: 'clock',
              x: 0,
              y: 0,
              w: 200,
              h: 200,
              z: 2,
              flipped: false,
              config: {},
            },
            {
              id: SETTINGS_WIDGET_ID,
              type: 'clock',
              x: 300,
              y: 0,
              w: 200,
              h: 200,
              z: 1,
              flipped: true,
              config: {},
            },
          ],
        },
        dashboards: mockDashboards,
        toasts: [],
        addWidget: mockAddWidget,
        loadDashboard: mockLoadDashboard,
        removeToast: vi.fn(),
        updateWidget: vi.fn(),
        removeWidget: vi.fn(),
        duplicateWidget: vi.fn(),
        bringToFront: vi.fn(),
        addToast: vi.fn(),
        minimizeAllWidgets: vi.fn(),
        restoreAllWidgets: vi.fn(),
        deleteAllWidgets: vi.fn(),
        setSelectedWidgetId: vi.fn(),
        updateDashboardSettings: vi.fn(),
        zoom: 1,
        setZoom: vi.fn(),
        collectionsApi: {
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
        },
      });

      portalRoot = document.createElement('div');
      portalRoot.setAttribute('data-widget-portal', '');
      portalRoot.setAttribute('data-widget-id', SETTINGS_WIDGET_ID);

      portalButton = document.createElement('button');
      portalButton.setAttribute('type', 'button');
      portalButton.textContent = 'Show seconds';
      portalRoot.appendChild(portalButton);

      document.body.appendChild(portalRoot);
      portalButton.focus();
    });

    afterEach(() => {
      if (portalRoot.parentNode) {
        portalRoot.parentNode.removeChild(portalRoot);
      }
    });

    it('dispatches Escape to the widget whose settings panel owns the focused control, not the topmost widget', () => {
      renderView();

      const dispatched: CustomEvent[] = [];
      const handler = (e: Event) => dispatched.push(e as CustomEvent);
      window.addEventListener('widget-keyboard-action', handler);

      expect(document.activeElement).toBe(portalButton);

      fireEvent.keyDown(window, { key: 'Escape' });

      window.removeEventListener('widget-keyboard-action', handler);

      expect(dispatched).toHaveLength(1);
      const detail = (
        dispatched[0] as CustomEvent<{ widgetId: string; key: string }>
      ).detail;
      expect(detail.widgetId).toBe(SETTINGS_WIDGET_ID);
    });

    it('dispatches Delete to the widget whose settings panel owns the focused control, not the topmost widget', () => {
      renderView();

      const dispatched: CustomEvent[] = [];
      const handler = (e: Event) => dispatched.push(e as CustomEvent);
      window.addEventListener('widget-keyboard-action', handler);

      fireEvent.keyDown(window, { key: 'Delete' });

      window.removeEventListener('widget-keyboard-action', handler);

      expect(dispatched).toHaveLength(1);
      const detail = (
        dispatched[0] as CustomEvent<{ widgetId: string; key: string }>
      ).detail;
      expect(detail.widgetId).toBe(SETTINGS_WIDGET_ID);
    });

    it('dispatches Pin (Alt+P) to the widget whose settings panel owns the focused control, not the topmost widget', () => {
      renderView();

      const dispatched: CustomEvent[] = [];
      const handler = (e: Event) => dispatched.push(e as CustomEvent);
      window.addEventListener('widget-keyboard-action', handler);

      fireEvent.keyDown(window, { key: 'p', altKey: true });

      window.removeEventListener('widget-keyboard-action', handler);

      expect(dispatched).toHaveLength(1);
      const detail = (
        dispatched[0] as CustomEvent<{ widgetId: string; key: string }>
      ).detail;
      expect(detail.widgetId).toBe(SETTINGS_WIDGET_ID);
    });
  });

  describe('widget-keyboard-action falls back to the topmost widget when focus is inside a portal with no data-widget-id', () => {
    const TOP_WIDGET_ID = 'widget-topmost';

    let portalRoot: HTMLDivElement;
    let portalButton: HTMLButtonElement;

    beforeEach(() => {
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        activeDashboard: {
          ...mockDashboards[1],
          widgets: [
            {
              id: TOP_WIDGET_ID,
              type: 'clock',
              x: 0,
              y: 0,
              w: 200,
              h: 200,
              z: 1,
              flipped: false,
              config: {},
            },
          ],
        },
        dashboards: mockDashboards,
        toasts: [],
        addWidget: mockAddWidget,
        loadDashboard: mockLoadDashboard,
        removeToast: vi.fn(),
        updateWidget: vi.fn(),
        removeWidget: vi.fn(),
        duplicateWidget: vi.fn(),
        bringToFront: vi.fn(),
        addToast: vi.fn(),
        minimizeAllWidgets: vi.fn(),
        restoreAllWidgets: vi.fn(),
        deleteAllWidgets: vi.fn(),
        setSelectedWidgetId: vi.fn(),
        updateDashboardSettings: vi.fn(),
        zoom: 1,
        setZoom: vi.fn(),
        collectionsApi: {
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
        },
      });

      portalRoot = document.createElement('div');
      portalRoot.setAttribute('data-widget-portal', '');

      portalButton = document.createElement('button');
      portalButton.setAttribute('type', 'button');
      portalButton.textContent = 'Bold';
      portalRoot.appendChild(portalButton);

      document.body.appendChild(portalRoot);
      portalButton.focus();
    });

    afterEach(() => {
      if (portalRoot.parentNode) {
        portalRoot.parentNode.removeChild(portalRoot);
      }
    });

    it('REGRESSION: Escape with focus outside any widget dispatches nothing', () => {
      renderView();
      portalButton.blur();
      document.body.focus();
      expect(document.activeElement).not.toBe(portalButton);

      const dispatched: CustomEvent[] = [];
      const handler = (e: Event) => dispatched.push(e as CustomEvent);
      window.addEventListener('widget-keyboard-action', handler);

      fireEvent.keyDown(window, { key: 'Escape' });

      window.removeEventListener('widget-keyboard-action', handler);
      expect(dispatched).toHaveLength(0);
    });

    it('REGRESSION: Delete with focus outside any widget dispatches nothing', () => {
      renderView();
      portalButton.blur();
      document.body.focus();

      const dispatched: CustomEvent[] = [];
      const handler = (e: Event) => dispatched.push(e as CustomEvent);
      window.addEventListener('widget-keyboard-action', handler);

      fireEvent.keyDown(window, { key: 'Delete' });

      window.removeEventListener('widget-keyboard-action', handler);
      expect(dispatched).toHaveLength(0);
    });

    it('Alt+P with focus outside any widget still pins the topmost widget', () => {
      renderView();
      portalButton.blur();
      document.body.focus();

      const dispatched: CustomEvent[] = [];
      const handler = (e: Event) => dispatched.push(e as CustomEvent);
      window.addEventListener('widget-keyboard-action', handler);

      fireEvent.keyDown(window, { key: 'p', altKey: true });

      window.removeEventListener('widget-keyboard-action', handler);
      expect(dispatched).toHaveLength(1);
      const detail = (
        dispatched[0] as CustomEvent<{ widgetId: string; key: string }>
      ).detail;
      expect(detail.widgetId).toBe(TOP_WIDGET_ID);
      expect(detail.key).toBe('Pin');
    });

    it('REGRESSION: still dispatches Delete to the topmost widget instead of silently no-oping', () => {
      renderView();

      const dispatched: CustomEvent[] = [];
      const handler = (e: Event) => dispatched.push(e as CustomEvent);
      window.addEventListener('widget-keyboard-action', handler);

      expect(document.activeElement).toBe(portalButton);

      fireEvent.keyDown(window, { key: 'Delete' });

      window.removeEventListener('widget-keyboard-action', handler);

      expect(dispatched).toHaveLength(1);
      const detail = (
        dispatched[0] as CustomEvent<{ widgetId: string; key: string }>
      ).detail;
      expect(detail.widgetId).toBe(TOP_WIDGET_ID);
    });
  });

  describe('ToastContainer accessibility', () => {
    const collectionsStub = {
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

    it('announces normal toasts through a polite live region and error toasts through role="alert"', () => {
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        activeDashboard: mockDashboards[1],
        dashboards: mockDashboards,
        toasts: [
          { id: 'toast-info', message: 'Saved', type: 'info' },
          { id: 'toast-error', message: 'Save failed', type: 'error' },
        ],
        loadDashboard: mockLoadDashboard,
        removeToast: vi.fn(),
        zoom: 1,
        setZoom: vi.fn(),
        collectionsApi: collectionsStub,
      });

      renderView();

      const region = document.querySelector(
        '[data-toast-stack] [role="status"]'
      );
      expect(region).toHaveAttribute('aria-live', 'polite');
      expect(region).toHaveTextContent('Saved');
      expect(region).not.toHaveTextContent('Save failed');

      const alertToast = screen
        .getByText('Save failed')
        .closest('[role="alert"]');
      expect(alertToast).not.toBeNull();
    });

    it('closes a toast when its Dismiss control is activated', () => {
      const mockRemoveToast = vi.fn();
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        activeDashboard: mockDashboards[1],
        dashboards: mockDashboards,
        toasts: [{ id: 'toast-1', message: 'Heads up', type: 'info' }],
        loadDashboard: mockLoadDashboard,
        removeToast: mockRemoveToast,
        zoom: 1,
        setZoom: vi.fn(),
        collectionsApi: collectionsStub,
      });

      renderView();

      const dismiss = screen.getByRole('button', { name: 'Dismiss' });
      fireEvent.click(dismiss);

      expect(mockRemoveToast).toHaveBeenCalledTimes(1);
      expect(mockRemoveToast).toHaveBeenCalledWith('toast-1');
    });
  });

  describe('groupBuildMode Escape does not exit group-build when a typing field is focused', () => {
    const collectionsStub = {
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

    let inputEl: HTMLInputElement;
    const mockSetGroupBuildMode = vi.fn();
    const mockSetSelectedWidgetIds = vi.fn();

    beforeEach(() => {
      mockSetGroupBuildMode.mockClear();
      mockSetSelectedWidgetIds.mockClear();

      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        activeDashboard: mockDashboards[1],
        dashboards: mockDashboards,
        toasts: [],
        addWidget: mockAddWidget,
        loadDashboard: mockLoadDashboard,
        removeToast: vi.fn(),
        updateWidget: vi.fn(),
        removeWidget: vi.fn(),
        duplicateWidget: vi.fn(),
        bringToFront: vi.fn(),
        addToast: vi.fn(),
        minimizeAllWidgets: vi.fn(),
        restoreAllWidgets: vi.fn(),
        deleteAllWidgets: vi.fn(),
        setSelectedWidgetId: vi.fn(),
        zoom: 1,
        setZoom: vi.fn(),
        groupBuildMode: true,
        setGroupBuildMode: mockSetGroupBuildMode,
        selectedWidgetIds: [],
        setSelectedWidgetIds: mockSetSelectedWidgetIds,
        collectionsApi: collectionsStub,
      });

      inputEl = document.createElement('input');
      inputEl.type = 'text';
      document.body.appendChild(inputEl);
      inputEl.focus();
    });

    afterEach(() => {
      if (inputEl.parentNode) {
        inputEl.parentNode.removeChild(inputEl);
      }
    });

    it('should NOT call setGroupBuildMode when Escape is pressed inside an input', () => {
      renderView();

      expect(document.activeElement).toBe(inputEl);

      fireEvent.keyDown(window, { key: 'Escape' });

      expect(mockSetGroupBuildMode).not.toHaveBeenCalled();
      expect(mockSetSelectedWidgetIds).not.toHaveBeenCalled();
    });

    it('should NOT call setGroupBuildMode when Escape is pressed inside a textarea', () => {
      if (inputEl.parentNode) inputEl.parentNode.removeChild(inputEl);
      const textarea = document.createElement('textarea');
      document.body.appendChild(textarea);
      textarea.focus();

      renderView();

      expect(document.activeElement).toBe(textarea);
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(mockSetGroupBuildMode).not.toHaveBeenCalled();

      if (textarea.parentNode) textarea.parentNode.removeChild(textarea);
    });

    it('DOES call setGroupBuildMode when Escape is pressed with no typing field focused', () => {
      inputEl.blur();

      renderView();

      expect(
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(
          (document.activeElement as HTMLElement)?.tagName || ''
        )
      ).toBe(false);

      fireEvent.keyDown(window, { key: 'Escape' });

      expect(mockSetGroupBuildMode).toHaveBeenCalledWith(false);
      expect(mockSetSelectedWidgetIds).toHaveBeenCalledWith([]);
    });
  });

  describe('global Escape defers to an open Modal', () => {
    beforeEach(() => {
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        activeDashboard: {
          ...mockDashboards[1],
          widgets: [
            {
              id: 'widget-1',
              type: 'clock',
              x: 100,
              y: 100,
              w: 200,
              h: 200,
              z: 1,
              flipped: false,
              config: {},
            },
          ],
        },
        dashboards: mockDashboards,
        toasts: [],
        minimizeAllWidgets: vi.fn(),
        restoreAllWidgets: vi.fn(),
        loadDashboard: mockLoadDashboard,
        zoom: 1,
        setZoom: vi.fn(),
        collectionsApi: {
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
        },
      });
    });

    it('does not dispatch a widget-keyboard-action Escape while a Modal is open', async () => {
      const { incrementOpenModalCount, decrementOpenModalCount } =
        await import('@/components/common/modalStore');
      const handler = vi.fn();
      window.addEventListener('widget-keyboard-action', handler);
      incrementOpenModalCount();
      try {
        renderView();
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(handler).not.toHaveBeenCalled();
      } finally {
        decrementOpenModalCount();
        window.removeEventListener('widget-keyboard-action', handler);
      }
    });

    it('still dispatches a widget-keyboard-action Escape when no Modal is open', () => {
      const handler = vi.fn();
      window.addEventListener('widget-keyboard-action', handler);
      const root = focusWidgetRoot('widget-1');
      try {
        renderView();
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(handler).toHaveBeenCalled();
      } finally {
        root.remove();
        window.removeEventListener('widget-keyboard-action', handler);
      }
    });
  });

  describe('global Escape always dispatches widget-keyboard-action, even when a widget is flipped (settings open)', () => {
    const widgetsWithFlipped = (flipped: boolean) => [
      {
        id: 'widget-1',
        type: 'clock',
        x: 100,
        y: 100,
        w: 200,
        h: 200,
        z: 1,
        flipped,
        config: {},
      },
    ];

    const mockReturnWithWidget = (flipped: boolean, extra = {}) => ({
      activeDashboard: {
        ...mockDashboards[1],
        widgets: widgetsWithFlipped(flipped),
      },
      dashboards: mockDashboards,
      toasts: [],
      addWidget: vi.fn(),
      minimizeAllWidgets: vi.fn(),
      restoreAllWidgets: vi.fn(),
      loadDashboard: mockLoadDashboard,
      zoom: 1,
      setZoom: vi.fn(),
      removeToast: vi.fn(),
      updateWidget: vi.fn(),
      removeWidget: vi.fn(),
      duplicateWidget: vi.fn(),
      bringToFront: vi.fn(),
      addToast: vi.fn(),
      deleteAllWidgets: vi.fn(),
      collectionsApi: {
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
      },
      ...extra,
    });

    it('still dispatches a widget-keyboard-action Escape when the target widget is already flipped (settings open)', () => {
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
        mockReturnWithWidget(true)
      );
      const handler = vi.fn();
      window.addEventListener('widget-keyboard-action', handler);
      const root = focusWidgetRoot('widget-1');
      try {
        renderView();
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(handler).toHaveBeenCalled();
      } finally {
        root.remove();
        window.removeEventListener('widget-keyboard-action', handler);
      }
    });

    it('still dispatches a widget-keyboard-action Escape when the target widget is not flipped', () => {
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
        mockReturnWithWidget(false)
      );
      const handler = vi.fn();
      window.addEventListener('widget-keyboard-action', handler);
      const root = focusWidgetRoot('widget-1');
      try {
        renderView();
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(handler).toHaveBeenCalled();
      } finally {
        root.remove();
        window.removeEventListener('widget-keyboard-action', handler);
      }
    });

    it('Shift+Escape still minimizes all widgets even when the top widget is flipped (settings open)', () => {
      const minimizeAllWidgets = vi.fn();
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
        mockReturnWithWidget(true, { minimizeAllWidgets })
      );
      renderView();
      fireEvent.keyDown(window, { key: 'Escape', shiftKey: true });
      expect(minimizeAllWidgets).toHaveBeenCalledTimes(1);
    });
  });

  describe('Ctrl+/ does not open Cheat Sheet when a typing field is focused', () => {
    const collectionsStub = {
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

    let focusedEl: HTMLElement;

    afterEach(() => {
      if (focusedEl?.parentNode) focusedEl.parentNode.removeChild(focusedEl);
    });

    const setupTypingField = (el: HTMLElement) => {
      focusedEl = el;
      document.body.appendChild(el);
      el.focus();
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        activeDashboard: mockDashboards[1],
        dashboards: mockDashboards,
        toasts: [],
        addWidget: mockAddWidget,
        loadDashboard: mockLoadDashboard,
        removeToast: vi.fn(),
        updateWidget: vi.fn(),
        removeWidget: vi.fn(),
        duplicateWidget: vi.fn(),
        bringToFront: vi.fn(),
        addToast: vi.fn(),
        minimizeAllWidgets: vi.fn(),
        restoreAllWidgets: vi.fn(),
        deleteAllWidgets: vi.fn(),
        setSelectedWidgetId: vi.fn(),
        updateDashboardSettings: vi.fn(),
        zoom: 1,
        setZoom: vi.fn(),
        collectionsApi: collectionsStub,
      });
    };

    it('does NOT dispatch spart:cheatsheet-opened when Ctrl+/ is pressed inside an INPUT', () => {
      const input = document.createElement('input');
      input.type = 'text';
      setupTypingField(input);
      renderView();

      expect(document.activeElement).toBe(input);

      const openedEvents: Event[] = [];
      const spy = (e: Event) => openedEvents.push(e);
      window.addEventListener('spart:cheatsheet-opened', spy);

      fireEvent.keyDown(window, { key: '/', ctrlKey: true });

      window.removeEventListener('spart:cheatsheet-opened', spy);

      expect(openedEvents).toHaveLength(0);
    });

    it('does NOT dispatch spart:cheatsheet-opened when Ctrl+/ is pressed inside a TEXTAREA', () => {
      const textarea = document.createElement('textarea');
      setupTypingField(textarea);
      renderView();

      expect(document.activeElement).toBe(textarea);

      const openedEvents: Event[] = [];
      const spy = (e: Event) => openedEvents.push(e);
      window.addEventListener('spart:cheatsheet-opened', spy);

      fireEvent.keyDown(window, { key: '/', ctrlKey: true });

      window.removeEventListener('spart:cheatsheet-opened', spy);
      expect(openedEvents).toHaveLength(0);
    });

    it('does NOT dispatch spart:cheatsheet-opened when Ctrl+/ is pressed inside a SELECT', () => {
      const select = document.createElement('select');
      setupTypingField(select);
      renderView();

      expect(document.activeElement).toBe(select);

      const openedEvents: Event[] = [];
      const spy = (e: Event) => openedEvents.push(e);
      window.addEventListener('spart:cheatsheet-opened', spy);

      fireEvent.keyDown(window, { key: '/', ctrlKey: true });

      window.removeEventListener('spart:cheatsheet-opened', spy);
      expect(openedEvents).toHaveLength(0);
    });

    it('DOES dispatch spart:cheatsheet-opened when Ctrl+/ is pressed with no typing field focused', async () => {
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        activeDashboard: mockDashboards[1],
        dashboards: mockDashboards,
        toasts: [],
        addWidget: mockAddWidget,
        loadDashboard: mockLoadDashboard,
        removeToast: vi.fn(),
        updateWidget: vi.fn(),
        removeWidget: vi.fn(),
        duplicateWidget: vi.fn(),
        bringToFront: vi.fn(),
        addToast: vi.fn(),
        minimizeAllWidgets: vi.fn(),
        restoreAllWidgets: vi.fn(),
        deleteAllWidgets: vi.fn(),
        setSelectedWidgetId: vi.fn(),
        updateDashboardSettings: vi.fn(),
        zoom: 1,
        setZoom: vi.fn(),
        collectionsApi: collectionsStub,
      });

      renderView();

      expect(
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(
          (document.activeElement as HTMLElement)?.tagName || ''
        )
      ).toBe(false);
      expect(
        (document.activeElement as HTMLElement)?.isContentEditable
      ).toBeFalsy();

      const openedEvents: Event[] = [];
      const spy = (e: Event) => openedEvents.push(e);
      window.addEventListener('spart:cheatsheet-opened', spy);

      fireEvent.keyDown(window, { key: '/', ctrlKey: true });

      await waitFor(() => expect(openedEvents).toHaveLength(1));

      window.removeEventListener('spart:cheatsheet-opened', spy);
    });
  });

  describe('annotation overlay integration', () => {
    const collectionsStub = {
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

    const annotationCtx = (annotationActive: boolean) => {
      const undoWidgets = vi.fn();
      const redoWidgets = vi.fn();
      const undoAnnotation = vi.fn();
      const redoAnnotation = vi.fn();
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        activeDashboard: mockDashboards[1],
        dashboards: mockDashboards,
        toasts: [],
        loadDashboard: mockLoadDashboard,
        removeToast: vi.fn(),
        addToast: vi.fn(),
        setSelectedWidgetId: vi.fn(),
        zoom: 1,
        setZoom: vi.fn(),
        annotationActive,
        undoWidgets,
        redoWidgets,
        undoAnnotation,
        redoAnnotation,
        canUndoAnnotation: true,
        canRedoAnnotation: true,
        collectionsApi: collectionsStub,
      });
      return { undoWidgets, redoWidgets, undoAnnotation, redoAnnotation };
    };

    it('REGRESSION: Ctrl+Z undoes ink, not widgets, while annotating', () => {
      const { undoWidgets, undoAnnotation } = annotationCtx(true);
      renderView();
      fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
      expect(undoAnnotation).toHaveBeenCalledTimes(1);
      expect(undoWidgets).not.toHaveBeenCalled();
    });

    it('Ctrl+Shift+Z and Ctrl+Y redo ink while annotating', () => {
      const { redoWidgets, redoAnnotation } = annotationCtx(true);
      renderView();
      fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true });
      fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
      expect(redoAnnotation).toHaveBeenCalledTimes(2);
      expect(redoWidgets).not.toHaveBeenCalled();
    });

    it('Ctrl+Z still undoes widgets when the toolbar is closed', () => {
      const { undoWidgets, undoAnnotation } = annotationCtx(false);
      renderView();
      fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
      expect(undoWidgets).toHaveBeenCalledTimes(1);
      expect(undoAnnotation).not.toHaveBeenCalled();
    });

    it('REGRESSION: the ink layer is a sibling of the zoom surface, not the surface itself', () => {
      annotationCtx(true);
      const { container } = renderView();
      const surface = container.querySelector<HTMLElement>(
        '#dashboard-zoom-surface'
      );
      const ink = container.querySelector<HTMLElement>('#dashboard-ink-layer');
      expect(surface).not.toBeNull();
      expect(ink).not.toBeNull();
      expect(ink?.parentElement).toBe(surface?.parentElement);
      expect(surface?.style.zIndex).toBe('');
      expect(Number(ink?.style.zIndex)).toBe(Z_INDEX.annotationSurface);
    });

    it('the ink layer carries the same camera transform as the widget surface', () => {
      annotationCtx(true);
      const { container } = renderView();
      const surface = container.querySelector<HTMLElement>(
        '#dashboard-zoom-surface'
      );
      const ink = container.querySelector<HTMLElement>('#dashboard-ink-layer');
      expect(ink?.style.transform).toBe(surface?.style.transform);
      expect(ink?.style.transformOrigin).toBe(surface?.style.transformOrigin);
      expect(surface?.style.transform).toContain('scale(');
    });

    it('the ink layer paints over maximized widgets and under modals', () => {
      annotationCtx(true);
      const { container } = renderView();
      const surface = container.querySelector<HTMLElement>(
        '#dashboard-zoom-surface'
      );
      const ink = container.querySelector<HTMLElement>('#dashboard-ink-layer');
      if (!surface || !ink) throw new Error('zoom surface and ink layer');
      expect(surface.style.transform).not.toBe('');
      expect(
        surface.compareDocumentPosition(ink) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(Number(ink?.style.zIndex)).toBeLessThan(Z_INDEX.modal);
    });

    it('the ink layer never takes the pointer itself', () => {
      annotationCtx(true);
      const { container } = renderView();
      const ink = container.querySelector<HTMLElement>('#dashboard-ink-layer');
      expect(ink?.className).toContain('pointer-events-none');
    });

    it('leaves the zoom surface unlayered when not annotating', () => {
      annotationCtx(false);
      const { container } = renderView();
      const surface = container.querySelector<HTMLElement>(
        '#dashboard-zoom-surface'
      );
      expect(surface?.style.zIndex).toBe('');
    });

    it('REGRESSION: the ink layer is unlayered when the toolbar is closed', () => {
      annotationCtx(false);
      const { container } = renderView();
      const ink = container.querySelector<HTMLElement>('#dashboard-ink-layer');
      expect(ink).not.toBeNull();
      expect(ink?.style.zIndex).toBe('');
    });
  });

  describe('Help Center wiring', () => {
    const selectedTab = () =>
      screen
        .getAllByRole('tab')
        .find((el) => el.getAttribute('aria-selected') === 'true')?.id;

    it('opens Help on the Shortcuts tab for Ctrl+/', async () => {
      renderView();
      fireEvent.keyDown(window, { key: '/', ctrlKey: true });
      await waitFor(() => expect(selectedTab()).toBe('help-tab-shortcuts'));
    });

    it('closes Help with Ctrl+/ while the Help search box holds focus', async () => {
      renderView();
      fireEvent.keyDown(window, { key: '/', ctrlKey: true });
      await waitFor(() =>
        expect(document.activeElement).toBe(screen.getByRole('searchbox'))
      );

      fireEvent.keyDown(window, { key: '/', ctrlKey: true });
      await waitFor(() =>
        expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
      );
    });

    it('opens Help on the requested tab for the spart:open-help event', async () => {
      renderView();
      fireEvent(
        window,
        new CustomEvent('spart:open-help', {
          detail: { tab: 'guides', widgetType: 'clock' },
        })
      );
      await waitFor(() => expect(selectedTab()).toBe('help-tab-guides'));
    });
  });
});
