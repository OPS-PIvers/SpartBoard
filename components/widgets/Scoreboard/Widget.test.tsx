/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { render, screen, fireEvent, act } from '@testing-library/react';
import { ScoreboardWidget } from './Widget';
import { ScoreboardSettings } from './settingsFields';
import { useDashboard } from '@/context/useDashboard';
import {
  useGlobalStyle,
  useDashboardActions,
  type DashboardActions,
} from '@/context/dashboardCanvasStore';
import { vi, describe, it, expect, beforeEach, Mock } from 'vitest';
import * as ScoreboardItemModule from './components/ScoreboardItem';
import { WidgetData, ScoreboardTeam, DEFAULT_GLOBAL_STYLE } from '@/types';

vi.mock('@/context/useDashboard');
vi.mock('@/context/dashboardCanvasStore');
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ canAccessFeature: () => false }),
}));
vi.mock('@/hooks/useRosterGroupsIntegrationSettings', () => ({
  useRosterGroupsIntegrationSettings: () => ({ enabled: false }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn().mockResolvedValue(true) }),
}));

vi.mock('./components/ScoreboardItem', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('./components/ScoreboardItem')>();
  const React = await import('react');
  const { vi } = await import('vitest');

  const spy = vi.fn();

  const InnerItem = (props: {
    team: ScoreboardTeam;
    onUpdateScore: (id: string, delta: number) => void;
  }) => {
    spy(props);
    return (
      <div>
        {props.team.name} {props.team.score}
        <button onClick={() => props.onUpdateScore(props.team.id, 1)}>
          Increase score
        </button>
      </div>
    );
  };

  return {
    ...actual,
    ScoreboardItem: React.memo(InnerItem),
    itemRenderSpy: spy,
  };
});

const mockUpdateWidget = vi.fn();
const mockAddToast = vi.fn();

const mockDashboardContext = {
  updateWidget: mockUpdateWidget,
  addToast: mockAddToast,
  rosters: [],
  viewerRosterId: null,
  activeDashboard: {
    widgets: [],
  },
};

