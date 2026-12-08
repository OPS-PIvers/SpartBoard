import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { RandomWidget } from './RandomWidget';
import { useDashboard } from '@/context/useDashboard';
import { getLocalIsoDate } from '@/utils/localDate';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Dashboard, WidgetData, RandomConfig, RandomGroup } from '@/types';
import * as audioUtils from './audioUtils';

vi.mock('@/context/useDashboard');
const canvasBoard = vi.hoisted(() => ({
  current: null as Dashboard | null,
}));
vi.mock('@/context/dashboardCanvasStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/context/dashboardCanvasStore')>()),
  useDashboardCanvasStateGetter: () => () => ({
    activeDashboard: canvasBoard.current,
    selectedWidgetId: null,
    selectedWidgetIds: [],
    groupBuildMode: false,
    zoom: 1,
    isActiveBoardReadOnly: false,
  }),
}));

const dnd = vi.hoisted(() => ({
  dragEnd: null as null | ((e: never) => void),
}));
vi.mock('@dnd-kit/core', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@dnd-kit/core')>();
  return {
    ...orig,
    DndContext: (props: import('@dnd-kit/core').DndContextProps) => {
      const Real = orig.DndContext;
      // eslint-disable-next-line @typescript-eslint/unbound-method -- prop callback
      const onEnd = props.onDragEnd;
      dnd.dragEnd = onEnd ? (e) => onEnd(e) : null;
      return <Real {...props} />;
    },
  };
});

// The widget reads both roster-groups gates. Default them OFF so these suites
// exercise the pre-feature behaviour; the group tests opt in explicitly.
const canAccessFeatureMock = vi.fn<(id: string) => boolean>(() => false);
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ canAccessFeature: canAccessFeatureMock }),
}));
const connectionsOnMock = vi.fn(() => false);
vi.mock('@/hooks/useConnectionsEnabled', () => ({
  useConnectionsEnabled: () => connectionsOnMock(),
}));
const rosterGroupsRolloutMock = vi.fn(() => ({ enabled: false }));
vi.mock('@/hooks/useRosterGroupsIntegrationSettings', () => ({
  useRosterGroupsIntegrationSettings: () => rosterGroupsRolloutMock(),
}));

// Mock subcomponents
vi.mock('./RandomWheel', () => ({
  RandomWheel: () => <div data-testid="random-wheel" />,
}));
vi.mock('./RandomSlots', () => ({
  RandomSlots: () => <div data-testid="random-slots" />,
}));
vi.mock('./RandomFlash', () => ({
  RANDOM_FLASH_PLACEHOLDER: 'Ready?',
  RandomFlash: () => <div data-testid="random-flash" />,
}));
vi.mock('./audioUtils', () => ({
  getAudioCtx: vi.fn(),
  playTick: vi.fn(),
  playWinner: vi.fn(),
}));

// Mock WidgetLayout to render header, content, and footer
vi.mock('../WidgetLayout', () => ({
  WidgetLayout: ({
    header,
    content,
    footer,
  }: {
    header?: React.ReactNode;
    content: React.ReactNode;
    footer: React.ReactNode;
  }) => (
    <div data-testid="widget-layout">
      {header && <div data-testid="header">{header}</div>}
      <div data-testid="content">{content}</div>
      <div data-testid="footer">{footer}</div>
    </div>
  ),
}));

const mockUpdateWidget = vi.fn();
const mockAddWidget = vi.fn();
const mockAddToast = vi.fn();
const mockUpdateDashboard = vi.fn();

const mockDashboardContext = {
  updateWidget: mockUpdateWidget,
  addWidget: mockAddWidget,
  updateDashboard: mockUpdateDashboard,
  addToast: mockAddToast,
  activeDashboard: {
    widgets: [],
    sharedGroups: [],
  },
  rosters: [],
  viewerRosterId: null,
};

