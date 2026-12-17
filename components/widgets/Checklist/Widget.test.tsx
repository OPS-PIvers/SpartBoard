/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { ChecklistWidget } from './Widget';
import { ChecklistImportActionsField } from './settingsFields';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import { useDashboard } from '@/context/useDashboard';
import { DashboardContextValue } from '@/context/DashboardContextValue';
import { WidgetData, ChecklistConfig } from '@/types';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';

// Mock dependencies
vi.mock('@/context/useDashboard');
vi.mock('lucide-react', () => ({
  CheckSquare: () => <div data-testid="check-square" />,
  Square: () => <div data-testid="square" />,
  Circle: () => <div data-testid="circle" />,
  CheckCircle2: () => <div data-testid="check-circle-2" />,
  ListPlus: () => <div data-testid="list-plus" />,
  Plus: () => <div />,
  Type: () => <div />,
  Users: () => <div />,
  RefreshCw: () => <div />,
  BookOpen: () => <div />,
  Trash2: () => <div data-testid="trash-2" />,
  Palette: () => <div data-testid="palette" />,
  Target: () => <div />,
  ChevronDown: () => <div />,
  Pencil: () => <div data-testid="pencil" />,
  Link2: () => <div data-testid="link-2" />,
}));
// Class groups default OFF here, so these suites keep asserting the
// pre-feature behaviour (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D23).
// Flip `gate.enabled` inside a test to exercise the feature.
const gate = vi.hoisted(() => ({ enabled: false }));
vi.mock('@/hooks/useRosterGroupsGate', () => ({
  useRosterGroupsGate: () => gate.enabled,
}));
const board = vi.hoisted(() => ({ readOnly: false }));
const linkOpen = vi.hoisted(() => ({
  addWidget: vi.fn(),
  bringToFront: vi.fn(),
  updateWidget: vi.fn(),
  addToast: vi.fn(),
}));
vi.mock('@/context/dashboardCanvasStore', () => ({
  useIsActiveBoardReadOnly: () => board.readOnly,
  useDashboardActions: () => linkOpen,
  useDashboardCanvasStateGetter: () => () => ({
    activeDashboard: { widgets: [] },
    isActiveBoardReadOnly: board.readOnly,
  }),
}));
vi.mock('@/hooks/useToolLabel', () => ({
  useToolLabel: () => (type: string) => (type === 'quiz' ? 'Quiz' : type),
}));
const links = vi.hoisted(() => ({ enabled: false }));
vi.mock('@/components/common/links/LazyLinkDialog', () => ({
  LazyLinkDialog: (props: {
    isOpen: boolean;
    initialText: string;
    onSave: (r: { text: string; target: unknown }) => void;
    onRemove?: () => void;
  }) =>
    props.isOpen ? (
      <div role="dialog" aria-label={`Link ${props.initialText}`}>
        <button
          type="button"
          onClick={() =>
            props.onSave({
              text: props.initialText || 'quiz',
              target: { kind: 'url', url: 'https://example.com/' },
            })
          }
        >
          Save link
        </button>
        {props.onRemove && (
          <button type="button" onClick={props.onRemove}>
            Remove link
          </button>
        )}
      </div>
    ) : null,
}));
vi.mock('@/components/common/links/useLinksEnabled', () => ({
  useLinksEnabled: () => links.enabled,
}));

const mockUpdateWidget = vi.fn();
const mockAddToast = vi.fn();
const mockUpdateConfig = vi.fn();

const importTranslations: Record<string, string> = {
  'widgetSettings.checklist.importRoutine': 'Import routine',
  'widgetSettings.checklist.importText': 'Import Text widget',
  'widgetSettings.checklist.noRoutine':
    'No Instructional Routines widget was found.',
  'widgetSettings.checklist.emptyRoutine':
    'The active routine has no steps to import.',
  'widgetSettings.checklist.routineImported':
    'Imported steps from the routine.',
  'widgetSettings.checklist.noTextWidget': 'No Text widget was found.',
  'widgetSettings.checklist.emptyTextWidget':
    'The Text widgets have no usable text.',
  'widgetSettings.checklist.textImported':
    'Imported tasks from the Text widget.',
};