describe('ScoreboardWidget', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockDashboardContext
    );
    vi.mocked(useGlobalStyle).mockReturnValue(DEFAULT_GLOBAL_STYLE);
    vi.mocked(useDashboardActions).mockReturnValue({
      updateWidget: mockUpdateWidget,
    } as unknown as DashboardActions);
  });

  it('migrates legacy config on mount', () => {
    const legacyWidget: WidgetData = {
      id: 'test-id',
      type: 'scoreboard',
      config: {
        scoreA: 5,
        scoreB: 3,
        teamA: 'Alphas',
        teamB: 'Betas',
      },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    };

    render(<ScoreboardWidget widget={legacyWidget} />);

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'test-id',
      expect.objectContaining({
        config: expect.objectContaining({
          teams: expect.arrayContaining([
            expect.objectContaining({ name: 'Alphas', score: 5 }),
            expect.objectContaining({ name: 'Betas', score: 3 }),
          ]) as unknown,
        }) as unknown,
      })
    );
  });

  it('renders teams from config', () => {
    const widget: WidgetData = {
      id: 'test-id',
      type: 'scoreboard',
      config: {
        teams: [
          { id: '1', name: 'Team One', score: 10, color: 'bg-blue-500' },
          { id: '2', name: 'Team Two', score: 20, color: 'bg-red-500' },
        ],
      },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    };

    render(<ScoreboardWidget widget={widget} />);
    expect(screen.getByText(/Team One/)).toBeInTheDocument();
    expect(screen.getByText(/10/)).toBeInTheDocument();
    expect(screen.getByText(/Team Two/)).toBeInTheDocument();
    expect(screen.getByText(/20/)).toBeInTheDocument();
  });

  it('optimizes renders when updating scores', () => {
    const itemRenderSpy = (
      ScoreboardItemModule as unknown as { itemRenderSpy: Mock }
    ).itemRenderSpy;

    itemRenderSpy.mockClear();

    const teams = [
      { id: '1', name: 'Team One', score: 10, color: 'bg-blue-500' },
      { id: '2', name: 'Team Two', score: 20, color: 'bg-red-500' },
    ];

    const widget: WidgetData = {
      id: 'test-id',
      type: 'scoreboard',
      config: {
        teams,
      },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    };

    const { rerender } = render(<ScoreboardWidget widget={widget} />);

    expect(itemRenderSpy).toHaveBeenCalledTimes(2);
    itemRenderSpy.mockClear();

    const updatedWidget: WidgetData = {
      ...widget,
      config: {
        ...widget.config,
        teams: [
          { ...teams[0], score: 11 }, // Changed (new object)
          teams[1], // Unchanged (same reference)
        ],
      },
    };

    rerender(<ScoreboardWidget widget={updatedWidget} />);

    expect(itemRenderSpy).toHaveBeenCalledTimes(1);
    expect(itemRenderSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        team: expect.objectContaining({ id: '1', score: 11 }),
      })
    );
  });

  it('uses DEFAULT_TEAMS when config.teams is invalid or missing during handleUpdateScore', () => {
    const widget: WidgetData = {
      id: 'test-id',
      type: 'scoreboard',
      config: {
        // Omitting teams completely
      },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    };

    render(<ScoreboardWidget widget={widget} />);

    const plusBtns = screen.getAllByRole('button', { name: /increase score/i });
    fireEvent.click(plusBtns[0]);

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'test-id',
      expect.objectContaining({
        config: expect.objectContaining({
          teams: expect.arrayContaining([
            expect.objectContaining({ id: 'team-a', score: 1 }), // DEFAULT_TEAMS starts with score 0
          ]),
        }) as unknown,
      })
    );
  });

  it('correctly handles rapid successive clicks without dropping updates', () => {
    const teams = [
      { id: '1', name: 'Team One', score: 10, color: 'bg-blue-500' },
    ];
    const widget: WidgetData = {
      id: 'test-id',
      type: 'scoreboard',
      config: { teams },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    };

    render(<ScoreboardWidget widget={widget} />);

    mockUpdateWidget.mockClear();

    const plusBtns = screen.getAllByRole('button', { name: /increase score/i });

    fireEvent.click(plusBtns[0]);
    fireEvent.click(plusBtns[0]);
    fireEvent.click(plusBtns[0]);

    expect(mockUpdateWidget).toHaveBeenCalledTimes(3);

    expect(mockUpdateWidget).toHaveBeenLastCalledWith(
      'test-id',
      expect.objectContaining({
        config: expect.objectContaining({
          teams: expect.arrayContaining([
            expect.objectContaining({ id: '1', score: 13 }),
          ]),
        }),
      })
    );
  });

  it('uses the current config (not a stale ref) when a click fires after an external prop change', () => {
    const initialTeams: ScoreboardTeam[] = [
      { id: '1', name: 'Team One', score: 0, color: 'bg-blue-500' },
    ];
    const widget: WidgetData = {
      id: 'test-id',
      type: 'scoreboard',
      config: { teams: initialTeams },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    };

    const { rerender } = render(<ScoreboardWidget widget={widget} />);

    const externalPushTeams: ScoreboardTeam[] = [
      { id: '1', name: 'Team One', score: 5, color: 'bg-blue-500' },
    ];
    const updatedWidget: WidgetData = {
      ...widget,
      config: { teams: externalPushTeams },
    };

    rerender(<ScoreboardWidget widget={updatedWidget} />);
    mockUpdateWidget.mockClear();

    const plusBtn = screen.getAllByRole('button', {
      name: /increase score/i,
    })[0];
    fireEvent.click(plusBtn);

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'test-id',
      expect.objectContaining({
        config: expect.objectContaining({
          teams: expect.arrayContaining([
            expect.objectContaining({ id: '1', score: 6 }),
          ]),
        }),
      })
    );
  });

  it('resets scores after confirmation', () => {
    const teams = [
      { id: '1', name: 'Team One', score: 10, color: 'bg-blue-500' },
      { id: '2', name: 'Team Two', score: 20, color: 'bg-red-500' },
    ];
    const widget: WidgetData = {
      id: 'scoreboard-id',
      type: 'scoreboard',
      config: { teams },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: true,
    };

    render(<ScoreboardSettings widget={widget} />);

    const resetButton = screen.getByText('Reset Scores');
    fireEvent.click(resetButton);

    expect(screen.getByText('Sure?')).toBeInTheDocument();

    const yesButton = screen.getByText('Yes');
    fireEvent.click(yesButton);

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'scoreboard-id',
      expect.objectContaining({
        config: expect.objectContaining({
          teams: expect.arrayContaining([
            expect.objectContaining({ id: '1', score: 0 }),
            expect.objectContaining({ id: '2', score: 0 }),
          ]) as unknown,
        }) as unknown,
      })
    );
  });
});

