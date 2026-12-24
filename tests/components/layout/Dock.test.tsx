import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Dock } from '@/components/layout/Dock';
import { Z_INDEX } from '@/config/zIndex';
import { clearTourHidden, setTourHidden } from '@/context/dashboardCanvasStore';
import {
  cancelImportHandoff,
  completeImportHandoff,
  resetImportHandoffsForTest,
  takeImportHandoff,
} from '@/components/import/importHandoff';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) =>
      opts?.defaultValue ?? key,
  }),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: vi.fn(),
}));

vi.mock('@/context/useToolVisibility', () => ({
  useToolVisibility: vi.fn(),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: vi.fn(),
}));

vi.mock('@/context/useCustomWidgets', () => ({
  useCustomWidgets: vi.fn(),
}));

vi.mock('@/context/useSavedWidgets', () => ({
  useSavedWidgets: vi.fn(),
}));

vi.mock('@/context/useDialog', () => ({
  useDialog: vi.fn(),
}));

vi.mock('@/hooks/useLiveSession', () => ({
  useLiveSession: vi.fn(),
}));

vi.mock('@/hooks/useClickOutside', () => ({
  useClickOutside: vi.fn(),
}));

vi.mock('@/hooks/useDragScroll', () => ({
  useDragScroll: vi.fn(),
}));

vi.mock('@/hooks/useScreenRecord', () => ({
  useScreenRecord: vi.fn(),
}));

vi.mock('@/hooks/useNotebookSharing', () => ({
  useNotebookSharing: vi.fn(),
}));

vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: vi.fn(),
}));

vi.mock('@/hooks/useCatalystSets', () => ({
  useCatalystSets: vi.fn(),
}));

vi.mock('@/hooks/useImageUpload', () => ({
  useImageUpload: vi.fn(),
}));

vi.mock('@/utils/widgetDragFlag', () => ({
  beginWidgetDrag: vi.fn(),
  endWidgetDrag: vi.fn(),
}));

const { mockGetLocalTimestampForFilename } = vi.hoisted(() => ({
  mockGetLocalTimestampForFilename: vi.fn<() => string>(),
}));

vi.mock('@/utils/localDate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/localDate')>();
  mockGetLocalTimestampForFilename.mockImplementation(
    actual.getLocalTimestampForFilename
  );
  return {
    ...actual,
    getLocalTimestampForFilename: mockGetLocalTimestampForFilename,
  };
});

vi.mock('@/components/layout/dock/WidgetLibrary', () => {
  const WidgetLibraryMock = React.forwardRef<HTMLDivElement>(() => (
    <div data-testid="widget-library" />
  ));
  WidgetLibraryMock.displayName = 'WidgetLibrary';
  return { WidgetLibrary: WidgetLibraryMock };
});

vi.mock('@/components/layout/dock/ToolDockItem', () => ({
  ToolDockItem: ({
    tool,
    minimizedWidgets,
  }: {
    tool: { type: string; label: string };
    minimizedWidgets?: unknown[];
  }) => (
    <button
      data-testid={`dock-item-${tool.type}`}
      data-minimized={minimizedWidgets?.length ?? 0}
    >
      {tool.label}
    </button>
  ),
}));

vi.mock('@/components/layout/dock/FolderItem', () => ({
  FolderItem: () => <div data-testid="folder-item" />,
}));

vi.mock('@/components/layout/dock/DockIcon', () => ({
  DockIcon: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="dock-icon">{children}</div>
  ),
}));

