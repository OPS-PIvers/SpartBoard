import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Dock } from '@/components/layout/Dock';
import { useDashboard } from '@/context/useDashboard';
import { useToolVisibility } from '@/context/useToolVisibility';
import { useAuth } from '@/context/useAuth';
import { useScreenRecord } from '@/hooks/useScreenRecord';
import type { Dashboard, DockItem, WidgetData } from '@/types';

const labelRenders = vi.hoisted(() => new Map<string, number>());

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@/context/useDashboard', () => ({ useDashboard: vi.fn() }));
vi.mock('@/context/useToolVisibility', () => ({ useToolVisibility: vi.fn() }));
vi.mock('@/context/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/hooks/useScreenRecord', () => ({ useScreenRecord: vi.fn() }));
vi.mock('@/context/useCustomWidgets', () => {
  const value = { customWidgets: [] };
  return { useCustomWidgets: () => value };
});
vi.mock('@/context/useSavedWidgets', () => {
  const value = {
    savedWidgets: [],
    setPinnedToDock: vi.fn(),
    deleteSavedWidget: vi.fn(),
  };
  return { useSavedWidgets: () => value };
});
vi.mock('@/context/useDialog', () => {
  const value = { showConfirm: vi.fn() };
  return { useDialog: () => value };
});
vi.mock('@/hooks/useLiveSession', () => ({
  useLiveSession: () => ({ session: null }),
}));
vi.mock('@/hooks/useNotebookSharing', () => ({
  useNotebookSharing: () => ({ importSharedNotebookCopy: vi.fn() }),
}));
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService: null }),
}));
vi.mock('@/hooks/useCatalystSets', () => ({
  useCatalystSets: () => ({ sets: [], executeRoutine: vi.fn() }),
}));
vi.mock('@/hooks/useImageUpload', () => ({
  useImageUpload: () => ({ processAndUploadImage: vi.fn() }),
}));
vi.mock('@/components/layout/dock/DockLabel', () => ({
  DockLabel: ({ children }: { children: string }) => {
    labelRenders.set(children, (labelRenders.get(children) ?? 0) + 1);
    return <span>{children}</span>;
  },
}));

const clockWidget = (id: string, minimized = false) =>
  ({
    id,
    type: 'clock',
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    z: 1,
    minimized,
    customTitle: `Clock ${id}`,
    config: {},
  }) as unknown as WidgetData;

const note = (text: string) =>
  ({
    id: 'note',
    type: 'text',
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    z: 1,
    config: { content: text },
  }) as unknown as WidgetData;

const boardOf = (...widgets: WidgetData[]) =>
  ({ id: 'board', widgets }) as unknown as Dashboard;

const dockItems: DockItem[] = [
  { type: 'tool', toolType: 'clock' },
  { type: 'tool', toolType: 'dice' },
  { type: 'tool', toolType: 'record' },
  {
    type: 'folder',
    folder: { id: 'f1', name: 'Folder one', items: ['qr', 'poll'] },
  },
];

const auth = {
  canAccessWidget: () => true,
  canAccessFeature: () => true,
  user: { uid: 'u' },
  userGradeLevels: [],
  selectedBuildings: [],
  featurePermissions: [],
  dockPosition: 'bottom',
};

const toolVisibility = {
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
};

const recording = {
  isRecording: false,
  duration: 0,
  startRecording: vi.fn(),
  stopRecording: vi.fn(),
};

const makeDashboardValue = (activeDashboard: Dashboard) => ({
  activeDashboard,
  addWidget: vi.fn(),
  removeWidget: vi.fn(),
  removeWidgets: vi.fn(),
  updateWidget: vi.fn(),
  addToast: vi.fn(),
  setPendingLibraryShare: vi.fn(),
  isActiveBoardReadOnly: false,
  annotationActive: false,
  annotationState: { activeTool: 'select' },
});

const useBoard = (activeDashboard: Dashboard) => {
  const value = makeDashboardValue(activeDashboard);
  vi.mocked(useDashboard).mockReturnValue(
    value as unknown as ReturnType<typeof useDashboard>
  );
  return value;
};

const openDock = () =>
  fireEvent.click(screen.getByTitle('sidebar.header.openTools'));

const itemButton = (label: string) => screen.getByText(label).closest('button');

const press = (element: Element | null) => {
  if (!element) throw new Error('missing element');
  fireEvent.click(element);
};

