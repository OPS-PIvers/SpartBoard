import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useCountUp } from './useCountUp';

describe('useCountUp', () => {
  let now = 0;
  let queue: FrameRequestCallback[] = [];
  let reducedMotion = false;
  const flush = (ms: number) => {
    now += ms;
    const run = queue;
    queue = [];
    run.forEach((cb) => cb(now));
  };

  beforeEach(() => {
    now = 0;
    queue = [];
    reducedMotion = false;
    // The hook caches its MediaQueryList, so the stub reads the flag live like the real one.
    vi.stubGlobal('matchMedia', () => ({
      get matches() {
        return reducedMotion;
      },
    }));
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      queue.push(cb);
      return queue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {
      queue = [];
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('holds the old number, then counts up to the new one', () => {
    const { result, rerender } = renderHook(({ v }) => useCountUp(v), {
      initialProps: { v: 0 },
    });
    rerender({ v: 10 });
    expect(result.current).toBe(0);
    act(() => flush(100));
    expect(result.current).toBeGreaterThan(0);
    expect(result.current).toBeLessThan(10);
    act(() => flush(400));
    expect(result.current).toBe(10);
  });

  it('shows the new number at once with reduced motion', () => {
    reducedMotion = true;
    const reduced = renderHook(({ v }) => useCountUp(v), {
      initialProps: { v: 1 },
    });
    reduced.rerender({ v: 5 });
    expect(reduced.result.current).toBe(5);
  });

  it('never steps backwards on an early first frame', () => {
    const { result, rerender } = renderHook(({ v }) => useCountUp(v), {
      initialProps: { v: 4 },
    });
    rerender({ v: 5 });
    act(() => flush(-16));
    expect(result.current).toBeGreaterThanOrEqual(4);
  });
});