vi.mock('@/components/layout/dock/DockLabel', () => ({
  DockLabel: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));

vi.mock('@/components/layout/dock/QuickAccessButton', () => ({
  QuickAccessButton: () => <div data-testid="quick-access-button" />,
}));

vi.mock('@/components/layout/dock/SavedWidgetDockItem', () => ({
  SavedWidgetDockItem: () => <div data-testid="saved-widget-dock-item" />,
}));

vi.mock('@/components/layout/dock/RenameFolderModal', () => ({
  RenameFolderModal: () => <div data-testid="rename-folder-modal" />,
}));

vi.mock('@/components/layout/dock/MagicLayoutModal', () => ({
  MagicLayoutModal: () => <div data-testid="magic-layout-modal" />,
}));

vi.mock('@/components/layout/dock/SmartPastePickerModal', () => ({
  SmartPastePickerModal: () => <div data-testid="smart-paste-picker-modal" />,
}));

vi.mock('@/components/layout/dock/UrlPickerModal', () => ({
  UrlPickerModal: () => <div data-testid="url-picker-modal" />,
}));

vi.mock('@/components/layout/dock/ImagePastePickerModal', () => ({
  ImagePastePickerModal: () => <div data-testid="image-paste-picker-modal" />,
}));

vi.mock('@/components/layout/dock/VideoPastePickerModal', () => ({
  VideoPastePickerModal: ({
    onSelect,
  }: {
    onSelect: (type: 'embed' | 'video-activity') => void;
  }) => (
    <div data-testid="video-paste-picker-modal">
      <button onClick={() => onSelect('embed')}>pick-embed</button>
      <button onClick={() => onSelect('video-activity')}>pick-va</button>
    </div>
  ),
}));

vi.mock('@/components/layout/RemoteControlMenu', () => ({
  default: () => <div data-testid="remote-control-menu" />,
}));

vi.mock('@/components/widgets/Catalyst/CatalystSetPickerPopover', () => ({
  CatalystSetPickerPopover: () => (
    <div data-testid="catalyst-set-picker-popover" />
  ),
}));

vi.mock('@/components/common/GlassCard', () => {
  const GlassCardMock = React.forwardRef<
    HTMLDivElement,
    React.HTMLAttributes<HTMLDivElement> & {
      children?: React.ReactNode;
      globalStyle?: unknown;
      transparency?: number;
      allowInvisible?: boolean;
      cornerRadius?: unknown;
    }
  >(({ children, className, style }, ref) => (
    <div ref={ref} className={className} style={style}>
      {children}
    </div>
  ));
  GlassCardMock.displayName = 'GlassCard';
  return { GlassCard: GlassCardMock };
});

vi.mock('@dnd-kit/core', () => ({
  DndContext: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  closestCenter: vi.fn(),
  rectIntersection: vi.fn(() => []),
  MouseSensor: vi.fn(),
  TouchSensor: vi.fn(),
  useSensor: vi.fn(),
  useSensors: vi.fn(() => []),
  DragOverlay: () => null,
}));

vi.mock('@dnd-kit/sortable', () => ({
  SortableContext: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  horizontalListSortingStrategy: vi.fn(),
  verticalListSortingStrategy: vi.fn(),
  arrayMove: vi.fn(),
}));

import { useDashboard } from '@/context/useDashboard';
import { useToolVisibility } from '@/context/useToolVisibility';
import { useAuth } from '@/context/useAuth';
import { useCustomWidgets } from '@/context/useCustomWidgets';
import { useSavedWidgets } from '@/context/useSavedWidgets';
import { useDialog } from '@/context/useDialog';
import { useLiveSession } from '@/hooks/useLiveSession';
import { useScreenRecord } from '@/hooks/useScreenRecord';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { useCatalystSets } from '@/hooks/useCatalystSets';
import { useImageUpload } from '@/hooks/useImageUpload';
import { useNotebookSharing } from '@/hooks/useNotebookSharing';
import type { DockFolder } from '@/types';

type MockDockItem =
  { type: 'tool'; toolType: string } | { type: 'folder'; folder: DockFolder };

function setupMocks({
  canAccessWidget = vi.fn().mockReturnValue(true),
  canAccessFeature = vi.fn().mockReturnValue(true),
  featurePermissions = [] as { widgetType: string }[],
  dockItems = [] as MockDockItem[],
  addWidget = vi.fn(),
  removeWidget = vi.fn(),
  annotationActive = false,
  annotationTool = 'pen',
  activeDashboard = null,
  isActiveBoardReadOnly = false,
  addToast = vi.fn(),
}: {
  canAccessWidget?: ReturnType<typeof vi.fn>;
  canAccessFeature?: ReturnType<typeof vi.fn>;
  featurePermissions?: { widgetType: string }[];
  dockItems?: MockDockItem[];
  addWidget?: ReturnType<typeof vi.fn>;
  removeWidget?: ReturnType<typeof vi.fn>;
  annotationActive?: boolean;
  annotationTool?: string;
  activeDashboard?: unknown;
  isActiveBoardReadOnly?: boolean;
  addToast?: ReturnType<typeof vi.fn>;
} = {}) {
  vi.mocked(useDashboard).mockReturnValue({
    addWidget,
    removeWidget,
    removeWidgets: vi.fn(),
    activeDashboard,
    isActiveBoardReadOnly,
    updateWidget: vi.fn(),
    addToast,
    setPendingLibraryShare: vi.fn(),
    annotationActive,
    annotationState: { activeTool: annotationTool },
  } as unknown as ReturnType<typeof useDashboard>);

  vi.mocked(useToolVisibility).mockReturnValue({
    visibleTools: [],
    dockItems,
    libraryOrder: [],
    reorderDockItems: vi.fn(),
    toggleToolVisibility: vi.fn(),
    reorderLibrary: vi.fn(),
    addFolder: vi.fn(),
    renameFolder: vi.fn(),
    deleteFolder: vi.fn(),
    addItemToFolder: vi.fn(),
    moveItemOutOfFolder: vi.fn(),
    reorderFolderItems: vi.fn(),
  } as unknown as ReturnType<typeof useToolVisibility>);

  vi.mocked(useAuth).mockReturnValue({
    canAccessWidget,
    canAccessFeature,
    user: { uid: 'test-uid', email: 'test@test.com' },
    userGradeLevels: [],
    selectedBuildings: [],
    featurePermissions,
    dockPosition: 'bottom',
  } as unknown as ReturnType<typeof useAuth>);

  vi.mocked(useCustomWidgets).mockReturnValue({
    customWidgets: [],
  } as unknown as ReturnType<typeof useCustomWidgets>);

  vi.mocked(useSavedWidgets).mockReturnValue({
    savedWidgets: [],
    setPinnedToDock: vi.fn(),
    deleteSavedWidget: vi.fn(),
  } as unknown as ReturnType<typeof useSavedWidgets>);

  vi.mocked(useDialog).mockReturnValue({
    showConfirm: vi.fn(),
  } as unknown as ReturnType<typeof useDialog>);

  vi.mocked(useLiveSession).mockReturnValue({
    session: null,
    students: [],
  } as unknown as ReturnType<typeof useLiveSession>);

  vi.mocked(useScreenRecord).mockReturnValue({
    isRecording: false,
    duration: 0,
    startRecording: vi.fn(),
    stopRecording: vi.fn(),
  } as unknown as ReturnType<typeof useScreenRecord>);

  vi.mocked(useGoogleDrive).mockReturnValue({
    driveService: null,
    isConnected: false,
  } as unknown as ReturnType<typeof useGoogleDrive>);

  vi.mocked(useCatalystSets).mockReturnValue({
    sets: [],
    executeRoutine: vi.fn(),
  } as unknown as ReturnType<typeof useCatalystSets>);

  vi.mocked(useImageUpload).mockReturnValue({
    processAndUploadImage: vi.fn(),
  } as unknown as ReturnType<typeof useImageUpload>);

  vi.mocked(useNotebookSharing).mockReturnValue({
    importSharedNotebookCopy: vi.fn(),
  } as unknown as ReturnType<typeof useNotebookSharing>);
}

function expandDock() {
  const openButton = screen.getByTitle('sidebar.header.openTools');
  fireEvent.click(openButton);
}

describe('Dock – InternalToolType permission gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('uses the Widgets-page doc for Record once one exists', () => {
    const canAccessWidget = vi
      .fn()
      .mockImplementation((type: string) => type !== 'record');
    const canAccessFeature = vi.fn().mockReturnValue(true);

    setupMocks({
      canAccessWidget,
      canAccessFeature,
      featurePermissions: [{ widgetType: 'record' }],
      dockItems: [{ type: 'tool', toolType: 'record' }],
    });

    render(<Dock />);
    expandDock();

    expect(screen.queryByTestId('dock-item-record')).not.toBeInTheDocument();
    expect(canAccessFeature).not.toHaveBeenCalledWith('screen-recording');
  });

  it('falls back to the screen-recording flag when Record has no Widgets-page doc', () => {
    const canAccessWidget = vi.fn().mockReturnValue(true);
    const canAccessFeature = vi
      .fn()
      .mockImplementation((feature: string) => feature !== 'screen-recording');

    setupMocks({
      canAccessWidget,
      canAccessFeature,
      dockItems: [{ type: 'tool', toolType: 'record' }],
    });

    render(<Dock />);
    expandDock();

    expect(screen.queryByTestId('dock-item-record')).not.toBeInTheDocument();
  });

  it('shows Record when its Widgets-page doc grants access', () => {
    const canAccessWidget = vi.fn().mockReturnValue(true);
    const canAccessFeature = vi.fn().mockReturnValue(false);

    setupMocks({
      canAccessWidget,
      canAccessFeature,
      featurePermissions: [{ widgetType: 'record' }],
      dockItems: [{ type: 'tool', toolType: 'record' }],
    });

    render(<Dock />);
    expandDock();

    expect(screen.getByTestId('dock-item-record')).toBeInTheDocument();
  });

  it('shows a regular widget button when canAccessWidget returns true', () => {
    const canAccessWidget = vi.fn().mockReturnValue(true);
    const canAccessFeature = vi.fn().mockReturnValue(true);

    setupMocks({
      canAccessWidget,
      canAccessFeature,
      dockItems: [{ type: 'tool', toolType: 'clock' }],
    });

    render(<Dock />);
    expandDock();

    expect(screen.getByTestId('dock-item-clock')).toBeInTheDocument();
  });

  it('hides a regular widget button when canAccessWidget returns false', () => {
    const canAccessWidget = vi.fn().mockImplementation((type: string) => {
      if (type === 'clock') return false;
      return true;
    });
    const canAccessFeature = vi.fn().mockReturnValue(true);

    setupMocks({
      canAccessWidget,
      canAccessFeature,
      dockItems: [{ type: 'tool', toolType: 'clock' }],
    });

    render(<Dock />);
    expandDock();

    expect(screen.queryByTestId('dock-item-clock')).not.toBeInTheDocument();
  });

  it('renders a folder when at least one of its items is accessible', () => {
    const canAccessWidget = vi.fn().mockImplementation((type: string) => {
      if (type === 'time-tool') return false;
      return true;
    });
    const canAccessFeature = vi.fn().mockReturnValue(true);
    const folder: DockFolder = {
      id: 'folder-1',
      name: 'My Folder',
      items: ['clock', 'time-tool'],
    };

    setupMocks({
      canAccessWidget,
      canAccessFeature,
      dockItems: [{ type: 'folder', folder }],
    });

    render(<Dock />);
    expandDock();

    expect(screen.getByTestId('folder-item')).toBeInTheDocument();
  });

  it('hides a folder entirely when every one of its items is inaccessible', () => {
    const canAccessWidget = vi.fn().mockReturnValue(false);
    const canAccessFeature = vi.fn().mockReturnValue(false);
    const folder: DockFolder = {
      id: 'folder-1',
      name: 'My Folder',
      items: ['clock', 'time-tool'],
    };

    setupMocks({
      canAccessWidget,
      canAccessFeature,
      dockItems: [{ type: 'folder', folder }],
    });

    render(<Dock />);
    expandDock();

    expect(screen.queryByTestId('folder-item')).not.toBeInTheDocument();
  });
});

