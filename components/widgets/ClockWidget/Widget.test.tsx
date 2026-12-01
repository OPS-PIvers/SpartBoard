import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { Profiler } from 'react';
import type { ProfilerOnRenderCallback } from 'react';
import { render, screen, act, cleanup } from '@testing-library/react';
import { useGlobalStyle } from '@/context/dashboardCanvasStore';
import { AuthContext } from '@/context/AuthContextValue';
import { WidgetData, ClockConfig, DEFAULT_GLOBAL_STYLE } from '@/types';
import {
  ClockWidget,
  getClockTimeFontSize,
  fitClockText,
  fitDateOnly,
  CLOCK_DATE_FONT_SIZE,
} from './Widget';

vi.mock('@/context/dashboardCanvasStore');

// Helper to render widget
const renderWidget = (widget: WidgetData) => {
  return render(<ClockWidget widget={widget} />);
};

describe('ClockWidget', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(useGlobalStyle).mockReturnValue(DEFAULT_GLOBAL_STYLE);
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  const createWidget = (config: Partial<ClockConfig> = {}): WidgetData => {
    return {
      id: 'clock-1',
      type: 'clock',
      x: 0,
      y: 0,
      w: 200,
      h: 100,
      z: 1,
      config: {
        format24: true,
        showSeconds: true,
        themeColor: '#000000',
        fontFamily: 'global',
        clockStyle: 'modern',
        ...config,
      },
    } as WidgetData;
  };

  it('renders time correctly in 24h format', () => {
    const date = new Date('2023-01-01T14:30:45');
    vi.setSystemTime(date);

    renderWidget(createWidget({ format24: true }));

    expect(screen.getByText('14')).toBeInTheDocument();
    expect(screen.getByText('30')).toBeInTheDocument();
    expect(screen.getByText('45')).toBeInTheDocument();
  });

  it('renders time correctly in 12h format', () => {
    const date = new Date('2023-01-01T14:30:45');
    vi.setSystemTime(date);

    renderWidget(createWidget({ format24: false }));

    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('30')).toBeInTheDocument();
    expect(screen.getByText('PM')).toBeInTheDocument();
  });

  it('updates time every second', () => {
    const date = new Date('2023-01-01T14:30:45');
    vi.setSystemTime(date);

    renderWidget(createWidget({ showSeconds: true }));

    expect(screen.getByText('45')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getByText('46')).toBeInTheDocument();
  });

  it('hides seconds when configured', () => {
    // Let's set a specific time so we know what to look for
    const date = new Date('2023-01-01T14:30:45');
    vi.setSystemTime(date);

    renderWidget(createWidget({ showSeconds: false, format24: true }));

    expect(screen.getByText('14')).toBeInTheDocument();
    expect(screen.getByText('30')).toBeInTheDocument();
    expect(screen.queryByText('45')).not.toBeInTheDocument();
  });

  it('applies theme color', () => {
    const widget = createWidget({ themeColor: 'rgb(255, 0, 0)' });
    renderWidget(widget);

    const timeContainer = screen.getByTestId('clock-time-container');
    expect(timeContainer).toHaveStyle({ color: 'rgb(255, 0, 0)' });
  });

  it('renders with lcd style', () => {
    const widget = createWidget({ clockStyle: 'lcd' });
    renderWidget(widget);

    const lcdBackground = screen.getByTestId('clock-lcd-background');
    expect(lcdBackground).toBeInTheDocument();
    expect(screen.getAllByText('88').length).toBeGreaterThan(0);
  });

  it('renders with minimal style', () => {
    const widget = createWidget({ clockStyle: 'minimal' });
    renderWidget(widget);

    const timeContainer = screen.getByTestId('clock-time-container');
    expect(timeContainer.className).not.toContain('animate-pulse');
  });

  it('renders with specific font family', () => {
    const widget = createWidget({ fontFamily: 'font-mono' });
    renderWidget(widget);

    const timeContainer = screen.getByTestId('clock-time-container');
    expect(timeContainer.className).toContain('font-mono');
  });

  // De-emphasized clock elements (colon separators, seconds, AM/PM, date) must
  // stay above WCAG AA on a projector. They previously used opacity-30/40/60,
  // which dropped legibility too far; guard against regressing below those
  // raised floors.
  it('keeps de-emphasized elements above the low-contrast opacity floor', () => {
    const date = new Date('2023-01-01T14:30:45');
    vi.setSystemTime(date);

    renderWidget(createWidget({ format24: true, showSeconds: true }));

    // Colon separators — raised from opacity-30 to opacity-60.
    const colons = screen.getAllByText(':');
    expect(colons.length).toBeGreaterThan(0);
    colons.forEach((colon) => {
      expect(colon.className).toContain('opacity-60');
      expect(colon.className).not.toContain('opacity-30');
    });

    // Seconds — raised from opacity-60 to opacity-80.
    const seconds = screen.getByText('45');
    expect(seconds.className).toContain('opacity-80');
  });

  // Seconds are rendered slightly smaller than the main time (em-based so they
  // scale with it), but were bumped up from 0.7em to 0.85em for distance
  // legibility on a projector. Guard against regressing back below that.
  it('renders seconds at a glanceable relative size', () => {
    const date = new Date('2023-01-01T14:30:45');
    vi.setSystemTime(date);

    renderWidget(createWidget({ format24: true, showSeconds: true }));

    const seconds = screen.getByText('45');
    expect(seconds.style.fontSize).toBe('0.85em');
  });

  // Perf: when seconds aren't displayed, nothing on screen changes between
  // minute boundaries, so a 1s tick just burns CPU/battery on an always-on
  // classroom display for 59 out of every 60 renders. The widget should
  // coalesce onto a minute-aligned schedule instead of ticking every second.
  //
  // Timers are advanced ONE SECOND AT A TIME, each in its own act(), because
  // vi.advanceTimersByTime(60_000) fires all 60 setInterval callbacks inside
  // a single synchronous flush — React 18's automatic batching then collapses
  // every setState from that flush into one commit regardless of how many
  // times setInterval actually fired, which would hide the bug entirely. In
  // production each tick is its own macrotask (no batching across ticks), so
  // one act() per simulated second reproduces that fairly.
  it('does not commit every second when seconds are hidden (perf)', () => {
    const date = new Date('2023-01-01T14:30:00.000');
    vi.setSystemTime(date);

    let commitCount = 0;
    const onRender: ProfilerOnRenderCallback = () => {
      commitCount++;
    };

    render(
      <Profiler id="clock-no-seconds" onRender={onRender}>
        <ClockWidget widget={createWidget({ showSeconds: false })} />
      </Profiler>
    );
    commitCount = 0; // ignore the mount commit

    for (let i = 0; i < 60; i++) {
      act(() => {
        vi.advanceTimersByTime(1000);
      });
    }

    // A full minute of 1s ticks passed with no seconds displayed: at most
    // one re-render (the minute rollover), not ~60.
    expect(commitCount).toBeLessThanOrEqual(1);
  });

  it('still updates every second when seconds are shown (sibling branch)', () => {
    const date = new Date('2023-01-01T14:30:00.000');
    vi.setSystemTime(date);

    let commitCount = 0;
    const onRender: ProfilerOnRenderCallback = () => {
      commitCount++;
    };

    render(
      <Profiler id="clock-with-seconds" onRender={onRender}>
        <ClockWidget widget={createWidget({ showSeconds: true })} />
      </Profiler>
    );
    commitCount = 0;

    for (let i = 0; i < 5; i++) {
      act(() => {
        vi.advanceTimersByTime(1000);
      });
    }

    // 5 whole seconds elapsed — still ticks every second in this mode.
    expect(commitCount).toBe(5);
  });

  it('displays the correct minute after a minute rolls over with seconds hidden', () => {
    const date = new Date('2023-01-01T14:30:45.000');
    vi.setSystemTime(date);

    renderWidget(createWidget({ showSeconds: false, format24: true }));
    expect(screen.getByText('30')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(15_000); // 14:30:45 -> 14:31:00
    });

    expect(screen.getByText('31')).toBeInTheDocument();
  });

  it('switches from per-second to minute-aligned ticking when showSeconds toggles off', () => {
    const date = new Date('2023-01-01T14:30:00.000');
    vi.setSystemTime(date);

    let commitCount = 0;
    const onRender: ProfilerOnRenderCallback = () => {
      commitCount++;
    };
    const { rerender } = render(
      <Profiler id="clock-toggle" onRender={onRender}>
        <ClockWidget widget={createWidget({ showSeconds: true })} />
      </Profiler>
    );
    rerender(
      <Profiler id="clock-toggle" onRender={onRender}>
        <ClockWidget widget={createWidget({ showSeconds: false })} />
      </Profiler>
    );
    commitCount = 0;

    for (let i = 0; i < 59; i++) {
      act(() => {
        vi.advanceTimersByTime(1000);
      });
    }

    // Still within the same minute after the toggle: the old 1s interval
    // must have been torn down, not left running alongside the new one.
    expect(commitCount).toBe(0);
  });

  it('syncs the displayed minute immediately when toggling to seconds-hidden right after a minute rollover', () => {
    vi.setSystemTime(new Date('2023-01-01T14:30:59.900'));

    const { rerender } = render(
      <ClockWidget widget={createWidget({ showSeconds: true })} />
    );
    expect(screen.getByText('30')).toBeInTheDocument();

    // Crosses into the next minute before the toggle, but before the old
    // 1s interval's next tick would have fired on its own.
    vi.setSystemTime(new Date('2023-01-01T14:31:00.050'));
    rerender(<ClockWidget widget={createWidget({ showSeconds: false })} />);

    // The toggle must resync the display immediately, not leave the stale
    // pre-toggle minute on screen until the next 60s-aligned tick.
    expect(screen.getByText('31')).toBeInTheDocument();
  });

  // A free-running setInterval(60_000) never realigns: event-loop delay and
  // background-tab throttling shift its phase off the minute boundary
  // permanently, so an always-on display drifts further behind the wall clock
  // the longer it runs. Each tick must re-derive its delay from Date.now().
  it('re-derives the minute delay from the wall clock on every tick', () => {
    vi.setSystemTime(new Date('2023-01-01T14:30:20.000'));
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');

    renderWidget(createWidget({ showSeconds: false, format24: true }));

    // Aligns to the boundary 40s out rather than waiting a full period.
    expect(setTimeoutSpy.mock.calls.at(-1)?.[1]).toBe(40_000);

    for (let minute = 31; minute <= 33; minute++) {
      const scheduledBefore = setTimeoutSpy.mock.calls.length;
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(screen.getByText(String(minute))).toBeInTheDocument();
      // Each tick schedules the next one afresh rather than free-running, so a
      // late-firing tick pulls the schedule back onto the boundary.
      expect(setTimeoutSpy.mock.calls.length).toBe(scheduledBefore + 1);
    }

    // A fixed-period interval is exactly what can't self-correct.
    expect(setIntervalSpy).not.toHaveBeenCalled();
  });

  it('keeps the AM/PM label above the low-contrast opacity floor', () => {
    const date = new Date('2023-01-01T14:30:45');
    vi.setSystemTime(date);

    renderWidget(createWidget({ format24: false }));

    // AM/PM — raised from opacity-40 to opacity-70.
    const ampm = screen.getByText('PM');
    expect(ampm.className).toContain('opacity-70');
    expect(ampm.className).not.toContain('opacity-40');
  });

  // Scales on cqmin (never cqh) with a cqw cap so the time can't clip in narrow clocks.
  it('time display scales on cqmin with a width cap', () => {
    for (const showSeconds of [true, false]) {
      const fontSize = getClockTimeFontSize(showSeconds);
      expect(fontSize).not.toMatch(/cqh/);
      expect(fontSize).toMatch(/cqmin/);
      expect(fontSize).toMatch(showSeconds ? /16cqw/ : /23cqw/);
    }
  });

  it('fits the time to the narrower of width and height', () => {
    // A default 12h card: width-bound, so the time fills 90% of it.
    const wide = fitClockText(400, 250, 3, 12);
    expect(wide.time * 3).toBeCloseTo(360);
    expect(wide.date).not.toBeNull();
    // A short card is height-bound and the time grows past any fixed px cap on a big screen.
    const big = fitClockText(1900, 500, 3, 12);
    expect(big.time).toBeGreaterThan(160);
    expect(big.time * 3).toBeLessThan(1900 * 0.9);
  });

  it('stacks the digits when that makes them clearly bigger', () => {
    const tall = fitClockText(220, 600, 5.3, 14, { em: 1.1, rows: 3 });
    expect(tall.stacked).toBe(true);
    expect(tall.time).toBeGreaterThan((220 * 0.9) / 5.3);
    const wide = fitClockText(420, 270, 5.3, 14, { em: 1.1, rows: 3 });
    expect(wide.stacked).toBe(false);
  });

  it('keeps the date at its smallest readable size by shrinking the time', () => {
    const small = fitClockText(150, 100, 5, 14);
    expect(small.date).toBe(9);
    expect(small.time * 5).toBeCloseTo(135);
    const short = fitClockText(150, 40, 5, 14);
    expect(short.date).toBe(9);
    expect(short.time).toBeCloseTo((40 * 0.86 - 9 * 1.25) / 1.04);
  });

  it('drops the date rather than squeeze the time below it on a very short card', () => {
    const flat = fitClockText(300, 14, 5, 14);
    expect(flat.date).toBeNull();
    expect(flat.time).toBeGreaterThan(0);
  });

  it('drops the date only when even the smallest size will not fit across', () => {
    const tight = fitClockText(100, 100, 5, 11);
    expect(tight.date).toBeNull();
    const narrow = fitClockText(100, 100, 5, 20);
    expect(narrow.date).toBeNull();
    expect(narrow.time * 5).toBeCloseTo(90);
  });

  it('gives the time the whole card when the date is off', () => {
    const off = fitClockText(400, 250, 3, 12, undefined, {
      show: false,
      scale: 1,
    });
    expect(off.date).toBeNull();
    expect(off.time * 3).toBeCloseTo(360);
  });

  it('scales the date with the window text size', () => {
    const base = fitClockText(400, 400, 3, 12);
    const large = fitClockText(400, 400, 3, 12, undefined, {
      show: true,
      scale: 1.25,
    });
    expect(large.date).toBeGreaterThan(base.date ?? 0);
  });

  it('fits a date-only clock to one line on wide cards and two on tall ones', () => {
    const wide = fitDateOnly(600, 150, 10, { weekdayEm: 5, dayEm: 4 });
    expect(wide.stacked).toBe(false);
    expect(wide.size).toBeCloseTo(((600 * 0.9) / 10) * 0.85);
    const tall = fitDateOnly(400, 400, 10, { weekdayEm: 5, dayEm: 4 });
    expect(tall.stacked).toBe(true);
    expect(tall.size).toBeGreaterThan(wide.size);
    const xl = fitDateOnly(600, 150, 10, { weekdayEm: 5, dayEm: 4 }, 1.25);
    expect(xl.size).toBeCloseTo((600 * 0.9) / 10);
    const sm = fitDateOnly(600, 150, 10, { weekdayEm: 5, dayEm: 4 }, 0.875);
    expect(sm.size).toBeLessThan(wide.size);
  });

  it('hides the date when Show Date is off', () => {
    renderWidget(createWidget({ showDate: false }));
    expect(screen.queryByTestId('clock-date')).toBeNull();
    expect(screen.getByTestId('clock-time-container')).toBeInTheDocument();
  });

  it('shows only the date when Show Time is off', () => {
    renderWidget(createWidget({ showTime: false }));
    expect(screen.queryByTestId('clock-time-container')).toBeNull();
    expect(screen.getByTestId('clock-date')).toBeInTheDocument();
  });

  it('date label uses cqmin units for font scaling (not cqh/cqw)', () => {
    const fontSize = CLOCK_DATE_FONT_SIZE;
    expect(fontSize).not.toMatch(/cqh/);
    expect(fontSize).not.toMatch(/cqw/);
    expect(fontSize).toMatch(/cqmin/);
  });

  // The date label must never carry a fixed slate text class: the frame tint
  // and transparency are user-controlled, so only a config-driven color is legible everywhere.
  it('date label follows the time color by default', () => {
    renderWidget(createWidget({ themeColor: 'rgb(255, 0, 0)' }));

    const dateLabel = screen.getByTestId('clock-date');
    expect(dateLabel.className).not.toMatch(/text-slate-\d+/);
    expect(dateLabel.style.color).toBe('rgb(255, 0, 0)');
  });

  it('date label uses dateColor when set', () => {
    renderWidget(
      createWidget({
        themeColor: 'rgb(255, 0, 0)',
        dateColor: 'rgb(0, 0, 255)',
      })
    );

    expect(screen.getByTestId('clock-date').style.color).toBe('rgb(0, 0, 255)');
  });
});

