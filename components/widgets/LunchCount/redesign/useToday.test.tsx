import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToday } from './useToday';

describe('useToday', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('moves to the next day just after midnight', () => {
    vi.setSystemTime(new Date(2026, 10, 30, 23, 59, 0));
    const { result } = renderHook(() => useToday());
    expect(result.current.getDate()).toBe(30);
    act(() => {
      vi.advanceTimersByTime(30 * 1000);
    });
    expect(result.current.getDate()).toBe(30);
    act(() => {
      vi.advanceTimersByTime(40 * 1000);
    });
    expect(result.current.getDate()).toBe(1);
    expect(result.current.getMonth()).toBe(11);
  });
});