describe('Dock smart-paste – processAndUploadImage is not a spurious dep', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does NOT remove/re-add the paste listener when processAndUploadImage identity changes', () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    setupMocks();

    const fnA = vi.fn();
    vi.mocked(useImageUpload).mockReturnValue({
      processAndUploadImage: fnA,
      uploading: false,
    });

    const { rerender } = render(<Dock />);

    const addCountAfterMount = addSpy.mock.calls.filter(
      ([event]) => event === 'paste'
    ).length;
    expect(addCountAfterMount).toBe(1);

    const removeCountAfterMount = removeSpy.mock.calls.filter(
      ([event]) => event === 'paste'
    ).length;
    expect(removeCountAfterMount).toBe(0);

    addSpy.mockClear();
    removeSpy.mockClear();

    const fnB = vi.fn();
    vi.mocked(useImageUpload).mockReturnValue({
      processAndUploadImage: fnB,
      uploading: false,
    });

    rerender(<Dock />);

    const removeCountAfterRerender = removeSpy.mock.calls.filter(
      ([event]) => event === 'paste'
    ).length;
    const addCountAfterRerender = addSpy.mock.calls.filter(
      ([event]) => event === 'paste'
    ).length;

    expect(removeCountAfterRerender).toBe(0);
    expect(addCountAfterRerender).toBe(0);
    // Spies are restored by the afterEach above (vi.restoreAllMocks).
  });
});