describe('RandomWidget', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connectionsOnMock.mockReturnValue(false);
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockDashboardContext
    );
  });

  it('renders correctly in empty state', () => {
    const widget: WidgetData = {
      id: 'test-id',
      type: 'random',
      config: {
        firstNames: '',
        lastNames: '',
        mode: 'single',
      },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    };

    render(<RandomWidget widget={widget} />);
    expect(screen.getByText('No classes yet')).toBeInTheDocument();
    expect(screen.queryByLabelText('Select class')).not.toBeInTheDocument();
  });

  it('asks for names in custom mode with none entered', () => {
    const widget: WidgetData = {
      id: 'test-id',
      type: 'random',
      config: {
        firstNames: '',
        lastNames: '',
        mode: 'single',
        rosterMode: 'custom',
      },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    };

    render(<RandomWidget widget={widget} />);
    expect(screen.getByText('No names yet')).toBeInTheDocument();
  });

  it('offers a class picker when no class is selected', () => {
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      ...mockDashboardContext,
      rosters: [
        { id: 'r1', name: 'Period 1', studentCount: 2, students: [] },
        { id: 'r2', name: 'Period 2', studentCount: 3, students: [] },
      ],
    });
    const widget: WidgetData = {
      id: 'test-id',
      type: 'random',
      config: { firstNames: '', lastNames: '', mode: 'single' },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    };

    render(<RandomWidget widget={widget} />);
    expect(screen.getByText('No class selected')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Select class'), {
      target: { value: 'r2' },
    });
    const configs = mockUpdateWidget.mock.calls.map(
      (call) => (call[1] as { config?: Partial<RandomConfig> }).config
    );
    expect(configs.some((c) => c?.rosterId === 'r2')).toBe(true);
  });

  it('renders groups when in groups mode with result', () => {
    const widget: WidgetData = {
      id: 'test-id',
      type: 'random',
      config: {
        firstNames: 'Alice\nBob',
        mode: 'groups',
        lastResult: [
          { id: 'g1', names: ['Alice', 'Bob'] },
          { id: 'g2', names: ['Charlie', 'Dave'] },
        ],
      },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    };

    render(<RandomWidget widget={widget} />);

    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Charlie')).toBeInTheDocument();
    // Default group names
    expect(screen.getByText('Blue Barracudas')).toBeInTheDocument();
    expect(screen.getByText('Red Raccoons')).toBeInTheDocument();
  });

  describe('Jigsaw mode', () => {
    const jigsawWidget = (
      override: Partial<RandomConfig> = {}
    ): WidgetData => ({
      id: 'test-id',
      type: 'random',
      config: {
        firstNames: 'A\nB\nC\nD\nE\nF',
        mode: 'jigsaw',
        rosterMode: 'custom',
        groupSize: 2,
        jigsawHomeGroups: [
          { id: 'h1', names: ['A', 'B'] },
          { id: 'h2', names: ['C', 'D'] },
          { id: 'h3', names: ['E', 'F'] },
        ],
        jigsawExpertGroups: [
          { id: 'e1', names: ['A', 'C', 'E'] },
          { id: 'e2', names: ['B', 'D', 'F'] },
        ],
        jigsawView: 'home',
        ...override,
      },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    });

    it('renders home groups when jigsawView is "home"', () => {
      render(<RandomWidget widget={jigsawWidget({ jigsawView: 'home' })} />);
      expect(screen.getByText('A')).toBeInTheDocument();
      expect(screen.getByText('Home Group 1')).toBeInTheDocument();
      // Footer launch buttons present (active one is disabled)
      expect(
        screen.getByRole('button', { name: /Launch Jigsaw/i })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Launch Home Group/i })
      ).toBeInTheDocument();
    });

    it('renders all expert groups when jigsawView is "expert"', () => {
      render(<RandomWidget widget={jigsawWidget({ jigsawView: 'expert' })} />);
      // Expert group 1 has [A, C, E] (position 0 from each home group);
      // expert group 2 has [B, D, F] (position 1). Asserting on both rules
      // out a regression where only the first expert group renders.
      expect(screen.getByText('Expert Group 1')).toBeInTheDocument();
      expect(screen.getByText('Expert Group 2')).toBeInTheDocument();
      for (const name of ['A', 'B', 'C', 'D', 'E', 'F']) {
        expect(screen.getByText(name)).toBeInTheDocument();
      }
    });

    it('disables the active jigsaw view button (clear current state)', () => {
      render(<RandomWidget widget={jigsawWidget({ jigsawView: 'home' })} />);
      // jigsawView === 'home' → Launch Home Group is the current view, so it
      // should be disabled to make the active state visually unambiguous.
      expect(
        screen.getByRole('button', { name: /Launch Home Group/i })
      ).toBeDisabled();
      expect(
        screen.getByRole('button', { name: /Launch Jigsaw/i })
      ).not.toBeDisabled();
    });

    it('toggles jigsawView when Launch Jigsaw is clicked', () => {
      render(<RandomWidget widget={jigsawWidget({ jigsawView: 'home' })} />);
      fireEvent.click(screen.getByRole('button', { name: /Launch Jigsaw/i }));

      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'test-id',
        expect.objectContaining({
          config: expect.objectContaining({
            jigsawView: 'expert',
          }) as unknown,
        })
      );
    });

    it('toggles jigsawView when Launch Home Group is clicked', () => {
      render(<RandomWidget widget={jigsawWidget({ jigsawView: 'expert' })} />);
      fireEvent.click(
        screen.getByRole('button', { name: /Launch Home Group/i })
      );

      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'test-id',
        expect.objectContaining({
          config: expect.objectContaining({
            jigsawView: 'home',
          }) as unknown,
        })
      );
    });

    it('HOME stepper increments numHomeGroups (not groupSize or numExpertGroups)', () => {
      // HOME stepper drives a target count of home groups, parallel to the
      // EXPERT stepper's count. It must NOT write `groupSize` (members per
      // group) — that asymmetry was the original UX bug.
      render(<RandomWidget widget={jigsawWidget({ jigsawView: 'home' })} />);
      const homeStepper = screen.getByRole('group', {
        name: /Number of Home Groups/i,
      });
      const plus = homeStepper.querySelector(
        'button[aria-label*="Increase"]'
      ) as HTMLButtonElement;
      fireEvent.click(plus);
      const calls = mockUpdateWidget.mock.calls;
      const lastConfig = (
        calls[calls.length - 1][1] as { config: Record<string, unknown> }
      ).config;
      expect(lastConfig).toHaveProperty('numHomeGroups');
      expect(lastConfig).not.toHaveProperty('groupSize');
      expect(lastConfig).not.toHaveProperty('numExpertGroups');
    });

    it('EXPERT stepper increments numExpertGroups (not numHomeGroups or groupSize)', () => {
      render(<RandomWidget widget={jigsawWidget({ jigsawView: 'home' })} />);
      const expertStepper = screen.getByRole('group', {
        name: /Number of Expert Groups/i,
      });
      const plus = expertStepper.querySelector(
        'button[aria-label*="Increase"]'
      ) as HTMLButtonElement;
      fireEvent.click(plus);
      const calls = mockUpdateWidget.mock.calls;
      const lastConfig = (
        calls[calls.length - 1][1] as { config: Record<string, unknown> }
      ).config;
      expect(lastConfig).toHaveProperty('numExpertGroups');
      expect(lastConfig).not.toHaveProperty('numHomeGroups');
      expect(lastConfig).not.toHaveProperty('groupSize');
    });

    it('does not show Launch buttons before any pick has happened', () => {
      render(
        <RandomWidget
          widget={jigsawWidget({
            jigsawHomeGroups: null,
            jigsawExpertGroups: null,
          })}
        />
      );
      expect(
        screen.queryByRole('button', { name: /Launch Jigsaw/i })
      ).not.toBeInTheDocument();
    });

    it('renders the post-pick footer as a single row with all 5 controls visible', () => {
      // The footer was consolidated from a two-row stack into a single
      // horizontal row to reclaim vertical space — Launch Jigsaw and Launch
      // Home Group lost their long "Launch …" labels and now sit between
      // their respective steppers. Every control must remain reachable on
      // one line.
      render(<RandomWidget widget={jigsawWidget({ jigsawView: 'home' })} />);

      // Both Launch buttons (accessible names preserved via aria-label).
      expect(
        screen.getByRole('button', { name: /Launch Jigsaw/i })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Launch Home Group/i })
      ).toBeInTheDocument();

      // Both steppers.
      expect(
        screen.getByRole('group', { name: /Number of Expert Groups/i })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('group', { name: /Number of Home Groups/i })
      ).toBeInTheDocument();

      // Randomize button still reachable.
      expect(
        screen.getByRole('button', { name: /Randomize|Picking/i })
      ).toBeInTheDocument();

      // Footer is a single flex row containing all five controls plus the
      // associated stepper labels — no nested stack of two rows.
      const footer = screen.getByTestId('footer');
      const row = footer.firstElementChild as HTMLElement | null;
      expect(row).not.toBeNull();
      expect(row?.className).not.toMatch(/\bflex-col\b/);

      const expertStepper = screen.getByRole('group', {
        name: /Number of Expert Groups/i,
      });
      const homeStepper = screen.getByRole('group', {
        name: /Number of Home Groups/i,
      });
      const launchJigsaw = screen.getByRole('button', {
        name: /Launch Jigsaw/i,
      });
      const launchHome = screen.getByRole('button', {
        name: /Launch Home Group/i,
      });
      const randomize = screen.getByRole('button', {
        name: /^Randomize$|^Picking$/,
      });
      expect(row?.contains(expertStepper)).toBe(true);
      expect(row?.contains(launchJigsaw)).toBe(true);
      expect(row?.contains(homeStepper)).toBe(true);
      expect(row?.contains(launchHome)).toBe(true);
      expect(row?.contains(randomize)).toBe(true);
    });
  });

  describe('Mode-cycle chip', () => {
    const widgetWithMode = (mode: string): WidgetData => ({
      id: 'test-id',
      type: 'random',
      config: {
        firstNames: 'Alice\nBob',
        mode,
        rosterMode: 'custom',
      },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    });

    it('cycles single → shuffle when tapped', () => {
      render(<RandomWidget widget={widgetWithMode('single')} />);
      fireEvent.click(
        screen.getByRole('button', { name: /Operation mode: Pick One/i })
      );
      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'test-id',
        expect.objectContaining({
          config: expect.objectContaining({ mode: 'shuffle' }) as unknown,
        })
      );
    });

    it('wraps from jigsaw back to single', () => {
      render(<RandomWidget widget={widgetWithMode('jigsaw')} />);
      fireEvent.click(
        screen.getByRole('button', { name: /Operation mode: Jigsaw/i })
      );
      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'test-id',
        expect.objectContaining({
          config: expect.objectContaining({ mode: 'single' }) as unknown,
        })
      );
    });

    it('renders the remaining-students counter alongside the mode chip in single mode', () => {
      // Counter used to live in a separate badge after the reset button.
      // It now sits inside the mode chip's visual shell but as a SIBLING
      // of the cycle <button>, so tapping the counter text does not cycle
      // the mode. The aria-label on the button still includes the count
      // for screen readers.
      const widget = widgetWithMode('single');
      (widget.config as RandomConfig).remainingStudents = ['Alice', 'Bob'];
      render(<RandomWidget widget={widget} />);
      const modeButton = screen.getByRole('button', {
        name: /Operation mode: Pick One\. 2 students left/i,
      });
      expect(modeButton.textContent).toMatch(/PICK ONE/i);
      // Counter is a sibling element within the chip shell — assert it
      // exists in the header and not inside the cycle button.
      expect(screen.getByText(/2 Left/i)).toBeInTheDocument();
      expect(modeButton.textContent).not.toMatch(/Left/i);
    });

    it('hides the inline counter in non-single modes', () => {
      render(<RandomWidget widget={widgetWithMode('shuffle')} />);
      const modeButton = screen.getByRole('button', {
        name: /Operation mode: Shuffle/i,
      });
      expect(modeButton.textContent).not.toMatch(/Left/i);
      expect(screen.queryByText(/Left/i)).not.toBeInTheDocument();
    });
  });

  it('sends groups to scoreboard when button is clicked (New Connection)', () => {
    const widget: WidgetData = {
      id: 'test-id',
      type: 'random',
      config: {
        firstNames: 'Alice\nBob',
        mode: 'groups',
        lastResult: [
          { id: 'g1', names: ['Alice', 'Bob'] },
          { id: 'g2', names: ['Charlie', 'Dave'] },
        ],
      },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    };

    render(<RandomWidget widget={widget} />);

    // Find the "Send to Scoreboard" button that should send the current groups to a new scoreboard
    const sendButton = screen.getByRole('button', {
      name: /Send to Scoreboard/i,
    });

    fireEvent.click(sendButton);

    // Check if addWidget was called (creating new scoreboard)
    expect(mockAddWidget).toHaveBeenCalledWith(
      'scoreboard',
      expect.objectContaining({
        config: expect.objectContaining({
          teams: expect.arrayContaining([
            expect.objectContaining({
              name: 'Blue Barracudas',
              linkedGroupId: 'g1',
            }),
            expect.objectContaining({
              name: 'Red Raccoons',
              linkedGroupId: 'g2',
            }),
          ]) as unknown,
        }) as unknown,
      })
    );

    expect(mockAddToast).toHaveBeenCalledWith(
      expect.stringMatching(/scoreboard/i),
      'success'
    );
  });

  describe('Send to Scoreboard with Connections on', () => {
    const groupsWidget: WidgetData = {
      id: 'rnd',
      type: 'random',
      config: {
        firstNames: 'Alice\nBob',
        mode: 'groups',
        lastResult: [
          { id: 'g1', names: ['Alice', 'Bob'] },
          { id: 'g2', names: ['Charlie', 'Dave'] },
        ],
      },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    };
    const scoreboard = (
      id: string,
      teams: {
        id: string;
        name: string;
        score: number;
        linkedGroupId?: string;
      }[]
    ) =>
      ({
        ...groupsWidget,
        id,
        type: 'scoreboard',
        config: { teams },
      }) as unknown as WidgetData;
    const renderOn = (widgets: WidgetData[], connections: unknown[] = []) => {
      connectionsOnMock.mockReturnValue(true);
      const activeDashboard = {
        widgets: [groupsWidget, ...widgets],
        sharedGroups: [],
        connections,
      };
      canvasBoard.current = activeDashboard as unknown as Dashboard;
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        ...mockDashboardContext,
        activeDashboard,
      });
      render(<RandomWidget widget={groupsWidget} />);
      fireEvent.click(
        screen.getByRole('button', { name: /Send to Scoreboard/i })
      );
    };
    afterEach(() => canAccessFeatureMock.mockImplementation(() => false));

    it('creates a Scoreboard and connects it', () => {
      renderOn([]);
      const [, overrides] = mockAddWidget.mock.calls[0] as [
        string,
        { id: string },
      ];
      expect(mockUpdateDashboard).toHaveBeenCalledWith({
        connections: [
          expect.objectContaining({
            kind: 'follow',
            leaderId: 'rnd',
            followerId: overrides.id,
          }),
        ],
      });
    });

    it('fills and connects an existing Scoreboard', () => {
      renderOn([scoreboard('sb', [{ id: 'team-a', name: 'A', score: 4 }])]);
      expect(mockAddWidget).not.toHaveBeenCalled();
      expect(mockUpdateWidget).toHaveBeenCalledWith('sb', {
        config: expect.objectContaining({
          teams: [
            expect.objectContaining({ linkedGroupId: 'g1', score: 0 }),
            expect.objectContaining({ linkedGroupId: 'g2', score: 0 }),
          ],
        }) as unknown,
      });
      expect(mockUpdateDashboard).toHaveBeenCalledWith({
        connections: [
          expect.objectContaining({ leaderId: 'rnd', followerId: 'sb' }),
        ],
      });
    });

    it('keeps scores and adds no second connection when already connected', () => {
      const follow = {
        id: 'f1',
        kind: 'follow',
        leaderId: 'rnd',
        followerId: 'sb',
      };
      renderOn(
        [
          scoreboard('sb', [
            { id: 'group-g1', name: 'Group 1', score: 3, linkedGroupId: 'g1' },
          ]),
        ],
        [follow]
      );
      expect(mockUpdateDashboard).not.toHaveBeenCalledWith(
        expect.objectContaining({ connections: expect.anything() as unknown })
      );
      expect(mockUpdateWidget).toHaveBeenCalledWith('sb', {
        config: expect.objectContaining({
          teams: [
            expect.objectContaining({ id: 'group-g1', score: 3 }),
            expect.objectContaining({ linkedGroupId: 'g2', score: 0 }),
          ],
        }) as unknown,
      });
    });

    it('never takes over a Scoreboard that follows another Randomizer', () => {
      const other = { ...groupsWidget, id: 'rnd2' };
      renderOn(
        [other, scoreboard('sb', [])],
        [{ id: 'f1', kind: 'follow', leaderId: 'rnd2', followerId: 'sb' }]
      );
      expect(mockUpdateWidget).not.toHaveBeenCalledWith(
        'sb',
        expect.anything()
      );
      expect(mockAddWidget).toHaveBeenCalledWith(
        'scoreboard',
        expect.anything()
      );
    });
  });

  describe('stale-closure regression: soundEnabled read from ref mid-spin', () => {
    // Regression test for the stale-closure bug where setInterval callbacks in
    // handlePick (a click handler) captured `soundEnabled` from the closure at
    // click time. If the teacher toggled sound OFF mid-spin, the interval still
    // played ticks using the stale `soundEnabled = true` value from when the
    // spin started.
    //
    // The fix: assign `soundEnabledRef.current = soundEnabled` synchronously in
    // the render body and read `soundEnabledRef.current` inside the callbacks.

    afterEach(() => {
      vi.useRealTimers();
    });

    const makeWidget = (
      visualStyle: string,
      soundEnabled: boolean
    ): WidgetData => ({
      id: 'test-id',
      type: 'random',
      config: {
        firstNames: 'Alice\nBob\nCharlie',
        lastNames: '',
        rosterMode: 'custom',
        mode: 'single',
        visualStyle,
        soundEnabled,
        remainingStudents: [],
      },
      x: 0,
      y: 0,
      w: 300,
      h: 200,
      z: 1,
      flipped: false,
    });

    it('flash: stops playing ticks when soundEnabled is toggled off mid-spin', () => {
      vi.useFakeTimers();
      const playTick = vi.mocked(audioUtils.playTick);

      const { rerender } = render(
        <RandomWidget widget={makeWidget('flash', true)} />
      );

      // Start the spin with soundEnabled = true
      act(() => {
        fireEvent.click(
          screen.getByRole('button', { name: /^Randomize$|^Picking$/ })
        );
      });

      // Let a few ticks fire (interval is 80ms, so 5 ticks ≈ 400ms)
      act(() => {
        vi.advanceTimersByTime(400);
      });

      expect(playTick.mock.calls.length).toBeGreaterThan(0);

      // Teacher toggles sound OFF mid-spin
      rerender(<RandomWidget widget={makeWidget('flash', false)} />);
      playTick.mockClear();

      // Advance time enough for more interval ticks but not past the 20-tick finish
      act(() => {
        vi.advanceTimersByTime(400);
      });

      // With the fix: the interval reads soundEnabledRef.current, which is now
      // false, so no further ticks should fire.
      // Without the fix: stale closure still sees soundEnabled=true.
      expect(playTick).not.toHaveBeenCalled();
    });

    it('slots: stops playing ticks when soundEnabled is toggled off mid-spin', () => {
      vi.useFakeTimers();
      const playTick = vi.mocked(audioUtils.playTick);

      const { rerender } = render(
        <RandomWidget widget={makeWidget('slots', true)} />
      );

      act(() => {
        fireEvent.click(
          screen.getByRole('button', { name: /^Randomize$|^Picking$/ })
        );
      });

      // Let a few ticks fire (interval is 100ms, so 3 ticks ≈ 300ms)
      act(() => {
        vi.advanceTimersByTime(300);
      });

      expect(playTick.mock.calls.length).toBeGreaterThan(0);

      // Toggle sound OFF mid-spin
      rerender(<RandomWidget widget={makeWidget('slots', false)} />);
      playTick.mockClear();

      act(() => {
        vi.advanceTimersByTime(500);
      });

      expect(playTick).not.toHaveBeenCalled();
    });
  });

  describe('Randomize with locks (no sit-out tray)', () => {
    const groupsWidget = (
      override: Partial<RandomConfig> = {}
    ): WidgetData => ({
      id: 'test-id',
      type: 'random',
      config: {
        firstNames: 'Alice\nBob\nCharlie\nDave',
        mode: 'groups',
        rosterMode: 'custom',
        groupSize: 2,
        lastResult: [
          { id: 'g1', names: ['Alice', 'Bob'] },
          { id: 'g2', names: ['Charlie', 'Dave'] },
        ],
        ...override,
      },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    });

    it('keeps locked students in their group after Randomize', () => {
      vi.useFakeTimers();
      try {
        render(
          <RandomWidget
            widget={groupsWidget({
              lockedNames: ['Alice'],
            })}
          />
        );
        act(() => {
          fireEvent.click(
            screen.getByRole('button', { name: /^Randomize$|^Picking$/ })
          );
        });
        act(() => {
          vi.advanceTimersByTime(600);
        });

        const calls = mockUpdateWidget.mock.calls;
        const last = calls[calls.length - 1][1] as {
          config: Record<string, unknown>;
        };
        const result = last.config.lastResult as {
          id: string;
          names: string[];
        }[];
        const g1 = result.find((g) => g.id === 'g1');
        expect(g1?.names).toContain('Alice');
        // Randomize always clears the legacy unassigned bucket.
        expect(last.config.unassignedNames).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('clears any legacy unassignedNames on randomize', () => {
      vi.useFakeTimers();
      try {
        render(
          <RandomWidget
            widget={groupsWidget({
              unassignedNames: ['Eve'],
              lockedNames: [],
            })}
          />
        );
        act(() => {
          fireEvent.click(
            screen.getByRole('button', { name: /^Randomize$|^Picking$/ })
          );
        });
        act(() => {
          vi.advanceTimersByTime(600);
        });

        const calls = mockUpdateWidget.mock.calls;
        const last = calls[calls.length - 1][1] as {
          config: Record<string, unknown>;
        };
        expect(last.config.unassignedNames).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  // ── Regression: stale-closure in flash/slots setInterval (PR #1749 parity)
  //
  // Before the fix, the setInterval callback in the 'flash' and 'slots' visual
  // styles captured `soundEnabled` by value at creation time. If the widget
  // re-rendered with soundEnabled=false mid-spin, the interval still called
  // playTick on every subsequent tick (stale closure).
  //
  // After the fix, the callback reads from soundEnabledRef.current, which is
  // updated synchronously on every render, so toggling soundEnabled off mid-
  // spin silences all remaining ticks immediately.
  describe('stale-closure regression — flash interval reads latest soundEnabled via ref', () => {
    const makeWidget = (soundEnabled: boolean): WidgetData => ({
      id: 'sc-test-id',
      type: 'random',
      config: {
        firstNames: 'Alice\nBob\nCharlie',
        lastNames: '',
        mode: 'single',
        visualStyle: 'flash',
        soundEnabled,
        rosterMode: 'custom',
        remainingStudents: [],
      },
      x: 0,
      y: 0,
      w: 400,
      h: 300,
      z: 1,
      flipped: false,
    });

    afterEach(() => {
      vi.useRealTimers();
      // Restore the vi.spyOn(audioUtils, 'playTick') created inside the test so
      // the spy wrapper doesn't persist on the module namespace and stack with
      // spies in other tests (which would inflate recorded call counts).
      vi.restoreAllMocks();
    });

    it('stops calling playTick after soundEnabled is toggled off mid-spin', () => {
      vi.useFakeTimers();
      const playTickSpy = vi.spyOn(audioUtils, 'playTick');

      const { rerender } = render(<RandomWidget widget={makeWidget(true)} />);

      // Start a spin (flash mode, soundEnabled=true)
      act(() => {
        fireEvent.click(
          screen.getByRole('button', { name: /^Randomize$|^Picking$/ })
        );
      });

      // Advance 3 ticks (3 × 80 ms = 240 ms). Each tick should play a sound
      // because soundEnabled is still true.
      act(() => {
        vi.advanceTimersByTime(240);
      });
      const ticksWithSoundOn = playTickSpy.mock.calls.length;
      expect(ticksWithSoundOn).toBeGreaterThan(0);

      // Now toggle soundEnabled off by re-rendering with the updated widget.
      // The stale-closure bug would have ignored this change and continued
      // calling playTick for all remaining ticks.
      playTickSpy.mockClear();
      rerender(<RandomWidget widget={makeWidget(false)} />);

      // Advance enough time for the remaining ticks (the flash interval fires
      // for >20 ticks × 80ms = 1680ms total; we are at 240ms, so ~1500ms remain).
      act(() => {
        vi.advanceTimersByTime(1600);
      });

      // With the ref fix: soundEnabledRef.current is false, so playTick must
      // NOT have been called after the re-render.
      // Without the fix: playTick would have been called for every remaining
      // tick because the closure captured soundEnabled=true at creation time.
      expect(playTickSpy.mock.calls.length).toBe(0);
    });
  });
});

// ─── Roster groups (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D5/D10-D14) ───────

describe('RandomWidget — class groups', () => {
  const student = (id: string, first: string) => ({
    id,
    firstName: first,
    lastName: 'L',
    pin: id.slice(-2),
  });
  const roster = {
    id: 'r1',
    name: 'Sample 3',
    driveFileId: null,
    studentCount: 6,
    createdAt: 0,
    students: [
      student('s1', 'Ann'),
      student('s2', 'Ben'),
      student('s3', 'Cal'),
      student('s4', 'Dee'),
      student('s5', 'Eve'),
      student('s6', 'Fay'),
    ],
    groups: [
      { id: 'g1', name: 'Modified Assessments', studentIds: ['s1', 's2'] },
      { id: 'g2', name: 'Table 4', studentIds: ['s3', 's4', 's5'] },
    ],
  };

  const widgetWith = (config: Partial<RandomConfig>): WidgetData => ({
    id: 'w1',
    type: 'random',
    config: { mode: 'single', rosterMode: 'class', ...config },
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    z: 1,
    flipped: false,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    canAccessFeatureMock.mockImplementation(() => true);
    rosterGroupsRolloutMock.mockReturnValue({ enabled: true });
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      ...mockDashboardContext,
      rosters: [roster],
      viewerRosterId: 'r1',
      setViewerRoster: vi.fn(),
    });
  });

  // The class chip's accessible name carries the pool SIZE, never the group's name.
  const classChipLabel = () =>
    screen
      .getByRole('button', { name: /Active class/i })
      .getAttribute('aria-label') ?? '';

  // Runs a groups-mode randomize and returns the names actually drawn.
  const drawnNames = (config: Partial<RandomConfig>): string[] => {
    vi.useFakeTimers();
    try {
      render(
        <RandomWidget widget={widgetWith({ mode: 'groups', ...config })} />
      );
      act(() => {
        fireEvent.click(
          screen.getByRole('button', { name: /^Randomize$|^Picking$/ })
        );
      });
      act(() => {
        vi.advanceTimersByTime(600);
      });
      const calls = mockUpdateWidget.mock.calls;
      const last = calls[calls.length - 1][1] as {
        config: { lastResult?: RandomGroup[] };
      };
      return (last.config.lastResult ?? []).flatMap((g) => g.names);
    } finally {
      vi.useRealTimers();
    }
  };

  it('narrows the pool to the selected group', () => {
    expect(drawnNames({ rosterPoolGroupId: 'g1' }).sort()).toEqual([
      'Ann L',
      'Ben L',
    ]);
  });

  it('draws the whole class when no group is picked', () => {
    expect(drawnNames({})).toHaveLength(6);
  });

  it('keeps a locked group together in one output group', () => {
    vi.useFakeTimers();
    try {
      render(
        <RandomWidget
          widget={widgetWith({
            mode: 'groups',
            groupSize: 2,
            lockedRosterGroupIds: ['g2'],
          })}
        />
      );
      act(() => {
        fireEvent.click(
          screen.getByRole('button', { name: /^Randomize$|^Picking$/ })
        );
      });
      act(() => {
        vi.advanceTimersByTime(600);
      });
      const calls = mockUpdateWidget.mock.calls;
      const last = calls[calls.length - 1][1] as {
        config: { lastResult?: RandomGroup[] };
      };
      const groups = last.config.lastResult ?? [];
      // Three locked members stay in one group despite a size of 2 (D12).
      const cohort = groups.find((g) => g.names.includes('Cal L'));
      expect(cohort?.names.sort()).toEqual(['Cal L', 'Dee L', 'Eve L']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('draws from the whole class when no group is picked', () => {
    render(<RandomWidget widget={widgetWith({})} />);
    expect(classChipLabel()).not.toMatch(/group of/i);
  });

  it('never shows the group name on the front face', () => {
    const { container } = render(
      <RandomWidget widget={widgetWith({ rosterPoolGroupId: 'g1' })} />
    );
    expect(container.textContent).not.toContain('Modified Assessments');
    expect(classChipLabel()).not.toContain('Modified Assessments');
  });

  it('counts the pool after absences, not before', () => {
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      ...mockDashboardContext,
      rosters: [
        {
          ...roster,
          absent: { date: getLocalIsoDate(), studentIds: ['s1'] },
        },
      ],
      viewerRosterId: 'r1',
      setViewerRoster: vi.fn(),
    });
    render(<RandomWidget widget={widgetWith({ rosterPoolGroupId: 'g1' })} />);
    // The button counts today's absences alongside the group's size.
    expect(classChipLabel()).toMatch(/1 student.*marked absent/i);
    expect(classChipLabel()).toMatch(/group of 2/i);
  });

  it('falls back to the whole class when the group is gone', () => {
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      ...mockDashboardContext,
      rosters: [{ ...roster, groups: [] }],
      viewerRosterId: 'r1',
      setViewerRoster: vi.fn(),
    });
    render(<RandomWidget widget={widgetWith({ rosterPoolGroupId: 'g1' })} />);
    expect(classChipLabel()).not.toMatch(/group of/i);
  });

  it('ignores a saved pool entirely when the rollout switch is off', () => {
    rosterGroupsRolloutMock.mockReturnValue({ enabled: false });
    expect(drawnNames({ rosterPoolGroupId: 'g1' })).toHaveLength(6);
  });

  it('ignores a saved pool entirely without the feature permission', () => {
    canAccessFeatureMock.mockReturnValue(false);
    expect(drawnNames({ rosterPoolGroupId: 'g1' })).toHaveLength(6);
  });

  it('stops honouring a saved lock when the rollout switch is off', () => {
    rosterGroupsRolloutMock.mockReturnValue({ enabled: false });
    vi.useFakeTimers();
    try {
      render(
        <RandomWidget
          widget={widgetWith({
            mode: 'groups',
            groupSize: 2,
            lockedRosterGroupIds: ['g2'],
          })}
        />
      );
      act(() => {
        fireEvent.click(
          screen.getByRole('button', { name: /^Randomize$|^Picking$/ })
        );
      });
      act(() => {
        vi.advanceTimersByTime(600);
      });
      const calls = mockUpdateWidget.mock.calls;
      const last = calls[calls.length - 1][1] as {
        config: { lastResult?: RandomGroup[] };
      };
      // Size 2 governs everything again, so the 3-member cohort is split.
      const sizes = (last.config.lastResult ?? []).map((g) => g.names.length);
      expect(Math.max(...sizes)).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('RandomWidget — each widget keeps its own class', () => {
  const student = (id: string) => ({
    id,
    firstName: id,
    lastName: 'L',
    pin: '00',
  });
  const classA = {
    id: 'rA',
    name: 'Class A',
    driveFileId: null,
    studentCount: 2,
    createdAt: 0,
    students: [student('a1'), student('a2')],
  };
  const classB = {
    id: 'rB',
    name: 'Class B',
    driveFileId: null,
    studentCount: 2,
    createdAt: 0,
    students: [student('b1'), student('b2')],
  };
  const widgetWith = (config: Partial<RandomConfig>): WidgetData => ({
    id: 'w1',
    type: 'random',
    config: { mode: 'groups', rosterMode: 'class', ...config },
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    z: 1,
    flipped: false,
  });
  const boardOn = (defaultRosterId?: string) =>
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      ...mockDashboardContext,
      activeDashboard: { widgets: [], sharedGroups: [], defaultRosterId },
      rosters: [classA, classB],
      viewerRosterId: null,
      setViewerRoster: vi.fn(),
    });
  const configWrites = () =>
    mockUpdateWidget.mock.calls.map(
      (c) => (c[1] as { config: Partial<RandomConfig> }).config
    );
  const chip = (name: string) =>
    screen.getByRole('button', { name: new RegExp(`Active class: ${name}`) });
  const pickClass = (from: string, to: string) => {
    fireEvent.click(chip(from));
    fireEvent.click(
      screen.getByRole('menuitemradio', { name: new RegExp(to) })
    );
  };
  const groupsOfA: RandomGroup[] = [
    { id: 'g1', names: ['a1 L', 'a2 L'], studentIds: ['a1', 'a2'] },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows its own class when the board's class is another", () => {
    boardOn('rB');
    render(<RandomWidget widget={widgetWith({ rosterId: 'rA' })} />);
    expect(chip('Class A')).toBeInTheDocument();
  });

  it("keeps its groups when the board's class changes", () => {
    boardOn('rA');
    const widget = widgetWith({ rosterId: 'rA', lastResult: groupsOfA });
    const { rerender } = render(<RandomWidget widget={widget} />);
    boardOn('rB');
    rerender(<RandomWidget widget={widget} />);
    expect(configWrites().some((c) => c.lastResult === null)).toBe(false);
    expect(chip('Class A')).toBeInTheDocument();
  });

  it('pins an older widget to the class its groups came from', () => {
    boardOn('rB');
    render(<RandomWidget widget={widgetWith({ lastResult: groupsOfA })} />);
    expect(configWrites()).toContainEqual({ rosterId: 'rA' });
    expect(configWrites().some((c) => c.lastResult === null)).toBe(false);
  });

  it("pins an older widget to the board's class", () => {
    boardOn('rB');
    render(<RandomWidget widget={widgetWith({})} />);
    expect(configWrites()).toContainEqual({ rosterId: 'rB' });
  });

  it("keeps the draw when its class isn't one of this user's classes", () => {
    const set = (rosters: unknown[]) =>
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        ...mockDashboardContext,
        rosters,
        viewerRosterId: null,
        setViewerRoster: vi.fn(),
      });
    set([]);
    const widget = widgetWith({
      rosterId: 'owner-class',
      lastResult: groupsOfA,
    });
    const { rerender } = render(<RandomWidget widget={widget} />);
    set([classA, classB]);
    rerender(<RandomWidget widget={widget} />);
    expect(configWrites().some((c) => c.lastResult === null)).toBe(false);
  });

  it("switches the viewer's own class on a view-only board", () => {
    const setViewerRoster = vi.fn();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      ...mockDashboardContext,
      rosters: [classA, classB],
      viewerRosterId: 'rA',
      isActiveBoardReadOnly: true,
      setViewerRoster,
    });
    render(<RandomWidget widget={widgetWith({})} />);
    pickClass('Class A', 'Class B');
    expect(setViewerRoster).toHaveBeenCalledWith('rB');
    expect(configWrites().some((c) => c.rosterId === 'rB')).toBe(false);
  });

  it("picking a class sets this widget's class and clears its draw", () => {
    boardOn('rA');
    render(
      <RandomWidget
        widget={widgetWith({ rosterId: 'rA', lastResult: groupsOfA })}
      />
    );
    pickClass('Class A', 'Class B');
    const write = configWrites().find((c) => c.rosterId === 'rB');
    expect(write).toMatchObject({ rosterId: 'rB', lastResult: null });
  });
});

describe('RandomWidget — groups mode by group count', () => {
  const names = Array.from({ length: 21 }, (_, i) => `Student${i + 1}`);

  const countWidget = (override: Partial<RandomConfig> = {}): WidgetData => ({
    id: 'test-id',
    type: 'random',
    config: {
      firstNames: names.join('\n'),
      lastNames: '',
      mode: 'groups',
      rosterMode: 'custom',
      groupingMode: 'count',
      numGroups: 6,
      ...override,
    },
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    z: 1,
    flipped: false,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockDashboardContext
    );
  });

  const randomize = () => {
    act(() => {
      fireEvent.click(
        screen.getByRole('button', { name: /^Randomize$|^Picking$/ })
      );
    });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    const calls = mockUpdateWidget.mock.calls;
    const last = calls[calls.length - 1][1] as {
      config: { lastResult?: RandomGroup[] };
    };
    return last.config.lastResult ?? [];
  };

  it('makes exactly the requested number of groups when the roster does not divide evenly', () => {
    vi.useFakeTimers();
    try {
      render(<RandomWidget widget={countWidget()} />);
      const groups = randomize();
      expect(groups).toHaveLength(6);
      const sizes = groups.map((g) => g.names.length).sort((a, b) => a - b);
      // 21 students across 6 groups: the remainder spreads, so 3s and 4s only.
      expect(sizes).toEqual([3, 3, 3, 4, 4, 4]);
      expect(groups.flatMap((g) => g.names).sort()).toEqual([...names].sort());
    } finally {
      vi.useRealTimers();
    }
  });

  it('still chunks by members per group in size mode', () => {
    vi.useFakeTimers();
    try {
      render(
        <RandomWidget
          widget={countWidget({ groupingMode: 'size', groupSize: 5 })}
        />
      );
      const sizes = randomize().map((g) => g.names.length);
      expect(Math.max(...sizes)).toBe(5);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows one empty group card per requested group before any pick', () => {
    render(<RandomWidget widget={countWidget({ numGroups: 6 })} />);
    expect(screen.getByText('Teal Turtles')).toBeInTheDocument();
    expect(screen.queryByText('Pink Pelicans')).not.toBeInTheDocument();
  });

  it('the stepper writes numGroups in count mode', () => {
    render(<RandomWidget widget={countWidget()} />);
    const stepper = screen.getByRole('group', { name: /Number of Groups/i });
    fireEvent.click(
      stepper.querySelector(
        'button[aria-label*="Increase"]'
      ) as HTMLButtonElement
    );
    const calls = mockUpdateWidget.mock.calls;
    const lastConfig = (
      calls[calls.length - 1][1] as { config: Record<string, unknown> }
    ).config;
    expect(lastConfig).toEqual({ numGroups: 7 });
  });

  it('switches from group size to group count without changing how many groups are shown', () => {
    // numGroups is 6 here, left over from an earlier count-mode session: the
    // switch must seed from what size mode is showing, not from that leftover.
    render(
      <RandomWidget
        widget={countWidget({ groupingMode: 'size', groupSize: 5 })}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Switch to number of groups/i })
    );
    const calls = mockUpdateWidget.mock.calls;
    const lastConfig = (
      calls[calls.length - 1][1] as { config: Record<string, unknown> }
    ).config;
    // 21 students at 5 per group already showed 5 cards; keep 5.
    expect(lastConfig).toEqual({ groupingMode: 'count', numGroups: 5 });
  });

  it('switches back from group count to group size', () => {
    render(<RandomWidget widget={countWidget({ numGroups: 6 })} />);
    fireEvent.click(
      screen.getByRole('button', { name: /Switch to students per group/i })
    );
    const calls = mockUpdateWidget.mock.calls;
    const lastConfig = (
      calls[calls.length - 1][1] as { config: Record<string, unknown> }
    ).config;
    expect(lastConfig).toEqual({ groupingMode: 'size', groupSize: 4 });
  });

  it('warns when the class cannot fill the requested number of groups', () => {
    vi.useFakeTimers();
    try {
      render(
        <RandomWidget
          widget={countWidget({ firstNames: 'Alice\nBob', numGroups: 6 })}
        />
      );
      const groups = randomize();
      expect(groups).toHaveLength(2);
      expect(mockAddToast).toHaveBeenCalledWith(
        expect.stringContaining('Only 2 groups fit this class'),
        'warning'
      );
    } finally {
      vi.useRealTimers();
    }
  });

  describe('auto-start timer', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('restarts an expired timer from its full duration after a pick', async () => {
      vi.useFakeTimers();
      const timer: WidgetData = {
        id: 'timer-1',
        type: 'time-tool',
        config: {
          mode: 'timer',
          visualType: 'digital',
          duration: 120,
          elapsedTime: 0,
          isRunning: false,
          startTime: null,
          selectedSound: 'Gong',
        },
        x: 0,
        y: 0,
        w: 300,
        h: 300,
        z: 1,
        flipped: false,
      };
      (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        ...mockDashboardContext,
        activeDashboard: { widgets: [timer], sharedGroups: [] },
      });
      render(
        <RandomWidget
          widget={{
            id: 'test-id',
            type: 'random',
            config: {
              firstNames: 'Alice\nBob\nCharlie',
              lastNames: '',
              rosterMode: 'custom',
              mode: 'single',
              visualStyle: 'flash',
              soundEnabled: false,
              remainingStudents: [],
              autoStartTimer: true,
            },
            x: 0,
            y: 0,
            w: 300,
            h: 200,
            z: 1,
            flipped: false,
          }}
        />
      );

      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: /^Randomize$|^Picking$/ })
        );
        await vi.advanceTimersByTimeAsync(5000);
      });

      const timerCall = mockUpdateWidget.mock.calls.find(
        ([id]) => id === 'timer-1'
      ) as [string, Partial<WidgetData>] | undefined;
      expect(timerCall?.[1].config).toMatchObject({
        isRunning: true,
        elapsedTime: 120,
      });
    });
  });
});

