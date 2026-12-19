import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useFocusLossPoll } from '@/hooks/useFocusLossPoll';

function setHasFocus(value: boolean): void {
  vi.spyOn(document, 'hasFocus').mockReturnValue(value);
}

describe('useFocusLossPoll', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('fires onFocusLoss on a true → false edge', () => {
    setHasFocus(true);
    const onFocusLoss = vi.fn();
    renderHook(() =>
      useFocusLossPoll({ enabled: true, intervalMs: 100, onFocusLoss })
    );

    setHasFocus(false);
    act(() => {
      vi.advanceTimersByTime(100);
    });

    expect(onFocusLoss).toHaveBeenCalledTimes(1);
  });

  it('does not fire on subsequent false → false ticks', () => {
    setHasFocus(true);
    const onFocusLoss = vi.fn();
    renderHook(() =>
      useFocusLossPoll({ enabled: true, intervalMs: 100, onFocusLoss })
    );

    setHasFocus(false);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(onFocusLoss).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onFocusLoss).toHaveBeenCalledTimes(1);
  });

  it('does not fire on focus regain', () => {
    setHasFocus(true);
    const onFocusLoss = vi.fn();
    renderHook(() =>
      useFocusLossPoll({ enabled: true, intervalMs: 100, onFocusLoss })
    );

    setHasFocus(false);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(onFocusLoss).toHaveBeenCalledTimes(1);

    setHasFocus(true);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(onFocusLoss).toHaveBeenCalledTimes(1);
  });

  it('fires again on a new edge after focus returns', () => {
    setHasFocus(true);
    const onFocusLoss = vi.fn();
    renderHook(() =>
      useFocusLossPoll({ enabled: true, intervalMs: 100, onFocusLoss })
    );

    setHasFocus(false);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(onFocusLoss).toHaveBeenCalledTimes(1);

    setHasFocus(true);
    act(() => {
      vi.advanceTimersByTime(100);
    });

    setHasFocus(false);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(onFocusLoss).toHaveBeenCalledTimes(2);
  });

  it('does not poll when enabled is false', () => {
    setHasFocus(true);
    const onFocusLoss = vi.fn();
    renderHook(() =>
      useFocusLossPoll({ enabled: false, intervalMs: 100, onFocusLoss })
    );

    setHasFocus(false);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onFocusLoss).not.toHaveBeenCalled();
  });

  it('clears the interval on unmount', () => {
    setHasFocus(true);
    const onFocusLoss = vi.fn();
    const { unmount } = renderHook(() =>
      useFocusLossPoll({ enabled: true, intervalMs: 100, onFocusLoss })
    );

    unmount();
    setHasFocus(false);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onFocusLoss).not.toHaveBeenCalled();
  });

  it('preserves edge detection when re-rendered during a focus-lost window', () => {
    setHasFocus(true);
    const onFocusLoss = vi.fn();
    let enabled = true;
    const { rerender } = renderHook(() =>
      useFocusLossPoll({ enabled, intervalMs: 100, onFocusLoss })
    );

    setHasFocus(false);

    rerender();

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(onFocusLoss).toHaveBeenCalledTimes(1);

    enabled = false;
    rerender();
    enabled = true;
    rerender();

    setHasFocus(true);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    setHasFocus(false);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(onFocusLoss).toHaveBeenCalledTimes(2);
  });

  it('uses the latest onFocusLoss closure (no stale callbacks)', () => {
    setHasFocus(true);
    const first = vi.fn();
    const second = vi.fn();
    let callback = first;
    const { rerender } = renderHook(() =>
      useFocusLossPoll({
        enabled: true,
        intervalMs: 100,
        onFocusLoss: callback,
      })
    );

    callback = second;
    rerender();

    setHasFocus(false);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
