import { describe, it, expect, vi, beforeEach, afterEach, Mock } from 'vitest';
import {
  render,
  renderHook,
  screen,
  fireEvent,
  cleanup,
  act,
} from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useDashboard } from '@/context/useDashboard';
import {
  useDashboardCanvasStateGetter,
  useGlobalStyle,
} from '@/context/dashboardCanvasStore';
import {
  Dashboard,
  WidgetData,
  TimeToolConfig,
  DEFAULT_GLOBAL_STYLE,
} from '@/types';
import { TimeToolWidget } from './TimeToolWidget';
import { useTimeTool } from './useTimeTool';

vi.mock('@/hooks/useConnectionsEnabled', () => ({
  useConnectionsEnabled: () => true,
}));

// useTimeTool still reads the legacy context (updateWidget + activeDashboard);
// TimeToolWidget itself now reads globalStyle from the mount-stable store.
vi.mock('@/context/useDashboard');
vi.mock('@/context/dashboardCanvasStore');
const mockAuth = {
  canAccessFeature: vi.fn(() => false),
  canAccessWidget: vi.fn(() => true),
};
vi.mock('@/context/useAuth', () => ({ useAuth: () => mockAuth }));
vi.mock('@/utils/timeToolAudio', () => ({
  playTimerAlert: vi.fn(),
  resumeAudio: vi.fn().mockResolvedValue(undefined),
}));

const mockUpdateWidget = vi.fn();
const mockDashboardContext = {
  activeDashboard: {
    widgets: [],
    globalStyle: DEFAULT_GLOBAL_STYLE,
  },
  updateWidget: mockUpdateWidget,
};

// Helper: find the time display button whose text is split across child spans.
// getByText can't match text distributed across multiple <span> elements,
// so we match on the button's aggregate textContent instead.
const getTimeButton = (time: string) =>
  screen.getByText((_content, el) => {
    return el?.tagName === 'BUTTON' && el?.textContent === time;
  });

// Helper to render widget
const renderWidget = (widget: WidgetData) => {
  return render(<TimeToolWidget widget={widget} />);
};