describe('RandomWidget single pick round boundary', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not open a fresh round with the name that closed the last one', async () => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockDashboardContext
    );
    render(
      <RandomWidget
        widget={{
          id: 'test-id',
          type: 'random',
          config: {
            firstNames: 'Alice\nBob',
            lastNames: '',
            rosterMode: 'custom',
            mode: 'single',
            visualStyle: 'flash',
            soundEnabled: false,
            remainingStudents: [],
            lastResult: 'Alice',
          },
          x: 0,
          y: 0,
          w: 300,
          h: 200,
          z: 1,
          flipped: false,
        }}
      />
    );

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: /^Randomize$|^Picking$/ })
      );
      await vi.advanceTimersByTimeAsync(5000);
    });

    const pick = mockUpdateWidget.mock.calls.find(
      ([id, u]) =>
        id === 'test-id' &&
        (u as Partial<WidgetData>).config !== undefined &&
        'lastResult' in ((u as Partial<WidgetData>).config as object)
    ) as [string, Partial<WidgetData>] | undefined;
    expect(pick?.[1].config).toMatchObject({
      lastResult: 'Bob',
      remainingStudents: ['Alice'],
    });
  });
});

describe('RandomWidget avoid recent partners', () => {
  afterEach(() => {
    vi.useRealTimers();
    canAccessFeatureMock.mockImplementation(() => false);
  });

  const renderGroups = (avoidRecentPartners: boolean) =>
    render(
      <RandomWidget
        widget={{
          id: 'test-id',
          type: 'random',
          config: {
            firstNames: 'A\nB\nC\nD\nE\nF',
            lastNames: '',
            rosterMode: 'custom',
            mode: 'groups',
            groupSize: 2,
            soundEnabled: false,
            avoidRecentPartners,
            recentGroupings: [
              {
                scope: 'custom',
                groups: [
                  { names: ['A', 'B'] },
                  { names: ['C', 'D'] },
                  { names: ['E', 'F'] },
                ],
              },
            ],
          },
          x: 0,
          y: 0,
          w: 300,
          h: 200,
          z: 1,
          flipped: false,
        }}
      />
    );

  const randomize = async () => {
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: /^Randomize$|^Picking$/ })
      );
      await vi.advanceTimersByTimeAsync(2000);
    });
    const call = mockUpdateWidget.mock.calls.find(
      ([id, u]) =>
        id === 'test-id' &&
        'lastResult' in (((u as Partial<WidgetData>).config ?? {}) as object)
    ) as [string, Partial<WidgetData>] | undefined;
    return call?.[1].config as RandomConfig;
  };

  const pairs = (groups: RandomGroup[]) =>
    groups.map((g) => [...g.names].sort().join(''));

  it("splits up last round's partners and remembers the new round", async () => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockDashboardContext
    );
    renderGroups(true);
    const config = await randomize();
    const made = config.lastResult as RandomGroup[];
    expect(pairs(made)).not.toContain('AB');
    expect(pairs(made)).not.toContain('CD');
    expect(pairs(made)).not.toContain('EF');
    expect(config.recentGroupings).toHaveLength(2);
    expect(config.recentGroupings?.[1].groups.map((g) => g.names)).toEqual(
      made.map((g) => g.names)
    );
  });

  const baseWidget = (config: Partial<RandomConfig>) => ({
    id: 'test-id',
    type: 'random' as const,
    config: {
      firstNames: 'A\nB\nC\nD',
      lastNames: '',
      rosterMode: 'custom',
      mode: 'groups',
      groupSize: 2,
      soundEnabled: false,
      avoidRecentPartners: true,
      recentGroupings: [
        {
          scope: 'custom',
          groups: [{ names: ['A', 'B'] }, { names: ['C', 'D'] }],
        },
      ],
      ...config,
    } as RandomConfig,
    x: 0,
    y: 0,
    w: 300,
    h: 200,
    z: 1,
    flipped: false,
  });

  const setup = () => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockDashboardContext
    );
  };

  const lastConfig = () => {
    const call = mockUpdateWidget.mock.calls.find(
      ([id, u]) =>
        id === 'test-id' &&
        'lastResult' in (((u as Partial<WidgetData>).config ?? {}) as object)
    ) as [string, Partial<WidgetData>] | undefined;
    return call?.[1].config as RandomConfig;
  };

  const shown: RandomGroup[] = [
    { id: 'g1', names: ['A', 'B'] },
    { id: 'g2', names: ['C', 'D'] },
  ];

  it('records nothing for Rotate without locks', () => {
    setup();
    render(<RandomWidget widget={baseWidget({ lastResult: shown })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Rotate groups' }));
    expect(lastConfig()).not.toHaveProperty('recentGroupings');
  });

  it('adds a round when Rotate moves locked-around students', () => {
    setup();
    render(
      <RandomWidget
        widget={baseWidget({
          firstNames: 'A\nB\nC\nD\nE\nF',
          lastResult: [
            { id: 'g1', names: ['A', 'B'] },
            { id: 'g2', names: ['C', 'D'] },
            { id: 'g3', names: ['E', 'F'] },
          ],
          lockedNames: ['A'],
        })}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Rotate groups' }));
    const config = lastConfig();
    const rotated = config.lastResult as RandomGroup[];
    expect(config.recentGroupings).toHaveLength(2);
    expect(config.recentGroupings?.[1].groups.map((g) => g.names)).toEqual(
      rotated.map((g) => g.names)
    );
  });

  const drag = (name: string, from: string, to: string) =>
    act(() => {
      (dnd.dragEnd as ((e: unknown) => void) | null)?.({
        active: { data: { current: { name, sourceZoneId: from } } },
        over: { id: `group:${to}` },
      });
    });

  it('replaces the matching newest round when a student is dragged', () => {
    setup();
    render(<RandomWidget widget={baseWidget({ lastResult: shown })} />);
    drag('A', 'g1', 'g2');
    const config = lastConfig();
    expect(config.recentGroupings).toHaveLength(1);
    expect(config.recentGroupings?.[0].groups.map((g) => g.names)).toEqual(
      (config.lastResult as RandomGroup[]).map((g) => g.names)
    );
  });

  it('keeps a stored round when the first drag lands on placeholders', () => {
    setup();
    vi.spyOn(crypto, 'randomUUID')
      .mockReturnValueOnce('00000000-0000-4000-8000-000000000001')
      .mockReturnValueOnce('00000000-0000-4000-8000-000000000002');
    render(<RandomWidget widget={baseWidget({})} />);
    drag('A', 'roster', '00000000-0000-4000-8000-000000000001');
    const stored = lastConfig().recentGroupings;
    expect(stored?.[0].groups.map((g) => g.names)).toEqual([
      ['A', 'B'],
      ['C', 'D'],
    ]);
  });

  it('changes nothing with the setting off', async () => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockDashboardContext
    );
    renderGroups(false);
    const config = await randomize();
    expect(config).not.toHaveProperty('recentGroupings');
  });
});