describe('Dock screen-record – startRecording identity is stable across unrelated re-renders', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does NOT remove/re-add the spart-screen-record-toggle listener when startRecording identity is stable', () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    setupMocks();

    const stableStartRecording = vi.fn();
    const stableStopRecording = vi.fn();
    vi.mocked(useScreenRecord).mockReturnValue({
      isRecording: false,
      duration: 0,
      startRecording: stableStartRecording,
      stopRecording: stableStopRecording,
      error: null,
    });

    const { rerender } = render(<Dock />);

    const addToggleAfterMount = addSpy.mock.calls.filter(
      ([event]) => event === 'spart-screen-record-toggle'
    ).length;
    const addQueryAfterMount = addSpy.mock.calls.filter(
      ([event]) => event === 'spart-screen-record-query'
    ).length;
    expect(addToggleAfterMount).toBe(1);
    expect(addQueryAfterMount).toBe(1);

    expect(
      removeSpy.mock.calls.filter(
        ([event]) => event === 'spart-screen-record-toggle'
      ).length
    ).toBe(0);

    addSpy.mockClear();
    removeSpy.mockClear();

    vi.mocked(useScreenRecord).mockReturnValue({
      isRecording: false,
      duration: 0,
      startRecording: stableStartRecording, // same reference
      stopRecording: stableStopRecording, // same reference
      error: null,
    });

    rerender(<Dock />);

    const removeToggleAfterRerender = removeSpy.mock.calls.filter(
      ([event]) => event === 'spart-screen-record-toggle'
    ).length;
    const removeQueryAfterRerender = removeSpy.mock.calls.filter(
      ([event]) => event === 'spart-screen-record-query'
    ).length;
    const addToggleAfterRerender = addSpy.mock.calls.filter(
      ([event]) => event === 'spart-screen-record-toggle'
    ).length;
    const addQueryAfterRerender = addSpy.mock.calls.filter(
      ([event]) => event === 'spart-screen-record-query'
    ).length;

    expect(removeToggleAfterRerender).toBe(0);
    expect(removeQueryAfterRerender).toBe(0);
    expect(addToggleAfterRerender).toBe(0);
    expect(addQueryAfterRerender).toBe(0);
  });

  it('passes a stable onError reference to useScreenRecord across unrelated re-renders', () => {
    setupMocks();

    const capturedOnError: Array<unknown> = [];
    vi.mocked(useScreenRecord).mockImplementation((opts = {}) => {
      capturedOnError.push(opts.onError);
      return {
        isRecording: false,
        duration: 0,
        startRecording: vi.fn(),
        stopRecording: vi.fn(),
        error: null,
      };
    });

    const { rerender } = render(<Dock />);
    rerender(<Dock />);

    expect(capturedOnError.length).toBeGreaterThanOrEqual(2);
    expect(capturedOnError[0]).toBe(capturedOnError[1]);
  });
});

