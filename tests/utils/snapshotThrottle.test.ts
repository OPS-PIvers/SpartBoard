import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createLeadingTrailingThrottle,
  RESPONSES_THROTTLE_MS,
} from '@/utils/snapshotThrottle';

describe('createLeadingTrailingThrottle', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('exposes the shared 200ms responses window constant', () => {
    expect(RESPONSES_THROTTLE_MS).toBe(200);
  });

  it('applies the first push immediately (leading edge)', () => {
    const apply = vi.fn();
    const t = createLeadingTrailingThrottle<number>(apply, 100);
    t.push(1);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenLastCalledWith(1);
  });

  it('buffers pushes within the window and flushes the latest on timer fire', () => {
    const apply = vi.fn();
    const t = createLeadingTrailingThrottle<number>(apply, 100);
    t.push(1);
    t.push(2);
    t.push(3);
    expect(apply).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(100);
    expect(apply).toHaveBeenCalledTimes(2);
    expect(apply).toHaveBeenLastCalledWith(3);
  });

  it('does not fire a trailing apply when nothing was buffered', () => {
    const apply = vi.fn();
    const t = createLeadingTrailingThrottle<number>(apply, 100);
    t.push(1);
    vi.advanceTimersByTime(100);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('re-opens the leading edge after the window closes', () => {
    const apply = vi.fn();
    const t = createLeadingTrailingThrottle<number>(apply, 100);
    t.push(1);
    vi.advanceTimersByTime(100);
    expect(apply).toHaveBeenCalledTimes(1);

    t.push(2);
    expect(apply).toHaveBeenCalledTimes(2);
    expect(apply).toHaveBeenLastCalledWith(2);
  });

  it('applies a buffered value immediately via flush() and clears the timer', () => {
    const apply = vi.fn();
    const t = createLeadingTrailingThrottle<number>(apply, 100);
    t.push(1);
    t.push(2);
    t.flush();
    expect(apply).toHaveBeenCalledTimes(2);
    expect(apply).toHaveBeenLastCalledWith(2);

    vi.advanceTimersByTime(100);
    expect(apply).toHaveBeenCalledTimes(2);
  });

  it('flush() with no buffered value only clears the timer', () => {
    const apply = vi.fn();
    const t = createLeadingTrailingThrottle<number>(apply, 100);
    t.push(1);
    t.flush();
    expect(apply).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(100);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('cancel() drops the buffered value without applying it', () => {
    const apply = vi.fn();
    const t = createLeadingTrailingThrottle<number>(apply, 100);
    t.push(1);
    t.push(2);
    t.cancel();
    vi.advanceTimersByTime(100);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenLastCalledWith(1);
  });

  it('correctly buffers falsy values (empty array) via the hasPending flag', () => {
    const apply = vi.fn();
    const t = createLeadingTrailingThrottle<number[]>(apply, 100);
    t.push([1, 2, 3]);
    t.push([]);
    vi.advanceTimersByTime(100);
    expect(apply).toHaveBeenCalledTimes(2);
    expect(apply).toHaveBeenLastCalledWith([]);
  });

  it('after a trailing flush, the next push is a fresh leading edge', () => {
    const apply = vi.fn();
    const t = createLeadingTrailingThrottle<number>(apply, 100);
    t.push(1);
    t.push(2);
    vi.advanceTimersByTime(100);
    expect(apply).toHaveBeenCalledTimes(2);

    t.push(3);
    expect(apply).toHaveBeenCalledTimes(3);
    expect(apply).toHaveBeenLastCalledWith(3);
  });
});