const importCtx = (): CustomRenderCtx => ({
  config: mockWidget.config as Record<string, unknown>,
  widget: mockWidget,
  isAdmin: true,
  canAccessFeature: () => true,
  t: (key) => importTranslations[key] ?? key,
  updateConfig: mockUpdateConfig,
  id: 'checklist-imports',
  labelId: 'checklist-imports-label',
});

const mockWidget: WidgetData = {
  id: 'checklist-1',
  type: 'checklist',
  x: 0,
  y: 0,
  w: 4,
  h: 4,
  z: 1,
  flipped: true,
  config: {
    items: [],
    mode: 'manual',
    scaleMultiplier: 1,
  },
};

const mockRoutineWidget: WidgetData = {
  id: 'routine-1',
  type: 'instructionalRoutines',
  x: 0,
  y: 0,
  w: 4,
  h: 4,
  z: 1,
  flipped: false,
  config: {
    selectedRoutineId: 'routine-1',
    customSteps: [
      { id: 'step-1', text: 'Step 1' },
      { id: 'step-2', text: 'Step 2' },
    ],
  },
};

const defaultContext: Partial<DashboardContextValue> = {
  updateWidget: mockUpdateWidget,
  addToast: mockAddToast,
  updateDashboard: vi.fn(),
  rosters: [],
  viewerRosterId: null,
  zoom: 1,
  activeDashboard: {
    id: 'dashboard-1',
    name: 'Test Dashboard',
    background: 'bg-slate-100',
    widgets: [mockWidget, mockRoutineWidget],
    globalStyle: {
      fontFamily: 'sans',
      windowTransparency: 0,
      windowBorderRadius: 'md',
      dockTransparency: 0,
      dockBorderRadius: 'md',
      dockTextColor: '#000000',
      dockTextShadow: false,
    },
    createdAt: Date.now(),
  },
};

