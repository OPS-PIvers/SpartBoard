import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useTimeTool } from './useTimeTool';
import { useDashboard } from '@/context/useDashboard';
import { playTimerAlert } from '@/utils/timeToolAudio';
import { rendersSameTimerDigits } from '@/utils/timeToolClock';
import { WidgetData, TimeToolConfig } from '@/types';

vi.mock('@/context/useDashboard');
vi.mock('@/utils/timeToolAudio', () => ({
  playTimerAlert: vi.fn(),
  resumeAudio: vi.fn(),
}));

type Update = (id: string, u: { config: Partial<TimeToolConfig> }) => void;
const updateWidget = vi.fn<Update>();

const widgetOf = (config: Partial<TimeToolConfig>): WidgetData => ({
  id: 'tt-1',
  type: 'time-tool',
  x: 0,
  y: 0,
  w: 400,
  h: 400,
  z: 1,
  flipped: false,
  config: {
    mode: 'timer',
    visualType: 'digital',
    duration: 300,
    elapsedTime: 300,
    isRunning: true,
    startTime: Date.now(),
    selectedSound: 'Gong',
    ...config,
  },
});

const run = (config: Partial<TimeToolConfig>) => {
  const widget = widgetOf(config);
  let renders = 0;
  const hook = renderHook(() => {
    renders++;
    return useTimeTool(widget);
  });
  return { ...hook, renders: () => renders };
};

const advance = (ms: number) => {
  for (let at = 0; at < ms; at += 16) {
    act(() => {
      vi.advanceTimersByTime(Math.min(16, ms - at));
    });
  }
};

describe('useTimeTool running display updates', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 });
    updateWidget.mockClear();
    vi.mocked(playTimerAlert).mockClear();
    vi.mocked(useDashboard).mockReturnValue({
      activeDashboard: { widgets: [], globalStyle: {} },
      updateWidget,
    } as unknown as ReturnType<typeof useDashboard>);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('re-renders a digital timer about once a second with the same digits', () => {
    const hook = run({});
    for (let i = 0; i < 200; i++) {
      advance(16);
      const actual = 300 - (Date.now() - 1_000_000) / 1000;
      const shown = hook.result.current.displayTime;
      expect(Math.floor(shown)).toBeGreaterThanOrEqual(Math.floor(actual));
      expect(Math.floor(shown)).toBeLessThanOrEqual(Math.floor(actual + 0.02));
    }
    expect(hook.renders()).toBeLessThan(15);
  });

  it.each([
    ['visual timer', { visualType: 'visual' as const }],
    ['stopwatch', { mode: 'stopwatch' as const, elapsedTime: 0 }],
  ])('still updates every frame for a %s', (_name, config) => {
    const hook = run(config);
    advance(1000);
    expect(hook.renders()).toBeGreaterThan(50);
  });

  it('saves the exact time on pause', () => {
    const hook = run({});
    advance(2700);
    act(() => hook.result.current.handleStop());
    const saved = updateWidget.mock.calls.at(-1)?.[1].config.elapsedTime;
    expect(saved).toBeCloseTo(297.3, 1);
  });

  it('adjusts from the exact running time', () => {
    const hook = run({});
    advance(2700);
    act(() => hook.result.current.adjustTime(60));
    const sent = updateWidget.mock.calls.at(-1)?.[1].config.elapsedTime;
    expect(sent).toBeCloseTo(357.3, 1);
  });

  it('expires at the same instant', () => {
    run({ duration: 3, elapsedTime: 3 });
    advance(2976);
    expect(playTimerAlert).not.toHaveBeenCalled();
    advance(48);
    expect(playTimerAlert).toHaveBeenCalledTimes(1);
  });

  it('keeps every threshold reader unchanged', () => {
    const readers = (seconds: number, duration: number) =>
      [
        Math.floor(seconds),
        seconds <= 0,
        seconds <= 60,
        seconds / duration <= 0.25,
      ].join();
    const mismatches: string[] = [];
    for (const duration of [0, 30, 241, 242, 243, 300, 312.4]) {
      let shown = 320;
      for (let ms = 320_000; ms >= 0; ms -= 7) {
        const next = ms / 1000;
        if (!rendersSameTimerDigits(shown, next, duration)) shown = next;
        if (readers(shown, duration) !== readers(next, duration)) {
          mismatches.push(`${duration}:${next}`);
        }
      }
    }
    expect(mismatches).toEqual([]);
  });
});
