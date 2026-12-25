import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { WidgetData } from '@/types';
import { RandomWidget } from '@/components/widgets/random/RandomWidget';

const mockUpdateWidget = vi.fn();
const mockUpdateDashboard = vi.fn();

let mockActiveDashboard: {
  widgets: { id: string; type: string; config: Record<string, unknown> }[];
} = {
  widgets: [],
};

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    updateWidget: mockUpdateWidget,
    updateDashboard: mockUpdateDashboard,
    rosters: [],
    viewerRosterId: null,
    activeDashboard: mockActiveDashboard,
    addToast: vi.fn(),
    addWidget: vi.fn(),
  }),
}));

vi.mock('@/context/dashboardCanvasStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/context/dashboardCanvasStore')>()),
  ...(await import('@/tests/testHelpers/idleCanvasStore')).idleCanvasStore,
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ canAccessFeature: () => false }),
}));
vi.mock('@/hooks/useRosterGroupsIntegrationSettings', () => ({
  useRosterGroupsIntegrationSettings: () => ({ enabled: false }),
}));

vi.mock('@/components/widgets/random/audioUtils', () => ({
  getAudioCtx: vi.fn(),
  playTick: vi.fn(),
  playWinner: vi.fn(),
}));

vi.mock('@/components/widgets/random/RandomFlash', () => ({
  RANDOM_FLASH_PLACEHOLDER: 'Ready?',
  RandomFlash: ({
    fontSize,
    displayResult,
  }: {
    fontSize?: string;
    displayResult?: string | string[] | string[][] | null;
  }) => (
    <div data-testid="random-flash" data-font-size={fontSize ?? ''}>
      {(displayResult as string) ?? 'Ready?'}
    </div>
  ),
}));

const renderWidget = (widget: WidgetData) => {
  return render(<RandomWidget widget={widget} />);
};