describe('ClockWidget face', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2023-01-01T14:30:45'));
    vi.mocked(useGlobalStyle).mockReturnValue(DEFAULT_GLOBAL_STYLE);
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  const faceWidget = (config: Partial<ClockConfig>): WidgetData =>
    ({
      id: 'clock-1',
      type: 'clock',
      x: 0,
      y: 0,
      w: 200,
      h: 100,
      z: 1,
      config: {
        format24: true,
        showSeconds: true,
        themeColor: '#1e293b',
        fontFamily: 'global',
        clockStyle: 'modern',
        ...config,
      },
    }) as WidgetData;

  const renderFace = (config: Partial<ClockConfig>, flagOn = true) =>
    render(
      <AuthContext.Provider
        value={
          {
            canAccessFeature: (id: string) =>
              flagOn && id === 'clock-analog-face',
          } as unknown as React.ContextType<typeof AuthContext>
        }
      >
        <ClockWidget widget={faceWidget(config)} />
      </AuthContext.Provider>
    );

  it('shows only the dial for the analog face', () => {
    renderFace({ clockFace: 'analog' });

    expect(screen.getByTestId('clock-dial')).toBeInTheDocument();
    expect(screen.queryByTestId('clock-time-container')).toBeNull();
    expect(screen.getByRole('img')).toHaveAttribute('aria-label');
  });

  it('shows the dial and the digital time for the both face', () => {
    renderFace({ clockFace: 'both' });

    expect(screen.getByTestId('clock-dial')).toBeInTheDocument();
    expect(screen.getByTestId('clock-time-container')).toBeInTheDocument();
    expect(screen.getByTestId('clock-dial')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
  });

  it('points the hands at the time', () => {
    renderFace({ clockFace: 'analog' });

    expect(
      screen.getByTestId('clock-hand-hour').getAttribute('transform')
    ).toBe('rotate(75)');
    expect(
      screen.getByTestId('clock-hand-minute').getAttribute('transform')
    ).toBe('rotate(184.5)');
    expect(
      screen.getByTestId('clock-hand-second').getAttribute('transform')
    ).toBe('rotate(270)');
  });

  it('ticks the second hand once a second', () => {
    renderFace({ clockFace: 'analog' });

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(
      screen.getByTestId('clock-hand-second').getAttribute('transform')
    ).toBe('rotate(276)');
  });

  it('hides the second hand when seconds are off', () => {
    renderFace({ clockFace: 'analog', showSeconds: false });

    expect(screen.queryByTestId('clock-hand-second')).toBeNull();
  });

  it('shows the date under the analog dial and hides it when off', () => {
    const { unmount } = renderFace({ clockFace: 'analog' });
    expect(screen.getByTestId('clock-date')).toBeInTheDocument();
    unmount();

    renderFace({ clockFace: 'analog', showDate: false });
    expect(screen.queryByTestId('clock-date')).toBeNull();
  });

  it('ignores Show time in the analog face', () => {
    renderFace({ clockFace: 'analog', showTime: false });

    expect(screen.getByTestId('clock-dial')).toBeInTheDocument();
    expect(screen.getByTestId('clock-date')).toBeInTheDocument();
  });

  it('keeps the date with the dial when Show time is off in the both face', () => {
    renderFace({ clockFace: 'both', showTime: false });

    expect(screen.getByTestId('clock-dial')).toBeInTheDocument();
    expect(screen.queryByTestId('clock-time-container')).toBeNull();
    expect(screen.getByTestId('clock-date')).toBeInTheDocument();
  });

  it('stays digital without the feature flag', () => {
    renderFace({ clockFace: 'analog' }, false);

    expect(screen.queryByTestId('clock-dial')).toBeNull();
    expect(screen.getByTestId('clock-time-container')).toBeInTheDocument();
  });

  it('stays digital with no auth context at all', () => {
    render(<ClockWidget widget={faceWidget({ clockFace: 'both' })} />);

    expect(screen.queryByTestId('clock-dial')).toBeNull();
  });
});

describe('ClockWidget second hand with Show time off', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2023-01-01T14:30:45'));
    vi.mocked(useGlobalStyle).mockReturnValue(DEFAULT_GLOBAL_STYLE);
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('keeps ticking every second in the both face', () => {
    render(
      <AuthContext.Provider
        value={
          {
            canAccessFeature: () => true,
          } as unknown as React.ContextType<typeof AuthContext>
        }
      >
        <ClockWidget
          widget={
            {
              id: 'clock-1',
              type: 'clock',
              x: 0,
              y: 0,
              w: 200,
              h: 100,
              z: 1,
              config: {
                format24: true,
                showSeconds: true,
                showTime: false,
                clockFace: 'both',
                themeColor: '#1e293b',
              },
            } as WidgetData
          }
        />
      </AuthContext.Provider>
    );

    expect(
      screen.getByTestId('clock-hand-second').getAttribute('transform')
    ).toBe('rotate(270)');
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(
      screen.getByTestId('clock-hand-second').getAttribute('transform')
    ).toBe('rotate(276)');
  });
});