describe('ScoreboardSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockDashboardContext
    );

    mockUpdateWidget.mockClear();
    mockAddToast.mockClear();
  });

  it('names the layout radiogroup from its visible heading', () => {
    const widget: WidgetData = {
      id: 'scoreboard-id',
      type: 'scoreboard',
      config: { teams: [] },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: true,
    };

    render(<ScoreboardSettings widget={widget} />);

    expect(screen.getByRole('radiogroup')).toHaveAccessibleName('Layout');
  });

  it('imports groups from random widget', () => {
    const widget: WidgetData = {
      id: 'scoreboard-id',
      type: 'scoreboard',
      config: { teams: [] },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: true,
    };

    const randomWidget: WidgetData = {
      id: 'random-id',
      type: 'random',
      config: {
        lastResult: [
          { id: 'group-1', names: ['Alice', 'Bob'] },
          { id: 'group-2', names: ['Charlie', 'Dave'] },
        ],
      },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    };

    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      ...mockDashboardContext,
      activeDashboard: {
        widgets: [randomWidget],
        sharedGroups: [{ id: 'group-1', name: 'Custom Group Name 1' }],
      },
    });

    render(<ScoreboardSettings widget={widget} />);

    const importButton = screen.getByText('Import Groups');
    fireEvent.click(importButton);

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'scoreboard-id',
      expect.objectContaining({
        config: expect.objectContaining({
          teams: expect.arrayContaining([
            expect.objectContaining({
              name: 'Custom Group Name 1',
              linkedGroupId: 'group-1',
            }),
            expect.objectContaining({ name: 'Group 2' }),
          ]) as unknown,
        }) as unknown,
      })
    );
    expect(mockAddToast).toHaveBeenCalledWith(
      expect.stringContaining('Imported 2 groups'),
      'success'
    );
  });

  it('adds a new team', () => {
    const widget: WidgetData = {
      id: 'scoreboard-id',
      type: 'scoreboard',
      config: { teams: [] },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: true,
    };

    render(<ScoreboardSettings widget={widget} />);

    const addButton = screen.getByText('Add Team');
    fireEvent.click(addButton);

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'scoreboard-id',
      expect.objectContaining({
        config: expect.objectContaining({
          teams: expect.arrayContaining([
            expect.objectContaining({ name: 'Team 1' }),
          ]) as unknown,
        }) as unknown,
      })
    );
  });

  it('continues the default A/B lettering and reuses freed letters', () => {
    const makeWidget = (names: string[]): WidgetData => ({
      id: 'scoreboard-id',
      type: 'scoreboard',
      config: {
        teams: names.map((name, i) => ({
          id: `team-${i}`,
          name,
          score: 0,
          color: 'bg-blue-500',
        })),
      },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: true,
    });

    const { unmount } = render(
      <ScoreboardSettings widget={makeWidget(['Team A', 'Team B'])} />
    );
    fireEvent.click(screen.getByText('Add Team'));
    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'scoreboard-id',
      expect.objectContaining({
        config: expect.objectContaining({
          teams: expect.arrayContaining([
            expect.objectContaining({ name: 'Team C' }),
          ]) as unknown,
        }) as unknown,
      })
    );

    unmount();
    mockUpdateWidget.mockClear();

    render(<ScoreboardSettings widget={makeWidget(['Team A', 'Team C'])} />);
    fireEvent.click(screen.getByText('Add Team'));
    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'scoreboard-id',
      expect.objectContaining({
        config: expect.objectContaining({
          teams: expect.arrayContaining([
            expect.objectContaining({ name: 'Team B' }),
          ]) as unknown,
        }) as unknown,
      })
    );
  });
});

it('handles empty random result', () => {
  const widget: WidgetData = {
    id: 'scoreboard-id',
    type: 'scoreboard',
    config: { teams: [] },
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    z: 1,
    flipped: true,
  };

  const randomWidget: WidgetData = {
    id: 'random-id',
    type: 'random',
    config: {
      lastResult: null,
    },
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    z: 1,
    flipped: false,
  };

  (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    ...mockDashboardContext,
    activeDashboard: {
      widgets: [randomWidget],
    },
  });

  render(<ScoreboardSettings widget={widget} />);
  const importButton = screen.getByText('Import Groups');
  fireEvent.click(importButton);

  expect(mockAddToast).toHaveBeenCalledWith(
    'Randomizer needs to have generated groups first.',
    'info'
  );
});