describe('RandomWidget double pick while audio is suspended', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs a single pick when Randomize is clicked twice before resume resolves', async () => {
    vi.useFakeTimers();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockDashboardContext
    );
    mockUpdateWidget.mockClear();
    const resolvers: Array<() => void> = [];
    const ctx = {
      state: 'suspended',
      resume: vi.fn(
        () =>
          new Promise<void>((r) => {
            resolvers.push(r);
          })
      ),
    };
    (
      audioUtils.getAudioCtx as unknown as ReturnType<typeof vi.fn>
    ).mockReturnValue(ctx);
    const widget: WidgetData = {
      id: 'dbl',
      type: 'random',
      config: { firstNames: 'Alice\nBob\nCara\nDan', mode: 'single' },
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      flipped: false,
    };
    render(<RandomWidget widget={widget} />);
    const btn = screen.getAllByRole('button', {
      name: /^Randomize$|^Picking$/,
    })[0];
    fireEvent.click(btn);
    fireEvent.click(btn);
    await act(async () => {
      resolvers.forEach((r) => r());
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    const picks = mockUpdateWidget.mock.calls.filter(
      ([, patch]) => (patch as { config?: RandomConfig }).config?.lastResult
    );
    expect(picks).toHaveLength(1);
  });
});

describe('RandomWidget unmount mid-spin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // An earlier test leaves a suspended AudioContext whose resume never settles.
    vi.mocked(audioUtils.getAudioCtx).mockReturnValue(null);
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockDashboardContext
    );
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(['flash', 'slots', 'wheel'])(
    '%s: saves the pick once on unmount, then stops ticking and writing',
    (visualStyle) => {
      vi.useFakeTimers();
      const widget: WidgetData = {
        id: 'test-id',
        type: 'random',
        config: {
          firstNames: 'Alice\nBob\nCharlie',
          lastNames: '',
          rosterMode: 'custom',
          mode: 'single',
          visualStyle,
          soundEnabled: true,
          remainingStudents: [],
        },
        x: 0,
        y: 0,
        w: 300,
        h: 200,
        z: 1,
        flipped: false,
      };
      const { unmount } = render(<RandomWidget widget={widget} />);
      act(() => {
        fireEvent.click(
          screen.getByRole('button', { name: /^Randomize$|^Picking$/ })
        );
      });
      act(() => {
        vi.advanceTimersByTime(300);
      });
      mockUpdateWidget.mockClear();
      unmount();
      expect(mockUpdateWidget).toHaveBeenCalledTimes(1);
      expect(mockUpdateWidget).toHaveBeenCalledWith('test-id', {
        config: expect.objectContaining({
          lastResult: expect.any(String) as unknown,
        }) as unknown,
      });
      vi.mocked(audioUtils.playTick).mockClear();
      mockUpdateWidget.mockClear();
      act(() => {
        vi.advanceTimersByTime(10_000);
      });
      expect(audioUtils.playTick).not.toHaveBeenCalled();
      expect(audioUtils.playWinner).not.toHaveBeenCalled();
      expect(mockUpdateWidget).not.toHaveBeenCalled();
    }
  );
});