describe('Dock smart-paste – SELECT element is excluded from paste interception', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does NOT intercept a paste event whose target is a SELECT element', () => {
    const addWidgetSpy = vi.fn();
    const addToastSpy = vi.fn();

    setupMocks();

    vi.mocked(useAuth).mockReturnValue({
      canAccessWidget: vi.fn().mockReturnValue(true),
      canAccessFeature: vi.fn().mockReturnValue(true),
      user: { uid: 'test-uid', email: 'test@test.com' },
      userGradeLevels: [],
      selectedBuildings: [],
      featurePermissions: [],
      dockPosition: 'bottom',
    } as unknown as ReturnType<typeof useAuth>);

    vi.mocked(useDashboard).mockReturnValue({
      addWidget: addWidgetSpy,
      removeWidget: vi.fn(),
      removeWidgets: vi.fn(),
      visibleTools: [],
      dockItems: [],
      reorderDockItems: vi.fn(),
      activeDashboard: null,
      updateWidget: vi.fn(),
      toggleToolVisibility: vi.fn(),
      reorderLibrary: vi.fn(),
      libraryOrder: [],
      addFolder: vi.fn(),
      renameFolder: vi.fn(),
      deleteFolder: vi.fn(),
      addItemToFolder: vi.fn(),
      moveItemOutOfFolder: vi.fn(),
      reorderFolderItems: vi.fn(),
      addToast: addToastSpy,
      setPendingLibraryShare: vi.fn(),
    } as unknown as ReturnType<typeof useDashboard>);

    render(<Dock />);

    const selectEl = document.createElement('select');
    document.body.appendChild(selectEl);

    const pasteHandlers: EventListenerOrEventListenerObject[] = [];
    const origAdd = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation(
      (
        type: string,
        handler: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions
      ) => {
        if (type === 'paste') pasteHandlers.push(handler);
        origAdd(type, handler, options);
      }
    );

    const { unmount } = render(<Dock />);

    expect(pasteHandlers.length).toBe(1);

    const fakeEvent = {
      target: selectEl,
      defaultPrevented: false,
      clipboardData: {
        files: { length: 0 },
        getData: () => 'https://youtu.be/dQw4w9WgXcQ',
      },
      preventDefault: vi.fn(),
    } as unknown as ClipboardEvent;

    const handler = pasteHandlers[0];
    if (typeof handler === 'function') {
      handler(fakeEvent);
    } else {
      handler.handleEvent(fakeEvent);
    }

    expect(addWidgetSpy).not.toHaveBeenCalled();
    expect(addToastSpy).not.toHaveBeenCalled();

    document.body.removeChild(selectEl);
    unmount();
  });
});