describe('TimeToolWidget', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    (useDashboard as Mock).mockReturnValue(mockDashboardContext);
    vi.mocked(useGlobalStyle).mockReturnValue(DEFAULT_GLOBAL_STYLE);
    vi.mocked(useDashboardCanvasStateGetter).mockReturnValue(() => ({
      activeDashboard:
        mockDashboardContext.activeDashboard as unknown as Dashboard,
      selectedWidgetId: null,
      selectedWidgetIds: [],
      groupBuildMode: false,
      zoom: 1,
      isActiveBoardReadOnly: false,
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.clearAllMocks();
  });

  const createWidget = (config: Partial<TimeToolConfig> = {}): WidgetData => {
    return {
      id: 'timetool-1',
      type: 'time-tool',
      x: 0,
      y: 0,
      w: 400,
      h: 400,
      z: 1,
      config: {
        mode: 'timer',
        visualType: 'digital',
        duration: 300,
        elapsedTime: 300,
        isRunning: false,
        selectedSound: 'Chime',
        ...config,
      },
    } as WidgetData;
  };

  it('renders time correctly', () => {
    const widget = createWidget({ elapsedTime: 300 });
    renderWidget(widget);
    expect(getTimeButton('05:00')).toBeInTheDocument();
  });

  it('enters editing mode when clicking time display in timer mode', () => {
    const widget = createWidget({ mode: 'timer', isRunning: false });
    renderWidget(widget);

    fireEvent.click(getTimeButton('05:00'));

    expect(screen.getByText('005')).toBeInTheDocument(); // 3-digit minutes
    expect(screen.getByText('00')).toBeInTheDocument();
    // Buttons for 1-9 should be present
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('9')).toBeInTheDocument();
  });

  it('does not enter editing mode when running', () => {
    const widget = createWidget({ mode: 'timer', isRunning: true });
    renderWidget(widget);

    fireEvent.click(getTimeButton('05:00'));

    // Should NOT show the keypad (buttons 1-9)
    expect(screen.queryByText('1')).not.toBeInTheDocument();
  });

  it('updates edit values when clicking keypad', () => {
    const widget = createWidget({ elapsedTime: 300 });
    renderWidget(widget);

    fireEvent.click(getTimeButton('05:00'));

    // Initial is 005. Type 0, 1, 2 -> 050 -> 501 -> 012
    fireEvent.click(screen.getByText('0'));
    fireEvent.click(screen.getByText('1'));
    fireEvent.click(screen.getByText('2'));

    expect(screen.getByText('012')).toBeInTheDocument();
  });

  it('confirms edit and updates widget', () => {
    const widget = createWidget({ elapsedTime: 300 });
    renderWidget(widget);

    fireEvent.click(getTimeButton('05:00'));

    // Set to 010:00
    fireEvent.click(screen.getByText('0'));
    fireEvent.click(screen.getByText('1'));
    fireEvent.click(screen.getByText('0'));

    // Confirm using aria-label
    const confirmButton = screen.getByLabelText('Confirm time');
    fireEvent.click(confirmButton);

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'timetool-1',
      expect.objectContaining({
        config: expect.objectContaining({
          elapsedTime: 600,
          duration: 600,
        }) as unknown,
      })
    );
  });

  it('caps seconds at 59', () => {
    const widget = createWidget({ elapsedTime: 300 });
    renderWidget(widget);
    fireEvent.click(getTimeButton('05:00'));

    // Switch to seconds
    fireEvent.click(screen.getByText('00'));

    // Type 9, 9 -> 09 -> 59 (capped)
    fireEvent.click(screen.getByText('9'));
    fireEvent.click(screen.getByText('9'));

    expect(screen.getByText('59')).toBeInTheDocument();
  });

  it('supports backspace functionality', () => {
    const widget = createWidget({ elapsedTime: 300 });
    renderWidget(widget);
    fireEvent.click(getTimeButton('05:00'));

    // Minutes is 005. Type 1 -> 051
    fireEvent.click(screen.getByText('1'));
    expect(screen.getByText('051')).toBeInTheDocument();

    // Backspace -> 005
    fireEvent.click(screen.getByLabelText('Backspace'));
    expect(screen.getByText('005')).toBeInTheDocument();
  });

  it('cancels editing when clicking X button', () => {
    const widget = createWidget({ elapsedTime: 300 });
    renderWidget(widget);
    fireEvent.click(getTimeButton('05:00'));

    // Should be in editing mode
    expect(screen.getByLabelText('Close keypad')).toBeInTheDocument();

    // Click X
    fireEvent.click(screen.getByLabelText('Close keypad'));

    // Should be back to normal display
    expect(screen.queryByLabelText('Close keypad')).not.toBeInTheDocument();
    expect(getTimeButton('05:00')).toBeInTheDocument();
  });

  // Regression: the keypad is built entirely from buttons, so physical keys
  // fell through to DashboardView's global handler — Escape minimized the
  // whole timer (opacity 0, reported as the widget vanishing) and Delete
  // opened its close-confirm. The keypad now owns these keys and stops them
  // at the native level so no window listener sees them.
  describe('keypad keyboard handling', () => {
    const openKeypad = () => {
      const widget = createWidget({ elapsedTime: 300 });
      renderWidget(widget);
      fireEvent.click(getTimeButton('05:00'));
      return screen.getByLabelText('Close keypad').closest('div')
        ?.parentElement as HTMLElement;
    };

    it('Escape closes the keypad instead of reaching window listeners', () => {
      openKeypad();
      const windowSpy = vi.fn();
      window.addEventListener('keydown', windowSpy);

      fireEvent.keyDown(document.activeElement ?? document.body, {
        key: 'Escape',
        bubbles: true,
      });

      window.removeEventListener('keydown', windowSpy);
      expect(windowSpy).not.toHaveBeenCalled();
      expect(screen.queryByLabelText('Close keypad')).not.toBeInTheDocument();
      expect(getTimeButton('05:00')).toBeInTheDocument();
    });

    it('Delete edits the digits instead of reaching window listeners', () => {
      openKeypad();
      const windowSpy = vi.fn();
      window.addEventListener('keydown', windowSpy);

      fireEvent.keyDown(document.activeElement ?? document.body, {
        key: 'Delete',
        bubbles: true,
      });

      window.removeEventListener('keydown', windowSpy);
      expect(windowSpy).not.toHaveBeenCalled();
      // 005 -> backspace -> 000, keypad still open
      expect(screen.getByText('000')).toBeInTheDocument();
      expect(screen.getByLabelText('Close keypad')).toBeInTheDocument();
    });

    it('number keys type into the active field', () => {
      openKeypad();

      fireEvent.keyDown(document.activeElement ?? document.body, {
        key: '7',
        bubbles: true,
      });

      expect(screen.getByText('057')).toBeInTheDocument();
    });

    it('Enter on a focused digit button activates the button instead of confirming', () => {
      openKeypad();
      const sevenBtn = screen.getByRole('button', { name: '7' });
      sevenBtn.focus();

      fireEvent.keyDown(sevenBtn, { key: 'Enter', bubbles: true });
      fireEvent.click(sevenBtn);

      expect(screen.getByText('057')).toBeInTheDocument();
      expect(screen.getByLabelText('Close keypad')).toBeInTheDocument();
    });
  });

  it('supports 3-digit minutes (e.g., 2 hours / 120 minutes)', () => {
    const widget = createWidget({ elapsedTime: 300 });
    renderWidget(widget);
    fireEvent.click(getTimeButton('05:00'));

    // Set minutes to 120
    fireEvent.click(screen.getByText('1'));
    fireEvent.click(screen.getByText('2'));
    fireEvent.click(screen.getByText('0'));

    expect(screen.getByText('120')).toBeInTheDocument();

    // Confirm
    fireEvent.click(screen.getByLabelText('Confirm time'));

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'timetool-1',
      expect.objectContaining({
        config: expect.objectContaining({
          elapsedTime: 120 * 60,
          duration: 120 * 60,
        }) as unknown,
      })
    );
  });

  describe('Adjust buttons (+/-)', () => {
    it('hides ± buttons in stopwatch mode', () => {
      const widget = createWidget({
        mode: 'stopwatch',
        isRunning: true,
        elapsedTime: 30,
      });
      renderWidget(widget);

      expect(screen.queryByLabelText('Add time')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Subtract time')).not.toBeInTheDocument();
    });

    const renderAtSize = (width: number, height: number) => {
      const Original = global.ResizeObserver;
      global.ResizeObserver = class {
        constructor(private cb: ResizeObserverCallback) {}
        observe = () =>
          this.cb(
            [{ contentRect: { width, height } } as ResizeObserverEntry],
            this
          );
        unobserve = vi.fn();
        disconnect = vi.fn();
      };
      try {
        renderWidget(createWidget({ mode: 'timer', adjustStepSeconds: 60 }));
      } finally {
        global.ResizeObserver = Original;
      }
    };

    it('keeps ± buttons on a wide but short widget', () => {
      renderAtSize(426, 145);

      expect(screen.getByLabelText('Add time')).toBeInTheDocument();
      expect(screen.getByLabelText('Subtract time')).toBeInTheDocument();
    });

    it('hides ± buttons on a narrow widget', () => {
      renderAtSize(150, 400);

      expect(screen.queryByLabelText('Add time')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Subtract time')).not.toBeInTheDocument();
    });

    it('shows ± buttons in fresh-setup state (timer not started, elapsed === duration)', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: false,
        duration: 300,
        elapsedTime: 300,
      });
      renderWidget(widget);

      expect(screen.getByLabelText('Add time')).toBeInTheDocument();
      expect(screen.getByLabelText('Subtract time')).toBeInTheDocument();
    });

    it('shows ± buttons while the timer is running', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: true,
        duration: 300,
        elapsedTime: 300,
      });
      renderWidget(widget);

      expect(screen.getByLabelText('Add time')).toBeInTheDocument();
      expect(screen.getByLabelText('Subtract time')).toBeInTheDocument();
    });

    it('shows ± buttons when paused mid-run (elapsed !== duration)', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: false,
        duration: 300,
        elapsedTime: 120,
      });
      renderWidget(widget);

      expect(screen.getByLabelText('Add time')).toBeInTheDocument();
      expect(screen.getByLabelText('Subtract time')).toBeInTheDocument();
    });

    it('tapping + adds exactly one step (default 60s)', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: false,
        duration: 300,
        elapsedTime: 120,
      });
      renderWidget(widget);

      fireEvent.pointerDown(screen.getByLabelText('Add time'));
      fireEvent.pointerUp(screen.getByLabelText('Add time'));

      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'timetool-1',
        expect.objectContaining({
          config: expect.objectContaining({
            elapsedTime: 180,
            duration: 300,
          }) as unknown,
        })
      );
    });

    it('tapping − at displayTime ≤ step clamps to 0 (does not go negative)', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: false,
        duration: 300,
        elapsedTime: 30,
      });
      renderWidget(widget);

      fireEvent.pointerDown(screen.getByLabelText('Subtract time'));
      fireEvent.pointerUp(screen.getByLabelText('Subtract time'));

      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'timetool-1',
        expect.objectContaining({
          config: expect.objectContaining({
            elapsedTime: 0,
          }) as unknown,
        })
      );
    });

    it('adjusting + while running keeps isRunning true and refreshes startTime', () => {
      const startTime = Date.now() - 30_000;
      const widget = createWidget({
        mode: 'timer',
        isRunning: true,
        duration: 300,
        elapsedTime: 300,
        startTime,
      });
      renderWidget(widget);

      fireEvent.pointerDown(screen.getByLabelText('Add time'));
      fireEvent.pointerUp(screen.getByLabelText('Add time'));

      const lastCall = mockUpdateWidget.mock.calls.at(-1);
      expect(lastCall).toBeDefined();
      const updatedConfig = (lastCall?.[1] as { config: TimeToolConfig })
        .config;
      expect(updatedConfig.isRunning).toBe(true);
      expect(updatedConfig.startTime).not.toBeNull();
      expect(updatedConfig.startTime).not.toBe(startTime);
    });

    it('clamps a legacy out-of-range adjustStepSeconds (>60) down to 60 on tap', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: false,
        duration: 600,
        elapsedTime: 300,
        adjustStepSeconds: 80, // legacy value above the new max
      });
      renderWidget(widget);

      fireEvent.pointerDown(screen.getByLabelText('Add time'));
      fireEvent.pointerUp(screen.getByLabelText('Add time'));

      // Should bump by the clamped 60s (300 + 60 = 360), not the stored 80s.
      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'timetool-1',
        expect.objectContaining({
          config: expect.objectContaining({
            elapsedTime: 360,
          }) as unknown,
        })
      );
    });

    it('clamps a legacy out-of-range adjustStepSeconds (<5) up to 5 on tap', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: false,
        duration: 600,
        elapsedTime: 300,
        adjustStepSeconds: 1, // legacy value below the new min
      });
      renderWidget(widget);

      fireEvent.pointerDown(screen.getByLabelText('Subtract time'));
      fireEvent.pointerUp(screen.getByLabelText('Subtract time'));

      // Should drop by the clamped 5s (300 - 5 = 295), not the stored 1s.
      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'timetool-1',
        expect.objectContaining({
          config: expect.objectContaining({
            elapsedTime: 295,
          }) as unknown,
        })
      );
    });

    it('renders the clamped step label, not the legacy stored value', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: true,
        duration: 600,
        elapsedTime: 300,
        adjustStepSeconds: 80, // would render as "1.333…m" without the clamp
      });
      renderWidget(widget);

      expect(screen.getByLabelText('Add time')).toHaveTextContent('1m');
      expect(screen.getByLabelText('Subtract time')).toHaveTextContent('1m');
    });

    it('adjusting + past original duration bumps duration to match', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: false,
        duration: 60,
        elapsedTime: 30,
        adjustStepSeconds: 60,
      });
      renderWidget(widget);

      fireEvent.pointerDown(screen.getByLabelText('Add time'));
      fireEvent.pointerUp(screen.getByLabelText('Add time'));

      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'timetool-1',
        expect.objectContaining({
          config: expect.objectContaining({
            elapsedTime: 90,
            duration: 90,
          }) as unknown,
        })
      );
    });

    it('Enter key on + fires a single 1× step (keyboard accessibility)', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: false,
        duration: 300,
        elapsedTime: 120,
      });
      renderWidget(widget);

      fireEvent.keyDown(screen.getByLabelText('Add time'), { key: 'Enter' });

      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'timetool-1',
        expect.objectContaining({
          config: expect.objectContaining({
            elapsedTime: 180,
          }) as unknown,
        })
      );
    });

    it('Space key on − fires a single 1× step (keyboard accessibility)', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: false,
        duration: 300,
        elapsedTime: 120,
      });
      renderWidget(widget);

      fireEvent.keyDown(screen.getByLabelText('Subtract time'), { key: ' ' });

      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'timetool-1',
        expect.objectContaining({
          config: expect.objectContaining({
            elapsedTime: 60,
          }) as unknown,
        })
      );
    });

    it('back-to-back synchronous + taps accumulate (ref updates synchronously)', () => {
      // Regression test for the press-and-hold ramp case: when adjustTime is
      // called multiple times in the same task before React commits a render,
      // each call must see the latest base, not the pre-render stale ref.
      const widget = createWidget({
        mode: 'timer',
        isRunning: true,
        duration: 600,
        elapsedTime: 600,
        startTime: Date.now(),
      });
      renderWidget(widget);

      const addBtn = screen.getByLabelText('Add time');
      fireEvent.pointerDown(addBtn);
      fireEvent.pointerUp(addBtn);
      fireEvent.pointerDown(addBtn);
      fireEvent.pointerUp(addBtn);
      fireEvent.pointerDown(addBtn);
      fireEvent.pointerUp(addBtn);

      const elapsedValues = mockUpdateWidget.mock.calls.map(
        (c) => (c[1] as { config: TimeToolConfig }).config.elapsedTime
      );
      expect(elapsedValues).toEqual([660, 720, 780]);
    });

    it('respects custom adjustStepSeconds value', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: false,
        duration: 300,
        elapsedTime: 120,
        adjustStepSeconds: 30,
      });
      renderWidget(widget);

      fireEvent.pointerDown(screen.getByLabelText('Add time'));
      fireEvent.pointerUp(screen.getByLabelText('Add time'));

      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'timetool-1',
        expect.objectContaining({
          config: expect.objectContaining({
            elapsedTime: 150,
          }) as unknown,
        })
      );
    });

    it('clamps elapsedTime/duration to TIME_TOOL_MAX_DURATION_SECONDS instead of overflowing past it', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: false,
        duration: 59980,
        elapsedTime: 59980,
        adjustStepSeconds: 60,
      });
      renderWidget(widget);

      fireEvent.pointerDown(screen.getByLabelText('Add time'));
      fireEvent.pointerUp(screen.getByLabelText('Add time'));

      const lastCall =
        mockUpdateWidget.mock.calls[mockUpdateWidget.mock.calls.length - 1];
      const updatedConfig = (lastCall?.[1] as { config: TimeToolConfig })
        .config;
      expect(updatedConfig.elapsedTime).toBe(59999);
      expect(updatedConfig.duration).toBe(59999);
    });

    it('disables the "+" button once elapsedTime/duration reach the ceiling', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: false,
        duration: 59999,
        elapsedTime: 59999,
        adjustStepSeconds: 60,
      });
      renderWidget(widget);

      expect(screen.getByLabelText('Add time')).toBeDisabled();

      fireEvent.pointerDown(screen.getByLabelText('Add time'));
      fireEvent.pointerUp(screen.getByLabelText('Add time'));

      expect(mockUpdateWidget).not.toHaveBeenCalled();
    });

    it('re-enables the "+" button once a run started at the ceiling decays below it', () => {
      // Regression: disabled must gate on the live displayTime, not the frozen run-start baseline.
      const widget = createWidget({
        mode: 'timer',
        isRunning: true,
        duration: 59999,
        elapsedTime: 59999,
        startTime: Date.now(),
        adjustStepSeconds: 60,
      });
      renderWidget(widget);

      expect(screen.getByLabelText('Add time')).toBeDisabled();

      act(() => {
        vi.advanceTimersByTime(1000);
      });

      expect(screen.getByLabelText('Add time')).not.toBeDisabled();
    });

    it('adjustTime is a no-op when running at the ceiling, avoiding a write-storm/startTime-reset loop', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: true,
        duration: 59999,
        elapsedTime: 59999,
        startTime: Date.now(),
        adjustStepSeconds: 60,
      });
      const { result } = renderHook(() => useTimeTool(widget));

      result.current.adjustTime(60);

      expect(mockUpdateWidget).not.toHaveBeenCalled();
    });

    it('does not silently drop a legitimate "+" press once the running display has decayed away from config.elapsedTime', () => {
      // Regression: the no-op guard must compare next against `current` (what
      // it was computed from), not the stale persisted config.elapsedTime —
      // otherwise a coincidental match (e.g. after exactly one step's worth
      // of countdown) silently swallows a real adjustment.
      const widget = createWidget({
        mode: 'timer',
        isRunning: true,
        duration: 300,
        elapsedTime: 300,
        startTime: Date.now(),
        adjustStepSeconds: 60,
      });
      const { result } = renderHook(() => useTimeTool(widget));

      act(() => {
        vi.advanceTimersByTime(60000);
      });
      expect(result.current.displayTime).toBe(240);

      result.current.adjustTime(60);

      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'timetool-1',
        expect.objectContaining({
          config: expect.objectContaining({ elapsedTime: 300 }) as unknown,
        })
      );
    });
  });

  // Variant rendering — confirms each clockStyle / visualType branch mounts
  // without errors and the corner-pinned ± buttons remain reachable in every
  // visual mode. Container query units (cqmin) cannot be evaluated by jsdom,
  // so these tests assert structural presence rather than computed pixel size.
  describe('clockStyle and visualType variants', () => {
    const activeTimerConfig = {
      mode: 'timer' as const,
      isRunning: true,
      duration: 300,
      elapsedTime: 240,
    };

    it.each([['modern'], ['lcd'], ['minimal']] as const)(
      'renders the digital time and ± buttons in clockStyle="%s"',
      (clockStyle) => {
        const widget = createWidget({ ...activeTimerConfig, clockStyle });
        renderWidget(widget);

        // Match the live time digits directly (avoids the LCD aria-hidden
        // "88:88" ghost layer, which sits inside the same time button).
        expect(screen.getByText('04')).toBeInTheDocument();
        expect(screen.getByText('00')).toBeInTheDocument();
        expect(screen.getByLabelText('Add time')).toBeInTheDocument();
        expect(screen.getByLabelText('Subtract time')).toBeInTheDocument();
      }
    );

    it('renders the LCD ghost overlay (88:88) when clockStyle="lcd"', () => {
      const widget = createWidget({ ...activeTimerConfig, clockStyle: 'lcd' });
      const { container } = renderWidget(widget);

      // The aria-hidden ghost layer that gives LCD its "all segments lit"
      // backdrop — only present in LCD mode.
      const ghost = container.querySelector(
        '[aria-hidden="true"][role="presentation"]'
      );
      expect(ghost).not.toBeNull();
      expect(ghost?.textContent).toContain('88');
    });

    it('does NOT render the LCD ghost overlay for non-LCD styles', () => {
      const widget = createWidget({
        ...activeTimerConfig,
        clockStyle: 'modern',
      });
      const { container } = renderWidget(widget);

      expect(
        container.querySelector('[aria-hidden="true"][role="presentation"]')
      ).toBeNull();
    });

    it('renders the SVG progress ring when visualType="visual"', () => {
      const widget = createWidget({
        ...activeTimerConfig,
        visualType: 'visual',
      });
      const { container } = renderWidget(widget);

      // ProgressRing uses viewBox 220×220; Lucide icons use 24×24, so this
      // selector pinpoints the ring itself.
      const ring = container.querySelector('svg[viewBox="0 0 220 220"]');
      expect(ring).not.toBeNull();
      expect(ring?.querySelectorAll('circle').length).toBe(2);

      // ± buttons are still reachable in visual mode
      expect(screen.getByLabelText('Add time')).toBeInTheDocument();
      expect(screen.getByLabelText('Subtract time')).toBeInTheDocument();
    });

    it('does NOT render the progress ring when visualType="digital"', () => {
      const widget = createWidget({
        ...activeTimerConfig,
        visualType: 'digital',
      });
      const { container } = renderWidget(widget);

      expect(container.querySelector('svg[viewBox="0 0 220 220"]')).toBeNull();
    });
  });

  // Layout coverage for the unified control row. All four buttons —
  // `[− adjust] [play/pause] [reset] [+ adjust]` — share a single absolute
  // wrapper anchored below the time (top: 110% in digital style, 120% in
  // visual-ring style). jsdom's cssstyle parser silently drops CSS `min(...)`
  // values when assigned via React's el.style[prop] = ... path, so we use
  // renderToStaticMarkup to inspect the raw inline style strings React emits —
  // the source of truth for what the browser will actually see.
  describe('control row placement below the time', () => {
    const renderHtml = (widget: WidgetData): string =>
      renderToStaticMarkup(<TimeToolWidget widget={widget} />);

    const wrapperFor = (html: string, ariaLabel: string): string => {
      const dom = new DOMParser().parseFromString(html, 'text/html');
      const btn = dom.querySelector(`button[aria-label="${ariaLabel}"]`);
      const wrapper = btn?.parentElement;
      if (!wrapper) {
        throw new Error(`wrapper for "${ariaLabel}" button not found`);
      }
      return wrapper.outerHTML;
    };

    it('renders all four buttons inside one absolute wrapper anchored from the top', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: true,
        duration: 300,
        elapsedTime: 240,
      });
      const html = renderHtml(widget);
      const wrapperHtml = wrapperFor(html, 'Subtract time');

      expect(wrapperHtml).toMatch(/class="[^"]*\babsolute\b[^"]*"/);
      // Anchored below the time via `top:`.
      expect(wrapperHtml).toContain('top:');
      // Should not be corner-pinned, and should not also be anchored from the
      // bottom (which would indicate the legacy two-row layout).
      expect(wrapperHtml).not.toContain('bottom:');
      expect(wrapperHtml).not.toContain('left:');
      expect(wrapperHtml).not.toContain('right:');
    });

    it('all four buttons share the same wrapper in [−, play/pause, reset, +] order', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: true,
        duration: 300,
        elapsedTime: 240,
      });
      renderWidget(widget);

      const subBtn = screen.getByLabelText('Subtract time');
      // Timer is running, so play/pause shows the Pause label.
      const pauseBtn = screen.getByLabelText('Pause');
      const resetBtn = screen.getByLabelText('Reset');
      const addBtn = screen.getByLabelText('Add time');

      // All four siblings inside the same flex row.
      const wrapper = subBtn.parentElement;
      if (!wrapper) {
        throw new Error('subtract button has no parent wrapper');
      }
      expect(pauseBtn.parentElement).toBe(wrapper);
      expect(resetBtn.parentElement).toBe(wrapper);
      expect(addBtn.parentElement).toBe(wrapper);

      // DOM order: −, play/pause, reset, +.
      const children = Array.from(wrapper.children);
      expect(children).toHaveLength(4);
      expect(children[0]).toBe(subBtn);
      expect(children[1]).toBe(pauseBtn);
      expect(children[2]).toBe(resetBtn);
      expect(children[3]).toBe(addBtn);
    });

    it.each([['modern'], ['lcd'], ['minimal']] as const)(
      'anchors the row to the band under the time in digital clockStyle="%s"',
      (clockStyle) => {
        const widget = createWidget({
          mode: 'timer',
          isRunning: true,
          duration: 300,
          elapsedTime: 240,
          clockStyle,
        });
        const html = renderHtml(widget);
        const wrap = wrapperFor(html, 'Subtract time');

        expect(wrap).toContain('top:calc(50% + min(60cqh, 30cqw) / 2)');
      }
    );

    it('puts ± in the bottom corners and play/reset under the time when the ring is on', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: true,
        duration: 300,
        elapsedTime: 240,
        visualType: 'visual',
      });
      const html = renderHtml(widget);

      expect(wrapperFor(html, 'Subtract time')).toMatch(
        /bottom:16px;left:\d+px/
      );
      expect(wrapperFor(html, 'Add time')).toMatch(/bottom:16px;right:\d+px/);
      expect(wrapperFor(html, 'Pause')).toContain('top:115%');
    });

    it('moves ± under the time with play/reset when the ring is too small for corners', () => {
      const Original = global.ResizeObserver;
      global.ResizeObserver = class {
        constructor(private cb: ResizeObserverCallback) {}
        observe = () =>
          this.cb(
            [
              {
                contentRect: { width: 220, height: 220 },
              } as ResizeObserverEntry,
            ],
            this
          );
        unobserve = vi.fn();
        disconnect = vi.fn();
      };
      try {
        renderWidget(
          createWidget({
            mode: 'timer',
            isRunning: true,
            duration: 300,
            elapsedTime: 240,
            visualType: 'visual',
          })
        );
      } finally {
        global.ResizeObserver = Original;
      }

      const row = screen.getByLabelText('Pause').parentElement;
      expect(row).toContainElement(screen.getByLabelText('Subtract time'));
      expect(row).toContainElement(screen.getByLabelText('Add time'));
    });

    it('hides ± adjust buttons in stopwatch mode (only play/reset render)', () => {
      const widget = createWidget({
        mode: 'stopwatch',
        isRunning: true,
        elapsedTime: 0,
      });
      renderWidget(widget);

      expect(screen.queryByLabelText('Subtract time')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Add time')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Reset')).toBeInTheDocument();
    });

    it('shows ± adjust buttons in fresh-setup state (timer paused at original duration)', () => {
      const widget = createWidget({
        mode: 'timer',
        isRunning: false,
        duration: 300,
        elapsedTime: 300, // untouched from initial duration
      });
      renderWidget(widget);

      expect(screen.getByLabelText('Subtract time')).toBeInTheDocument();
      expect(screen.getByLabelText('Add time')).toBeInTheDocument();
    });
  });

  describe('Play on an expired timer', () => {
    it('disables Play at 0:00 so it cannot re-fire the alarm', () => {
      renderWidget(createWidget({ elapsedTime: 0, isRunning: false }));
      expect(screen.getByLabelText('Play')).toBeDisabled();
    });

    it('keeps Play enabled for a stopwatch at 0:00', () => {
      renderWidget(
        createWidget({ mode: 'stopwatch', elapsedTime: 0, isRunning: false })
      );
      expect(screen.getByLabelText('Play')).toBeEnabled();
    });
  });

  describe('Add linked music button', () => {
    const music: WidgetData = {
      id: 'music-1',
      type: 'music',
      x: 0,
      y: 0,
      w: 340,
      h: 120,
      z: 1,
      flipped: false,
      config: {},
    };
    const addWidget = vi.fn();
    const updateDashboard = vi.fn();
    const withBoard = (
      extra: Partial<{
        widgets: WidgetData[];
        connections: unknown[];
        readOnly: boolean;
      }> = {}
    ) => {
      const timer = createWidget();
      (useDashboard as Mock).mockReturnValue({
        ...mockDashboardContext,
        addWidget,
        updateDashboard,
        isActiveBoardReadOnly: extra.readOnly ?? false,
        activeDashboard: {
          ...mockDashboardContext.activeDashboard,
          widgets: [timer, ...(extra.widgets ?? [])],
          connections: extra.connections,
        },
      });
      return timer;
    };

    beforeEach(() => {
      mockAuth.canAccessFeature.mockReturnValue(true);
    });

    it('adds a Music widget that follows this timer', () => {
      const timer = withBoard();
      renderWidget(timer);
      fireEvent.click(screen.getByLabelText('Add linked music'));
      const [type, overrides] = addWidget.mock.calls[0] as [
        string,
        { id: string; x: number; y: number },
      ];
      expect(type).toBe('music');
      expect(overrides.x).toBe(timer.x + timer.w + 20);
      expect(updateDashboard).toHaveBeenCalledWith({
        connections: [
          expect.objectContaining({
            kind: 'follow',
            leaderId: timer.id,
            followerId: overrides.id,
          }),
        ],
      });
    });

    it('hides once a Music widget follows this timer', () => {
      const timer = withBoard({
        widgets: [music],
        connections: [
          {
            id: 'c1',
            kind: 'follow',
            leaderId: 'timetool-1',
            followerId: 'music-1',
          },
        ],
      });
      renderWidget(timer);
      expect(screen.queryByLabelText('Add linked music')).toBeNull();
    });

    it('stays hidden on a Timer that is not on the board', () => {
      withBoard();
      renderWidget({ ...createWidget(), id: 'announcement-preview' });
      expect(screen.queryByLabelText('Add linked music')).toBeNull();
    });

    it('stays hidden on a read-only board', () => {
      renderWidget(withBoard({ readOnly: true }));
      expect(screen.queryByLabelText('Add linked music')).toBeNull();
    });
  });
});
