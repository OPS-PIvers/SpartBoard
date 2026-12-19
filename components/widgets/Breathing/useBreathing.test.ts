import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useBreathing } from './useBreathing';

describe('useBreathing', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(performance, 'now').mockImplementation(() => Date.now());
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      return setTimeout(() => cb(performance.now()), 0) as unknown as number;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      clearTimeout(id);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('starts in ready state', () => {
    const { result } = renderHook(() => useBreathing('4-4-4-4'));
    expect(result.current.phase).toBe('ready');
    expect(result.current.isActive).toBe(false);
  });

  it('transitions to inhale phase on first start', () => {
    const { result } = renderHook(() => useBreathing('4-4-4-4'));

    act(() => {
      result.current.toggleActive();
    });

    expect(result.current.phase).toBe('inhale');
    expect(result.current.isActive).toBe(true);
  });

  it('resumes from the correct position after pause (does not restart inhale from zero)', () => {
    const { result } = renderHook(() => useBreathing('4-4-4-4'));

    act(() => {
      result.current.toggleActive();
    });

    expect(result.current.phase).toBe('inhale');

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    const progressBeforePause = result.current.progress;
    expect(result.current.phase).toBe('inhale');
    expect(progressBeforePause).toBeGreaterThan(0);
    expect(progressBeforePause).toBeLessThan(1);

    act(() => {
      result.current.toggleActive();
    });

    expect(result.current.isActive).toBe(false);
    expect(result.current.phase).toBe('inhale');

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(result.current.phase).toBe('inhale');

    act(() => {
      result.current.toggleActive();
    });

    expect(result.current.isActive).toBe(true);
    act(() => {
      vi.advanceTimersByTime(50);
    });

    expect(result.current.phase).toBe('inhale');
    expect(result.current.timeLeft).toBeLessThanOrEqual(2);
    expect(result.current.timeLeft).toBeGreaterThanOrEqual(1);
  });

  it('completing inhale phase transitions to hold1 for 4-4-4-4 pattern', () => {
    const { result } = renderHook(() => useBreathing('4-4-4-4'));

    act(() => {
      result.current.toggleActive();
    });

    act(() => {
      vi.advanceTimersByTime(4500);
    });

    expect(result.current.phase).toBe('hold1');
  });

  it('reset returns to ready state', () => {
    const { result } = renderHook(() => useBreathing('4-4-4-4'));

    act(() => {
      result.current.toggleActive();
    });

    expect(result.current.phase).toBe('inhale');

    act(() => {
      result.current.reset();
    });

    expect(result.current.phase).toBe('ready');
    expect(result.current.isActive).toBe(false);
  });

  it('after reset, starting again begins a fresh inhale phase', () => {
    const { result } = renderHook(() => useBreathing('4-4-4-4'));

    act(() => {
      result.current.toggleActive();
    });

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    act(() => {
      result.current.reset();
    });

    expect(result.current.phase).toBe('ready');

    act(() => {
      result.current.toggleActive();
    });

    expect(result.current.phase).toBe('inhale');
    expect(result.current.isActive).toBe(true);
  });

  it('switching pattern mid-cycle updates phaseDuration to the new pattern value', () => {
    const patternIdRef = {
      current: '4-4-4-4' as Parameters<typeof useBreathing>[0],
    };
    const { result, rerender } = renderHook(() =>
      useBreathing(patternIdRef.current)
    );

    act(() => {
      result.current.toggleActive();
    });

    expect(result.current.phase).toBe('inhale');

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(result.current.phase).toBe('inhale');

    act(() => {
      patternIdRef.current = '5-5';
      rerender();
    });

    act(() => {
      vi.advanceTimersByTime(3100);
    });

    expect(result.current.phase).toBe('inhale');

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(result.current.phase).toBe('exhale');
  });

  it('skips a phase the new pattern lacks when the pattern changes while paused', () => {
    const { result, rerender } = renderHook(
      ({ id }: { id: '4-7-8' | '5-5' }) => useBreathing(id),
      { initialProps: { id: '4-7-8' } }
    );
    act(() => result.current.toggleActive());
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current.phase).toBe('hold1');
    act(() => result.current.toggleActive());
    rerender({ id: '5-5' });
    act(() => result.current.toggleActive());
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(result.current.phase).toBe('exhale');
  });
});