describe('Dock screen-record – recording filename uses local time, not UTC', () => {
  const originalCreateObjectURL = URL.createObjectURL.bind(URL);
  const originalRevokeObjectURL = URL.revokeObjectURL.bind(URL);

  beforeEach(() => {
    vi.clearAllMocks();
    URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('names the downloaded recording using getLocalTimestampForFilename(), not a raw UTC ISO string', () => {
    setupMocks();

    mockGetLocalTimestampForFilename.mockReturnValue('2026-03-05T23-45-00');

    let capturedOnSuccess: ((blob: Blob) => void) | undefined;
    vi.mocked(useScreenRecord).mockImplementation((opts = {}) => {
      capturedOnSuccess = opts.onSuccess;
      return {
        isRecording: false,
        duration: 0,
        startRecording: vi.fn(),
        stopRecording: vi.fn(),
        error: null,
      };
    });

    const anchors: HTMLAnchorElement[] = [];
    const realCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag) => {
      const el = realCreateElement(tag);
      if (tag === 'a') anchors.push(el as HTMLAnchorElement);
      return el;
    });

    render(<Dock />);
    expect(capturedOnSuccess).toBeDefined();

    act(() => {
      capturedOnSuccess?.(new Blob(['x'], { type: 'video/webm' }));
    });

    expect(anchors.length).toBeGreaterThan(0);
    expect(anchors[anchors.length - 1].download).toBe(
      'SPART-Board-Recording-2026-03-05T23-45-00.webm'
    );
  });
});

describe('Dock – annotation overlay guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function pasteText(text: string) {
    const event = new Event('paste', { bubbles: true }) as ClipboardEvent;
    Object.defineProperty(event, 'clipboardData', {
      value: { getData: () => text, files: [] },
    });
    act(() => {
      window.dispatchEvent(event);
    });
  }

  it('smart-paste still adds a widget when the overlay is closed', () => {
    const addWidget = vi.fn();
    setupMocks({ addWidget, annotationActive: false });
    render(<Dock />);
    pasteText('https://example.com/photo.png');
    expect(addWidget).toHaveBeenCalledTimes(1);
  });

  it('REGRESSION: a text paste while annotating never reaches smart paste', () => {
    const addWidget = vi.fn();
    setupMocks({ addWidget, annotationActive: true });
    render(<Dock />);
    pasteText('https://example.com/photo.png');
    expect(addWidget).not.toHaveBeenCalled();
  });

  it('REGRESSION: the dock drops pointer events while a drawing tool is armed', () => {
    setupMocks({ annotationActive: true, annotationTool: 'pen' });
    const { container } = render(<Dock />);
    const shell = container.querySelector<HTMLElement>(
      '[style*="pointer-events"]'
    );
    expect(shell?.style.pointerEvents).toBe('none');
  });

  it('keeps the dock clickable when the Select tool is armed', () => {
    setupMocks({ annotationActive: true, annotationTool: 'select' });
    const { container } = render(<Dock />);
    const shell = container.querySelector<HTMLElement>(
      '[style*="pointer-events"]'
    );
    expect(shell).toBeNull();
  });

  it('marks the dock inert and fades it while a drawing tool is armed', () => {
    setupMocks({ annotationActive: true, annotationTool: 'pen' });
    render(<Dock />);
    const shell = screen.getByTestId('dock');
    expect(shell).toHaveAttribute('inert');
    expect(shell).not.toHaveAttribute('aria-disabled');
    expect(shell.style.opacity).toBe('0.4');
    expect(shell.style.pointerEvents).toBe('none');
  });

  it('drops the inert state once Select is armed', () => {
    setupMocks({ annotationActive: true, annotationTool: 'select' });
    render(<Dock />);
    const shell = screen.getByTestId('dock');
    expect(shell).not.toHaveAttribute('inert');
    expect(shell.style.opacity).toBe('1');
  });

  it('REGRESSION: the dock outranks the ink layer while annotating', () => {
    setupMocks({ annotationActive: true, annotationTool: 'select' });
    render(<Dock />);
    const shell = screen.getByTestId('dock');
    expect(Number(shell.style.zIndex)).toBeGreaterThan(
      Z_INDEX.annotationSurface
    );
    expect(shell.style.pointerEvents).not.toBe('none');
  });

  it('lifts the dock while a drawing tool is armed too, and not when closed', () => {
    setupMocks({ annotationActive: true, annotationTool: 'pen' });
    const { unmount } = render(<Dock />);
    expect(Number(screen.getByTestId('dock').style.zIndex)).toBe(
      Z_INDEX.annotationChromeLift
    );
    unmount();
    setupMocks({ annotationActive: false, annotationTool: 'select' });
    render(<Dock />);
    expect(screen.getByTestId('dock').style.zIndex).toBe('');
  });
});