describe('ChecklistWidget', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useDashboard as unknown as Mock).mockReturnValue(defaultContext);
  });

  it('renders the empty state on a locked widget with no items', () => {
    render(<ChecklistWidget widget={{ ...mockWidget, isLocked: true }} />);
    expect(screen.getByText('No tasks yet')).toBeInTheDocument();
    expect(screen.getByText('Open settings to add tasks.')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Add task' })
    ).not.toBeInTheDocument();
  });

  it('opens settings from the empty state button', () => {
    const namesWidget = {
      ...mockWidget,
      config: {
        ...(mockWidget.config as ChecklistConfig),
        mode: 'roster',
        rosterMode: 'custom',
      },
    } as WidgetData;
    render(<ChecklistWidget widget={namesWidget} />);
    expect(screen.getByText('No students yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add students' }));
    expect(mockUpdateWidget).toHaveBeenCalledWith(namesWidget.id, {
      flipped: true,
    });
  });

  it('hides the empty state button on a read-only board', () => {
    board.readOnly = true;
    render(<ChecklistWidget widget={mockWidget} />);
    expect(screen.getByText('No tasks yet')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Add task' })
    ).not.toBeInTheDocument();
    board.readOnly = false;
  });

  it('says no class is selected in roster mode and offers the class picker', () => {
    (useDashboard as unknown as Mock).mockReturnValue({
      ...defaultContext,
      rosters: [
        { id: 'r1', name: 'Period 1', studentCount: 2, students: [] },
        { id: 'r2', name: 'Period 2', studentCount: 2, students: [] },
      ],
    });
    const rosterWidget = {
      ...mockWidget,
      config: { ...(mockWidget.config as ChecklistConfig), mode: 'roster' },
    } as WidgetData;
    render(<ChecklistWidget widget={rosterWidget} />);
    expect(screen.getByText('No class selected')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Select class'), {
      target: { value: 'r1' },
    });
    expect(mockUpdateWidget).toHaveBeenCalledWith(rosterWidget.id, {
      config: expect.objectContaining({ rosterId: 'r1' }),
    });
  });

  it('hides the class picker on a read-only board', () => {
    (useDashboard as unknown as Mock).mockReturnValue({
      ...defaultContext,
      rosters: [
        { id: 'r1', name: 'Period 1', studentCount: 2, students: [] },
        { id: 'r2', name: 'Period 2', studentCount: 2, students: [] },
      ],
    });
    const rosterWidget = {
      ...mockWidget,
      config: { ...(mockWidget.config as ChecklistConfig), mode: 'roster' },
    } as WidgetData;
    board.readOnly = true;
    render(<ChecklistWidget widget={rosterWidget} />);
    expect(screen.getByText('No class selected')).toBeInTheDocument();
    expect(screen.queryByLabelText('Select class')).not.toBeInTheDocument();
    board.readOnly = false;
  });

  it('says there are no classes in roster mode with none made', () => {
    const rosterWidget = {
      ...mockWidget,
      config: { ...(mockWidget.config as ChecklistConfig), mode: 'roster' },
    } as WidgetData;
    render(<ChecklistWidget widget={rosterWidget} />);
    expect(screen.getByText('No classes yet')).toBeInTheDocument();
    expect(screen.queryByLabelText('Select class')).not.toBeInTheDocument();
  });

  it('renders items in manual mode', () => {
    const itemsWidget = {
      ...mockWidget,
      config: {
        ...mockWidget.config,
        items: [
          { id: '1', text: 'Task 1', completed: false },
          { id: '2', text: 'Task 2', completed: true },
        ],
      } as ChecklistConfig,
    };
    render(<ChecklistWidget widget={itemsWidget} />);

    expect(screen.getByText('Task 1')).toBeInTheDocument();
    expect(screen.getByText('Task 2')).toBeInTheDocument();
    // One checked, one unchecked
    expect(screen.getByTestId('circle')).toBeInTheDocument();
    expect(screen.getByTestId('check-circle-2')).toBeInTheDocument();
  });

  it('toggles item completion on click', () => {
    const itemsWidget = {
      ...mockWidget,
      config: {
        ...mockWidget.config,
        items: [{ id: '1', text: 'Task 1', completed: false }],
      } as ChecklistConfig,
    };
    render(<ChecklistWidget widget={itemsWidget} />);

    fireEvent.click(screen.getByText('Task 1'));

    expect(mockUpdateWidget).toHaveBeenCalledWith('checklist-1', {
      config: expect.objectContaining({
        items: [{ id: '1', text: 'Task 1', completed: true }],
      }),
    });
  });

  it('toggles item completion on Space keydown', () => {
    const itemsWidget = {
      ...mockWidget,
      config: {
        ...mockWidget.config,
        items: [{ id: '1', text: 'Task 1', completed: false }],
      } as ChecklistConfig,
    };
    render(<ChecklistWidget widget={itemsWidget} />);

    const row = screen.getByRole('checkbox', { name: 'Task 1' });
    fireEvent.keyDown(row, { key: ' ', repeat: false });

    expect(mockUpdateWidget).toHaveBeenCalledWith('checklist-1', {
      config: expect.objectContaining({
        items: [{ id: '1', text: 'Task 1', completed: true }],
      }),
    });
  });

  it('toggles item completion on Enter keydown', () => {
    const itemsWidget = {
      ...mockWidget,
      config: {
        ...mockWidget.config,
        items: [{ id: '1', text: 'Task 1', completed: false }],
      } as ChecklistConfig,
    };
    render(<ChecklistWidget widget={itemsWidget} />);

    const row = screen.getByRole('checkbox', { name: 'Task 1' });
    fireEvent.keyDown(row, { key: 'Enter', repeat: false });

    expect(mockUpdateWidget).toHaveBeenCalledWith('checklist-1', {
      config: expect.objectContaining({
        items: [{ id: '1', text: 'Task 1', completed: true }],
      }),
    });
  });

  it('does not toggle on repeated keydown events (key held)', () => {
    const itemsWidget = {
      ...mockWidget,
      config: {
        ...mockWidget.config,
        items: [{ id: '1', text: 'Task 1', completed: false }],
      } as ChecklistConfig,
    };
    render(<ChecklistWidget widget={itemsWidget} />);

    const row = screen.getByRole('checkbox', { name: 'Task 1' });
    fireEvent.keyDown(row, { key: ' ', repeat: true });
    fireEvent.keyDown(row, { key: 'Enter', repeat: true });

    expect(mockUpdateWidget).not.toHaveBeenCalled();
  });

  it('removes completed items when Remove Completed is clicked', () => {
    const itemsWidget = {
      ...mockWidget,
      config: {
        ...mockWidget.config,
        items: [
          { id: '1', text: 'Task 1', completed: true },
          { id: '2', text: 'Task 2', completed: false },
          { id: '3', text: 'Task 3', completed: true },
        ],
      } as ChecklistConfig,
    };
    render(<ChecklistWidget widget={itemsWidget} />);

    fireEvent.click(screen.getByTitle('Remove Completed'));

    expect(mockUpdateWidget).toHaveBeenCalledWith('checklist-1', {
      config: expect.objectContaining({
        items: [{ id: '2', text: 'Task 2', completed: false }],
      }),
    });
  });

  it('does not show Remove Completed button in roster mode', () => {
    const rosterWidget = {
      ...mockWidget,
      config: {
        ...mockWidget.config,
        mode: 'roster' as const,
        completedNames: ['Alice'],
        firstNames: 'Alice\nBob',
        lastNames: '',
      } as ChecklistConfig,
    };
    render(<ChecklistWidget widget={rosterWidget} />);

    expect(screen.queryByTitle('Remove Completed')).not.toBeInTheDocument();
  });

  it('resets all checks when reset button is clicked', () => {
    const itemsWidget = {
      ...mockWidget,
      config: {
        ...mockWidget.config,
        items: [
          { id: '1', text: 'Task 1', completed: true },
          { id: '2', text: 'Task 2', completed: true },
        ],
      } as ChecklistConfig,
    };
    render(<ChecklistWidget widget={itemsWidget} />);

    fireEvent.click(screen.getByTitle('Reset Checks'));

    expect(mockUpdateWidget).toHaveBeenCalledWith('checklist-1', {
      config: expect.objectContaining({
        items: [
          { id: '1', text: 'Task 1', completed: false },
          { id: '2', text: 'Task 2', completed: false },
        ],
      }),
    });
  });
});