describe('Dock items stay put while the board changes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    labelRenders.clear();
    vi.mocked(useAuth).mockReturnValue(
      auth as unknown as ReturnType<typeof useAuth>
    );
    vi.mocked(useToolVisibility).mockReturnValue(
      toolVisibility as unknown as ReturnType<typeof useToolVisibility>
    );
    vi.mocked(useScreenRecord).mockReturnValue(
      recording as unknown as ReturnType<typeof useScreenRecord>
    );
  });

  it('does not re-render items or folders for an edit to another widget', () => {
    const minimized = clockWidget('1', true);
    useBoard(boardOf(note('a'), minimized));
    const { rerender } = render(<Dock />);
    openDock();
    const before = new Map(labelRenders);
    useBoard(boardOf(note('ab'), minimized));
    rerender(<Dock />);
    useBoard(boardOf(note('abc'), minimized));
    rerender(<Dock />);

    for (const label of ['Clock', 'Dice', 'Record', 'Folder one']) {
      expect(labelRenders.get(label)).toBe(before.get(label));
    }
  });

  it('adds, restores, closes and clears with the latest board functions', () => {
    useBoard(boardOf(clockWidget('1', true), clockWidget('2', true)));
    const { rerender } = render(<Dock />);
    openDock();
    const latest = useBoard(
      boardOf(clockWidget('1', true), clockWidget('2', true))
    );
    rerender(<Dock />);

    press(itemButton('Dice'));
    expect(latest.addWidget).toHaveBeenCalledWith('dice', undefined);

    press(itemButton('Clock'));
    press(screen.getByText('Clock 2').closest('button'));
    expect(latest.updateWidget).toHaveBeenCalledWith('2', { minimized: false });

    press(screen.getAllByRole('button', { name: 'Close Widget' })[0]);
    expect(latest.removeWidget).toHaveBeenCalledWith('1');

    press(screen.getByText('Create').closest('button'));
    expect(latest.addWidget).toHaveBeenCalledWith('clock', undefined);

    press(itemButton('Clock'));
    press(screen.getByText('Clear').closest('button'));
    expect(latest.removeWidgets).toHaveBeenCalledWith(['1', '2']);
  });

  it('clears the widgets minimized after the items were first drawn', () => {
    useBoard(boardOf(clockWidget('1', true)));
    const { rerender } = render(<Dock />);
    openDock();
    const latest = useBoard(
      boardOf(clockWidget('1', true), clockWidget('3', true))
    );
    rerender(<Dock />);

    press(itemButton('Clock'));
    press(screen.getByText('Clear').closest('button'));
    expect(latest.removeWidgets).toHaveBeenCalledWith(['1', '3']);
  });

  it('records and stops with the current recording state', () => {
    useBoard(boardOf());
    const { rerender } = render(<Dock />);
    openDock();
    press(itemButton('Record'));
    expect(recording.startRecording).toHaveBeenCalledTimes(1);

    vi.mocked(useScreenRecord).mockReturnValue({
      ...recording,
      isRecording: true,
    } as unknown as ReturnType<typeof useScreenRecord>);
    rerender(<Dock />);
    press(itemButton('00:00'));
    expect(recording.stopRecording).toHaveBeenCalledTimes(1);
  });

  it('adds from a folder and removes with the current dock', () => {
    vi.useFakeTimers();
    useBoard(boardOf());
    const { rerender } = render(<Dock />);
    openDock();
    const latest = useBoard(boardOf());
    const grown = {
      ...toolVisibility,
      dockItems: [...dockItems, { type: 'tool', toolType: 'traffic' }],
      toggleToolVisibility: vi.fn(),
      moveItemOutOfFolder: vi.fn(),
    };
    vi.mocked(useToolVisibility).mockReturnValue(
      grown as unknown as ReturnType<typeof useToolVisibility>
    );
    rerender(<Dock />);

    press(itemButton('Folder one'));
    press(
      document.querySelector(
        '[data-tour="dock.folder-item"][data-tour-widget-type="qr"]'
      )
    );
    expect(latest.addWidget).toHaveBeenCalledWith('qr', undefined);

    const dice = itemButton('Dice');
    if (!dice) throw new Error('missing element');
    fireEvent.pointerDown(dice, { clientX: 0, clientY: 0 });
    act(() => {
      vi.advanceTimersByTime(700);
    });
    fireEvent.pointerUp(dice);
    act(() => {
      vi.advanceTimersByTime(600);
    });

    press(
      document.querySelector(
        '[data-tour="dock.item-remove"][data-tour-widget-type="dice"]'
      )
    );
    expect(grown.toggleToolVisibility).toHaveBeenCalledWith('dice');

    press(itemButton('Folder one'));
    press(
      document.querySelector(
        '[data-tour="dock.folder-widget-remove"][data-tour-widget-type="poll"]'
      )
    );
    expect(grown.moveItemOutOfFolder).toHaveBeenCalledWith('f1', 'poll', 5);
    vi.useRealTimers();
  });
});