it('removes a team', () => {
  const teams = [
    { id: '1', name: 'Team One', score: 10, color: 'bg-blue-500' },
  ];
  const widget: WidgetData = {
    id: 'scoreboard-id',
    type: 'scoreboard',
    config: { teams },
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    z: 1,
    flipped: true,
  };

  render(<ScoreboardSettings widget={widget} />);
  const removeButton = screen.getByRole('button', { name: 'Remove team' });
  fireEvent.click(removeButton);

  expect(mockUpdateWidget).toHaveBeenCalledWith(
    'scoreboard-id',
    expect.objectContaining({
      config: expect.objectContaining({
        teams: [],
      }) as unknown,
    })
  );
});

it('cancels reset scores', () => {
  const teams = [
    { id: '1', name: 'Team One', score: 10, color: 'bg-blue-500' },
  ];
  const widget: WidgetData = {
    id: 'scoreboard-id',
    type: 'scoreboard',
    config: { teams },
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    z: 1,
    flipped: true,
  };

  (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    ...mockDashboardContext,
  });

  render(<ScoreboardSettings widget={widget} />);

  mockUpdateWidget.mockClear();

  const resetButton = screen.getByText('Reset Scores');
  fireEvent.click(resetButton);

  expect(screen.getByText('Sure?')).toBeInTheDocument();

  const noButton = screen.getByText('No');
  fireEvent.click(noButton);

  expect(mockUpdateWidget).not.toHaveBeenCalled();
  expect(screen.queryByText('Sure?')).not.toBeInTheDocument();
});

it('updates team name', () => {
  vi.useFakeTimers();

  const teams = [
    {
      id: '1',
      name: 'Team One',
      score: 10,
      color: 'bg-blue-500',
      linkedGroupId: 'linked-group-1',
    },
  ];
  const widget: WidgetData = {
    id: 'scoreboard-id',
    type: 'scoreboard',
    config: { teams },
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    z: 1,
    flipped: true,
  };

  const mockUpdateDashboard = vi.fn();
  (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    ...mockDashboardContext,
    updateDashboard: mockUpdateDashboard,
    activeDashboard: {
      widgets: [],
      sharedGroups: [{ id: 'linked-group-1', name: 'Old Name' }],
    },
  });

  render(<ScoreboardSettings widget={widget} />);

  mockUpdateWidget.mockClear();

  const input = screen.getByPlaceholderText('Team Name');
  fireEvent.change(input, { target: { value: 'New Team Name' } });

  act(() => {
    vi.advanceTimersByTime(500);
  });

  expect(mockUpdateWidget).toHaveBeenCalledWith(
    'scoreboard-id',
    expect.objectContaining({
      config: expect.objectContaining({
        teams: expect.arrayContaining([
          expect.objectContaining({ id: '1', name: 'New Team Name' }),
        ]),
      }) as unknown,
    })
  );

  expect(mockUpdateDashboard).toHaveBeenCalledWith({
    sharedGroups: [{ id: 'linked-group-1', name: 'New Team Name' }],
  });

  vi.useRealTimers();
});

it('shows error if no random widget on import', () => {
  const widget: WidgetData = {
    id: 'scoreboard-id',
    type: 'scoreboard',
    config: { teams: [] },
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    z: 1,
    flipped: true,
  };

  (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    ...mockDashboardContext,
    activeDashboard: {
      widgets: [],
    },
  });

  mockAddToast.mockClear();

  render(<ScoreboardSettings widget={widget} />);
  const importButton = screen.getByTestId('import-groups-btn');
  expect(importButton).toBeDisabled();
});

it('handles missing sharedGroups gracefully when updating team name', () => {
  vi.useFakeTimers();

  const teams = [
    {
      id: '1',
      name: 'Team One',
      score: 10,
      color: 'bg-blue-500',
      linkedGroupId: 'linked-group-1',
    },
  ];
  const widget: WidgetData = {
    id: 'scoreboard-id',
    type: 'scoreboard',
    config: { teams },
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    z: 1,
    flipped: true,
  };

  const mockUpdateDashboard = vi.fn();
  (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    ...mockDashboardContext,
    updateDashboard: mockUpdateDashboard,
    activeDashboard: {
      widgets: [],
      sharedGroups: [],
    },
  });

  render(<ScoreboardSettings widget={widget} />);

  mockUpdateDashboard.mockClear();

  const input = screen.getByPlaceholderText('Team Name');
  fireEvent.change(input, {
    target: { value: 'New Name With No Shared Group' },
  });

  act(() => {
    vi.advanceTimersByTime(500);
  });

  expect(mockUpdateDashboard).toHaveBeenCalledWith({
    sharedGroups: [
      { id: 'linked-group-1', name: 'New Name With No Shared Group' },
    ],
  });

  vi.useRealTimers();
});