describe('Dock smart-paste – two-column lists become flashcards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const paste = (plain: string, html = '') => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: { length: 0 },
        getData: (type: string) => (type === 'text/html' ? html : plain),
      },
    });
    act(() => {
      document.body.dispatchEvent(event);
    });
  };

  it('opens a Flashcards widget on the pasted cards', () => {
    const addWidget = vi.fn();
    setupMocks({ addWidget });
    render(<Dock />);

    paste('hola\thello\nadiós\tgoodbye');

    expect(addWidget).toHaveBeenCalledTimes(1);
    expect(addWidget).toHaveBeenCalledWith('flashcards', {
      config: { view: 'library', pasteDraftId: expect.any(String) },
    });
  });
});

describe('Dock smart-paste – YouTube links offer Embed or Video Activity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetImportHandoffsForTest();
  });

  const pasteText = (text: string) => {
    const event = new Event('paste', { bubbles: true }) as ClipboardEvent;
    Object.defineProperty(event, 'clipboardData', {
      value: { getData: () => text, files: [] },
    });
    act(() => {
      window.dispatchEvent(event);
    });
  };
  const YT = 'https://youtu.be/dQw4w9WgXcQ?t=5';

  it('shows the picker instead of adding an Embed', () => {
    const addWidget = vi.fn();
    setupMocks({ addWidget });
    render(<Dock />);
    pasteText(YT);
    expect(addWidget).not.toHaveBeenCalled();
    expect(screen.getByTestId('video-paste-picker-modal')).toBeInTheDocument();
  });

  it('Embed adds the same Embed widget as before', () => {
    const addWidget = vi.fn();
    setupMocks({ addWidget });
    render(<Dock />);
    pasteText(YT);
    fireEvent.click(screen.getByText('pick-embed'));
    expect(addWidget).toHaveBeenCalledWith('embed', {
      config: { url: 'https://www.youtube.com/embed/dQw4w9WgXcQ', mode: 'url' },
    });
  });

  it('Video Activity adds the widget and hands it the pasted link with its start time', () => {
    const addWidget = vi.fn();
    setupMocks({ addWidget, activeDashboard: { id: 'b1', widgets: [] } });
    render(<Dock />);
    pasteText(YT);
    fireEvent.click(screen.getByText('pick-va'));
    expect(addWidget).toHaveBeenCalledWith('video-activity', {
      id: expect.any(String),
    });
    const [, { id }] = addWidget.mock.calls[0] as [string, { id: string }];
    expect(takeImportHandoff(id)).toMatchObject({
      widgetType: 'video-activity',
      target: 'videoActivity',
      source: { url: YT },
    });
  });

  it('takes the new Video Activity widget back when its editor closes with nothing saved', () => {
    const addWidget = vi.fn();
    const removeWidget = vi.fn();
    setupMocks({
      addWidget,
      removeWidget,
      activeDashboard: { id: 'b1', widgets: [] },
    });
    render(<Dock />);
    pasteText(YT);
    fireEvent.click(screen.getByText('pick-va'));
    const [, { id }] = addWidget.mock.calls[0] as [string, { id: string }];
    cancelImportHandoff(id);
    expect(removeWidget).toHaveBeenCalledExactlyOnceWith(id);
  });

  it('keeps the new Video Activity widget once its activity is saved', () => {
    const addWidget = vi.fn();
    const removeWidget = vi.fn();
    setupMocks({
      addWidget,
      removeWidget,
      activeDashboard: { id: 'b1', widgets: [] },
    });
    render(<Dock />);
    pasteText(YT);
    fireEvent.click(screen.getByText('pick-va'));
    const [, { id }] = addWidget.mock.calls[0] as [string, { id: string }];
    completeImportHandoff(id);
    expect(removeWidget).not.toHaveBeenCalled();
  });

  it('adds https:// to a pasted link with no scheme', () => {
    const addWidget = vi.fn();
    setupMocks({ addWidget, activeDashboard: { id: 'b1', widgets: [] } });
    render(<Dock />);
    pasteText('youtu.be/dQw4w9WgXcQ?t=5');
    fireEvent.click(screen.getByText('pick-va'));
    const [, { id }] = addWidget.mock.calls[0] as [string, { id: string }];
    expect(takeImportHandoff(id)).toMatchObject({
      source: { url: 'https://youtu.be/dQw4w9WgXcQ?t=5' },
    });
  });

  it.each([
    ['a read-only board', { id: 'b1', widgets: [] }, true],
    ['no active board', null, false],
  ])(
    'Video Activity adds nothing and offers no handoff on %s',
    (_n, board, ro) => {
      const addWidget = vi.fn();
      const addToast = vi.fn();
      setupMocks({
        addWidget,
        addToast,
        activeDashboard: board,
        isActiveBoardReadOnly: ro,
      });
      render(<Dock />);
      pasteText(YT);
      fireEvent.click(screen.getByText('pick-va'));
      expect(addWidget).not.toHaveBeenCalled();
      expect(addToast).toHaveBeenCalledWith(
        'Open one of your own boards to import.',
        'error'
      );
    }
  );

  it('adds an Embed straight away without Video Activity access', () => {
    const addWidget = vi.fn();
    setupMocks({
      addWidget,
      canAccessWidget: vi.fn((t: string) => t !== 'video-activity'),
    });
    render(<Dock />);
    pasteText(YT);
    expect(screen.queryByTestId('video-paste-picker-modal')).toBeNull();
    expect(addWidget).toHaveBeenCalledWith('embed', expect.anything());
  });

  it.each([
    'https://www.youtube.com/embed/videoseries?list=PL1234567890',
    'https://www.youtube.com/embed/live_stream?channel=UC1234567890',
  ])('sends a playlist or live-stream embed (%s) straight to Embed', (url) => {
    const addWidget = vi.fn();
    setupMocks({ addWidget });
    render(<Dock />);
    pasteText(url);
    expect(screen.queryByTestId('video-paste-picker-modal')).toBeNull();
    expect(addWidget).toHaveBeenCalledWith('embed', expect.anything());
  });

  it('keeps other Embed links (Vimeo) going straight to Embed', () => {
    const addWidget = vi.fn();
    setupMocks({ addWidget });
    render(<Dock />);
    pasteText('https://vimeo.com/76979871');
    expect(screen.queryByTestId('video-paste-picker-modal')).toBeNull();
    expect(addWidget).toHaveBeenCalledWith('embed', expect.anything());
  });
});

describe('Dock – live tour hidden widgets', () => {
  afterEach(() => clearTourHidden());

  it('leaves tour-hidden widgets out of the minimized badge', () => {
    setupMocks({
      dockItems: [{ type: 'tool', toolType: 'clock' }],
      activeDashboard: {
        id: 'b1',
        widgets: [
          { id: 'mine', type: 'clock', minimized: true },
          { id: 'kept', type: 'clock', minimized: true },
        ],
      },
    });
    render(<Dock />);
    expandDock();
    const item = screen.getByTestId('dock-item-clock');
    expect(item).toHaveAttribute('data-minimized', '2');
    act(() => setTourHidden(['mine']));
    expect(item).toHaveAttribute('data-minimized', '1');
    act(() => clearTourHidden());
    expect(item).toHaveAttribute('data-minimized', '2');
  });
});