describe('RandomWidget', () => {
  const mockWidget: WidgetData = {
    id: 'random-1',
    type: 'random',
    x: 0,
    y: 0,
    w: 400,
    h: 400,
    z: 1,
    flipped: false,
    config: {
      mode: 'single',
      firstNames: 'Alice\nBob\nCharlie',
      lastNames: '',
      remainingStudents: ['Alice', 'Bob'],
      lastResult: 'Charlie',
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockActiveDashboard = { widgets: [] };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders the remaining count when in single mode', () => {
    renderWidget(mockWidget);
    expect(screen.getByText('2 Left')).toBeInTheDocument();
  });

  it('renders the reset button when in single mode and there are remaining students or a last result', () => {
    renderWidget(mockWidget);
    const resetButton = screen.getByTitle('Reset student pool');
    expect(resetButton).toBeInTheDocument();
    expect(resetButton).not.toBeDisabled();
  });

  it('calls updateWidget and resets local state when reset button is clicked', () => {
    renderWidget(mockWidget);
    expect(screen.getByText('Charlie')).toBeInTheDocument();

    const resetButton = screen.getByTitle('Reset student pool');
    fireEvent.click(resetButton);

    expect(mockUpdateWidget).toHaveBeenCalledWith('random-1', {
      config: expect.objectContaining({
        remainingStudents: [],
        lastResult: null,
      }),
    });

    expect(screen.queryByText('Charlie')).not.toBeInTheDocument();
  });

  it('does not render remaining count when in groups mode', () => {
    const groupWidget = {
      ...mockWidget,
      config: { ...mockWidget.config, mode: 'groups' },
    } as unknown as WidgetData;
    renderWidget(groupWidget);
    expect(screen.queryByText(/Left/)).not.toBeInTheDocument();
  });

  it('disables reset button when no students are remaining and no last result', () => {
    const emptyWidget = {
      ...mockWidget,
      config: {
        ...mockWidget.config,
        remainingStudents: [],
        lastResult: null,
      },
    } as unknown as WidgetData;
    renderWidget(emptyWidget);
    const resetButton = screen.getByTitle('Reset student pool');
    expect(resetButton).toBeDisabled();
  });

  describe('text scaling', () => {
    it('assigns a smaller font size for longer words than for shorter ones', () => {
      const shortWidget = {
        ...mockWidget,
        config: {
          firstNames: 'Alice',
          lastNames: '',
          mode: 'single',
          remainingStudents: [],
          lastResult: 'Alice',
        },
      } as unknown as WidgetData;

      const longWidget = {
        ...mockWidget,
        config: {
          firstNames: 'Christopher',
          lastNames: '',
          mode: 'single',
          remainingStudents: [],
          lastResult: 'Christopher',
        },
      } as unknown as WidgetData;

      const { unmount } = renderWidget(shortWidget);
      const shortFontSize = screen
        .getByTestId('random-flash')
        .getAttribute('data-font-size');
      unmount();

      renderWidget(longWidget);
      const longFontSize = screen
        .getByTestId('random-flash')
        .getAttribute('data-font-size');

      expect(shortFontSize).toBe('min(15cqw, 60cqh)');
      expect(longFontSize).toBe('min(7cqw, 60cqh)');
    });

    it('sizes font by the longest WORD, not the full name length', () => {
      const multiWordWidget = {
        ...mockWidget,
        config: {
          firstNames: 'Christopher',
          lastNames: 'Robertson',
          mode: 'single',
          remainingStudents: [],
          lastResult: 'Christopher Robertson',
        },
      } as unknown as WidgetData;

      const singleWordWidget = {
        ...mockWidget,
        config: {
          firstNames: 'Christopher',
          lastNames: '',
          mode: 'single',
          remainingStudents: [],
          lastResult: 'Christopher',
        },
      } as unknown as WidgetData;

      const { unmount } = renderWidget(multiWordWidget);
      const multiFontSize = screen
        .getByTestId('random-flash')
        .getAttribute('data-font-size');
      unmount();

      renderWidget(singleWordWidget);
      const singleFontSize = screen
        .getByTestId('random-flash')
        .getAttribute('data-font-size');

      expect(multiFontSize).toBe('min(7cqw, 60cqh)');
      expect(singleFontSize).toBe('min(7cqw, 60cqh)');
    });

    it('produces a valid font size for words longer than 18 characters', () => {
      const longWordWidget = {
        ...mockWidget,
        config: {
          firstNames: 'Supercalifragilisticexpialidocious',
          lastNames: '',
          mode: 'single',
          remainingStudents: [],
          lastResult: 'Supercalifragilisticexpialidocious',
        },
      } as unknown as WidgetData;

      renderWidget(longWordWidget);
      const fontSize = screen
        .getByTestId('random-flash')
        .getAttribute('data-font-size');

      expect(fontSize).toBe('min(4cqw, 60cqh)');
    });

    it('uses the 6-char placeholder length when lastResult is empty, regardless of roster word length', () => {
      const placeholderWidget = {
        ...mockWidget,
        config: {
          firstNames: 'Q', // maxWordLength = 1
          lastNames: '',
          mode: 'single',
          remainingStudents: [],
          lastResult: null,
        },
      } as unknown as WidgetData;

      renderWidget(placeholderWidget);
      const fontSize = screen
        .getByTestId('random-flash')
        .getAttribute('data-font-size');

      expect(fontSize).toBe('min(13cqw, 60cqh)');
    });

    it('splits multi-word display strings on ASCII whitespace only — NBSP-joined names stay one word so the font sizes for the unbreakable rendered width', () => {
      const nbspWidget = {
        ...mockWidget,
        config: {
          firstNames: 'Mary Smith',
          lastNames: '',
          mode: 'single',
          remainingStudents: [],
          lastResult: 'Mary Smith',
        },
      } as unknown as WidgetData;

      renderWidget(nbspWidget);
      const fontSize = screen
        .getByTestId('random-flash')
        .getAttribute('data-font-size');

      expect(fontSize).toBe('min(8cqw, 60cqh)');
    });

    it('sizes regular-space multi-word names to the longest single word (wraps at the space)', () => {
      const multiWordWidget = {
        ...mockWidget,
        config: {
          firstNames: 'Mary',
          lastNames: 'Smith',
          mode: 'single',
          remainingStudents: [],
          lastResult: 'Mary Smith',
        },
      } as unknown as WidgetData;

      renderWidget(multiWordWidget);
      const fontSize = screen
        .getByTestId('random-flash')
        .getAttribute('data-font-size');

      expect(fontSize).toBe('min(15cqw, 60cqh)');
    });
  });

  describe('autoStartTimer stale-closure fix', () => {
    it('reads the live activeDashboard when autoStartTimer fires after a flash animation', () => {
      vi.useFakeTimers();

      const oldTimerWidget = {
        id: 'timer-old',
        type: 'time-tool',
        config: { isRunning: false },
      };
      mockActiveDashboard = { widgets: [oldTimerWidget] };

      const autoTimerWidget: WidgetData = {
        id: 'random-1',
        type: 'random',
        x: 0,
        y: 0,
        w: 400,
        h: 400,
        z: 1,
        flipped: false,
        config: {
          mode: 'single',
          firstNames: 'Alice\nBob',
          lastNames: '',
          remainingStudents: [],
          lastResult: null,
          autoStartTimer: true,
          visualStyle: 'flash',
          soundEnabled: false,
        },
      };

      const { rerender } = render(<RandomWidget widget={autoTimerWidget} />);

      const pickButton = screen.getByTitle('Randomize');
      fireEvent.click(pickButton);

      const newTimerWidget = {
        id: 'timer-new',
        type: 'time-tool',
        config: { isRunning: false },
      };
      mockActiveDashboard = { widgets: [newTimerWidget] };
      act(() => {
        rerender(<RandomWidget widget={autoTimerWidget} />);
      });

      act(() => {
        vi.advanceTimersByTime(2000);
      });

      const timerCalls = mockUpdateWidget.mock.calls.filter(
        (args: unknown[]) => args[0] === 'timer-new' || args[0] === 'timer-old'
      );
      expect(timerCalls.length).toBeGreaterThan(0);
      for (const args of timerCalls) {
        expect(args[0]).toBe('timer-new');
      }
    });
  });
});