describe('ChecklistSettings Nexus Connection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useDashboard as unknown as Mock).mockReturnValue(defaultContext);
  });

  it('imports steps from active Instructional Routine', () => {
    render(<ChecklistImportActionsField ctx={importCtx()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Import routine' }));

    expect(mockAddToast).toHaveBeenCalledWith(
      'Imported steps from the routine.',
      'success'
    );
    expect(mockUpdateConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'manual',
        items: [
          expect.objectContaining({ text: 'Step 1', completed: false }),
          expect.objectContaining({ text: 'Step 2', completed: false }),
        ],
      })
    );
  });

  it('imports tasks from active Text widget', () => {
    (useDashboard as unknown as Mock).mockReturnValue({
      activeDashboard: {
        widgets: [
          {
            id: 'text-1',
            type: 'text',
            config: {
              content: 'Task 1\nTask 2\r\nTask 3',
            },
          },
        ],
      },
      updateWidget: mockUpdateWidget,
      addToast: mockAddToast,
    });

    render(<ChecklistImportActionsField ctx={importCtx()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Import Text widget' }));

    expect(mockAddToast).toHaveBeenCalledWith(
      'Imported tasks from the Text widget.',
      'success'
    );
    expect(mockUpdateConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        items: expect.arrayContaining([
          expect.objectContaining({ text: 'Task 1' }),
          expect.objectContaining({ text: 'Task 2' }),
          expect.objectContaining({ text: 'Task 3' }),
        ]),
      })
    );
  });

  it('shows error if no active Text widget found', () => {
    (useDashboard as unknown as Mock).mockReturnValue({
      activeDashboard: {
        widgets: [],
      },
      updateWidget: mockUpdateWidget,
      addToast: mockAddToast,
    });

    render(<ChecklistImportActionsField ctx={importCtx()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Import Text widget' }));

    expect(mockAddToast).toHaveBeenCalledWith(
      'No Text widget was found.',
      'error'
    );
  });

  it('shows info if active Text widget is empty', () => {
    (useDashboard as unknown as Mock).mockReturnValue({
      activeDashboard: {
        widgets: [
          {
            id: 'text-1',
            type: 'text',
            config: {
              content: '<p></p>',
            },
          },
        ],
      },
      updateWidget: mockUpdateWidget,
      addToast: mockAddToast,
    });

    render(<ChecklistImportActionsField ctx={importCtx()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Import Text widget' }));

    expect(mockAddToast).toHaveBeenCalledWith(
      'The Text widgets have no usable text.',
      'info'
    );
    expect(mockUpdateConfig).not.toHaveBeenCalled();
  });

  it('shows error if no Instructional Routine widget exists', () => {
    (useDashboard as unknown as Mock).mockReturnValue({
      updateWidget: mockUpdateWidget,
      addToast: mockAddToast,
      activeDashboard: {
        widgets: [mockWidget], // No routine widget
      },
    });

    render(<ChecklistImportActionsField ctx={importCtx()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Import routine' }));

    expect(mockAddToast).toHaveBeenCalledWith(
      'No Instructional Routines widget was found.',
      'error'
    );
    expect(mockUpdateConfig).not.toHaveBeenCalled();
  });

  it('shows info if Instructional Routine has no steps', () => {
    const emptyRoutineWidget = {
      ...mockRoutineWidget,
      config: { ...mockRoutineWidget.config, customSteps: [] },
    };

    (useDashboard as unknown as Mock).mockReturnValue({
      updateWidget: mockUpdateWidget,
      addToast: mockAddToast,
      activeDashboard: {
        widgets: [mockWidget, emptyRoutineWidget],
      },
    });

    render(<ChecklistImportActionsField ctx={importCtx()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Import routine' }));

    expect(mockAddToast).toHaveBeenCalledWith(
      'The active routine has no steps to import.',
      'info'
    );
    expect(mockUpdateConfig).not.toHaveBeenCalled();
  });
});

/**
 * Pool filter (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D22).
 *
 * Checklist has no class chip, so the pool is chosen in the settings drawer —
 * but the behaviour that matters is the same as every other pooled widget:
 * the gate has to hold, and a group deleted out from under the widget must
 * fall back to the whole class rather than emptying it.
 */
describe('ChecklistWidget — class group pool', () => {
  const rosterContext: Partial<DashboardContextValue> = {
    ...defaultContext,
    viewerRosterId: 'roster-1',
    rosters: [
      {
        id: 'roster-1',
        name: 'Period 3',
        students: [
          { id: 's1', firstName: 'Ana', lastName: 'Ba' },
          { id: 's2', firstName: 'Cy', lastName: 'Da' },
          { id: 's3', firstName: 'Eve', lastName: 'Fa' },
        ],
        groups: [{ id: 'g1', name: 'Reading', studentIds: ['s1', 's3'] }],
      },
    ] as unknown as DashboardContextValue['rosters'],
  };

  const rosterWidget = (config: Partial<ChecklistConfig>): WidgetData => ({
    ...mockWidget,
    flipped: false,
    config: {
      items: [],
      mode: 'roster',
      rosterMode: 'class',
      ...config,
    },
  });

  beforeEach(() => {
    vi.clearAllMocks();
    gate.enabled = false;
    (useDashboard as unknown as Mock).mockReturnValue(rosterContext);
  });

  it('shows only the pool group once class groups are on', () => {
    gate.enabled = true;
    render(
      <ChecklistWidget widget={rosterWidget({ rosterPoolGroupId: 'g1' })} />
    );
    expect(screen.getByText('Ana Ba')).toBeInTheDocument();
    expect(screen.getByText('Eve Fa')).toBeInTheDocument();
    expect(screen.queryByText('Cy Da')).toBeNull();
  });

  it('ignores a stored pool while the feature is off', () => {
    render(
      <ChecklistWidget widget={rosterWidget({ rosterPoolGroupId: 'g1' })} />
    );
    expect(screen.getByText('Cy Da')).toBeInTheDocument();
  });

  it('falls back to the whole class when the group was deleted', () => {
    gate.enabled = true;
    render(
      <ChecklistWidget widget={rosterWidget({ rosterPoolGroupId: 'gone' })} />
    );
    expect(screen.getByText('Cy Da')).toBeInTheDocument();
  });
});

describe('ChecklistWidget lines style', () => {
  beforeEach(() => {
    (useDashboard as Mock).mockReturnValue({
      updateWidget: mockUpdateWidget,
      addToast: mockAddToast,
      rosters: [],
      viewerRosterId: null,
    });
  });

  const lineWidget = (rowStyle: 'cards' | 'lines'): WidgetData => ({
    ...mockWidget,
    flipped: false,
    config: {
      ...(mockWidget.config as ChecklistConfig),
      mode: 'manual',
      items: [
        { id: '1', text: 'First', completed: false },
        { id: '2', text: 'Second', completed: false },
      ],
      rowStyle,
    },
  });

  it('draws hairline rows instead of cards when Lines is chosen', () => {
    render(<ChecklistWidget widget={lineWidget('lines')} />);
    const [first, second] = screen
      .getAllByRole('checkbox')
      .map((el) => el.parentElement as HTMLElement);
    expect(first.className).not.toContain('rounded-2xl');
    expect(first.style.borderTop).toBe('');
    expect(second.style.borderTop).toContain('1px solid');
  });

  it('keeps cards when Cards is chosen', () => {
    render(<ChecklistWidget widget={lineWidget('cards')} />);
    expect(
      screen.getAllByRole('checkbox')[0].parentElement?.className
    ).toContain('rounded-2xl');
  });
});

describe('ChecklistWidget face editing', () => {
  const withItems = (items: ChecklistConfig['items']): WidgetData => ({
    ...mockWidget,
    config: { ...(mockWidget.config as ChecklistConfig), items },
  });
  const lastItems = () => {
    const calls = mockUpdateWidget.mock.calls as [
      string,
      { config: ChecklistConfig },
    ][];
    return calls[calls.length - 1][1].config.items;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    board.readOnly = false;
    (useDashboard as unknown as Mock).mockReturnValue(defaultContext);
  });

  it('starts an empty list with the Add task button', () => {
    render(<ChecklistWidget widget={mockWidget} />);
    expect(screen.queryByText('No tasks yet')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add task' })).toBeVisible();
  });

  it('opens a new row in edit mode and saves it on Enter', () => {
    render(<ChecklistWidget widget={mockWidget} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add task' }));
    const input = screen.getByRole('textbox', { name: 'Task' });
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: '  Warm-up  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(lastItems()).toEqual([
      expect.objectContaining({ text: 'Warm-up', completed: false }),
    ]);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('saves when focus leaves the row', () => {
    render(<ChecklistWidget widget={mockWidget} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add task' }));
    const input = screen.getByRole('textbox', { name: 'Task' });
    fireEvent.change(input, { target: { value: 'Exit ticket' } });
    fireEvent.blur(input);
    expect(lastItems()).toEqual([
      expect.objectContaining({ text: 'Exit ticket' }),
    ]);
  });

  it('drops a new row left blank', () => {
    render(<ChecklistWidget widget={mockWidget} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add task' }));
    fireEvent.blur(screen.getByRole('textbox', { name: 'Task' }));
    expect(mockUpdateWidget).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('edits a task from its pencil without checking it', () => {
    render(
      <ChecklistWidget
        widget={withItems([{ id: 'a', text: 'Read', completed: false }])}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit Read' }));
    const input = screen.getByRole('textbox', { name: 'Task' });
    expect(input).toHaveValue('Read');
    fireEvent.change(input, { target: { value: 'Read chapter 3' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(lastItems()).toEqual([
      { id: 'a', text: 'Read chapter 3', completed: false },
    ]);
  });

  it('Escape keeps the old text', () => {
    render(
      <ChecklistWidget
        widget={withItems([{ id: 'a', text: 'Read', completed: false }])}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit Read' }));
    const input = screen.getByRole('textbox', { name: 'Task' });
    fireEvent.change(input, { target: { value: 'Nope' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    fireEvent.blur(input);
    expect(mockUpdateWidget).not.toHaveBeenCalled();
    expect(screen.getByText('Read')).toBeInTheDocument();
  });

  it('deletes a task from edit mode', () => {
    render(
      <ChecklistWidget
        widget={withItems([
          { id: 'a', text: 'Read', completed: false },
          { id: 'b', text: 'Write', completed: true },
        ])}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit Read' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete task' }));
    expect(lastItems()).toEqual([{ id: 'b', text: 'Write', completed: true }]);
  });

  it('keeps edit mode when focus moves to Delete', () => {
    render(
      <ChecklistWidget
        widget={withItems([{ id: 'a', text: 'Read', completed: false }])}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit Read' }));
    const input = screen.getByRole('textbox', { name: 'Task' });
    const del = screen.getByRole('button', { name: 'Delete task' });
    fireEvent.blur(input, { relatedTarget: del });
    expect(screen.getByRole('textbox', { name: 'Task' })).toBeInTheDocument();
    fireEvent.click(del, { detail: 0 });
    expect(lastItems()).toEqual([]);
  });

  it('returns focus to the pencil after Enter', async () => {
    render(
      <ChecklistWidget
        widget={withItems([{ id: 'a', text: 'Read', completed: false }])}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit Read' }));
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Task' }), {
      key: 'Enter',
    });
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(screen.getByRole('button', { name: 'Edit Read' })).toHaveFocus();
  });

  it('leaves edit mode when the widget is locked mid-edit', () => {
    const widget = withItems([{ id: 'a', text: 'Read', completed: false }]);
    const { rerender } = render(<ChecklistWidget widget={widget} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Read' }));
    rerender(<ChecklistWidget widget={{ ...widget, isLocked: true }} />);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    rerender(<ChecklistWidget widget={widget} />);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('shows every line of a long task when Wrap long tasks is on', () => {
    const long = 'Read chapter 3 and answer questions 1 to 4 in your notebook';
    const { rerender } = render(
      <ChecklistWidget
        widget={withItems([{ id: 'a', text: long, completed: false }])}
      />
    );
    expect(screen.getByText(long).style.maxHeight).not.toBe('');
    const wrapped = {
      ...withItems([{ id: 'a', text: long, completed: false }]),
    };
    (wrapped.config as ChecklistConfig).wrapRows = true;
    rerender(<ChecklistWidget widget={wrapped} />);
    expect(screen.getByText(long).style.maxHeight).toBe('');
    expect(screen.getByRole('listitem').style.containerType).toBe('');
  });

  it('hides editing on a read-only board', () => {
    board.readOnly = true;
    render(
      <ChecklistWidget
        widget={withItems([{ id: 'a', text: 'Read', completed: false }])}
      />
    );
    expect(
      screen.queryByRole('button', { name: 'Add task' })
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('pencil')).not.toBeInTheDocument();
    board.readOnly = false;
  });
});

describe('ChecklistWidget links', () => {
  const url = { kind: 'url', url: 'https://example.com/' } as const;
  const linked = (completed = false): WidgetData => ({
    ...mockWidget,
    config: {
      ...(mockWidget.config as ChecklistConfig),
      items: [
        {
          id: '1',
          text: 'Read the article',
          completed,
          links: [{ text: 'article', target: url }],
        },
      ],
    },
  });
  const lastItems = () => {
    const calls = mockUpdateWidget.mock.calls as [
      string,
      { config: ChecklistConfig },
    ][];
    return calls[calls.length - 1][1].config.items;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    board.readOnly = false;
    links.enabled = true;
    (useDashboard as unknown as Mock).mockReturnValue(defaultContext);
  });

  it('opens a linked web address without checking off the row', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<ChecklistWidget widget={linked()} />);
    fireEvent.click(screen.getByRole('link', { name: 'article' }));
    expect(open).toHaveBeenCalledWith(
      'https://example.com/',
      '_blank',
      'noopener,noreferrer'
    );
    expect(mockUpdateWidget).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it('still checks off the row from the rest of the text', () => {
    render(<ChecklistWidget widget={linked()} />);
    fireEvent.click(screen.getByText('Read the'));
    expect(lastItems()[0].completed).toBe(true);
  });

  it('opens a linked widget instead of checking off the row', () => {
    const widget = linked();
    (widget.config as ChecklistConfig).items[0].links = [
      {
        text: 'article',
        target: { kind: 'widget', widgetType: 'flashcards', itemId: 'f1' },
      },
    ];
    const auth = {
      canAccessWidget: (t: string) => t === 'flashcards',
    } as unknown as AuthContextType;
    render(
      <AuthContext.Provider value={auth}>
        <ChecklistWidget widget={widget} />
      </AuthContext.Provider>
    );
    fireEvent.click(screen.getByRole('link', { name: 'article' }));
    expect(linkOpen.addWidget).toHaveBeenCalledWith('flashcards');
    expect(mockUpdateWidget).not.toHaveBeenCalled();
  });

  it('does not add a widget the teacher cannot use', () => {
    const widget = linked();
    (widget.config as ChecklistConfig).items[0].links = [
      {
        text: 'article',
        target: { kind: 'widget', widgetType: 'flashcards', itemId: 'f1' },
      },
    ];
    const auth = {
      canAccessWidget: () => false,
    } as unknown as AuthContextType;
    render(
      <AuthContext.Provider value={auth}>
        <ChecklistWidget widget={widget} />
      </AuthContext.Provider>
    );
    fireEvent.click(screen.getByRole('link', { name: 'article' }));
    expect(linkOpen.addWidget).not.toHaveBeenCalled();
  });

  it('shows plain text when links are off', () => {
    links.enabled = false;
    render(<ChecklistWidget widget={linked()} />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('Read the article')).toBeInTheDocument();
  });

  it('links the selected words from the edit row', () => {
    render(<ChecklistWidget widget={mockWidget} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add task' }));
    const input = screen.getByRole('textbox', { name: 'Task' });
    fireEvent.change(input, { target: { value: 'Take the quiz' } });
    (input as HTMLTextAreaElement).setSelectionRange(9, 13);
    fireEvent.click(screen.getByRole('button', { name: 'Add link' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save link' }));
    expect(lastItems()).toEqual([
      expect.objectContaining({
        text: 'Take the quiz',
        links: [{ text: 'quiz', target: url }],
      }),
    ]);
  });

  it('drops a link when its words are edited away', () => {
    render(<ChecklistWidget widget={linked()} />);
    fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
    const input = screen.getByRole('textbox', { name: 'Task' });
    fireEvent.change(input, { target: { value: 'Read the book' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(lastItems()).toEqual([
      { id: '1', text: 'Read the book', completed: false },
    ]);
  });

  it('removes a link the cursor sits in', () => {
    render(<ChecklistWidget widget={linked()} />);
    fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
    const input = screen.getByRole('textbox', { name: 'Task' });
    (input as HTMLTextAreaElement).setSelectionRange(11, 11);
    fireEvent.click(screen.getByRole('button', { name: 'Add link' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove link' }));
    expect(lastItems()).toEqual([
      { id: '1', text: 'Read the article', completed: false },
    ]);
  });
});
