import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useBulkPublishRequest } from '@/hooks/useBulkPublishRequest';

describe('useBulkPublishRequest', () => {
  it('opens the dialog and resolves true on confirm', async () => {
    const setTargets = vi.fn();
    const { result } = renderHook(() =>
      useBulkPublishRequest<string>(setTargets)
    );
    let p!: Promise<boolean>;
    act(() => {
      p = result.current.request(['a']);
    });
    expect(setTargets).toHaveBeenCalledWith(['a']);
    act(() => result.current.settle(true));
    await expect(p).resolves.toBe(true);
    expect(setTargets).toHaveBeenLastCalledWith(null);
  });

  it('resolves false on cancel', async () => {
    const { result } = renderHook(() => useBulkPublishRequest<string>(vi.fn()));
    let p!: Promise<boolean>;
    act(() => {
      p = result.current.request(['a']);
    });
    act(() => result.current.settle(false));
    await expect(p).resolves.toBe(false);
  });

  it('resolves an earlier request false when a new one replaces it', async () => {
    const { result } = renderHook(() => useBulkPublishRequest<string>(vi.fn()));
    let first!: Promise<boolean>;
    act(() => {
      first = result.current.request(['a']);
      void result.current.request(['b']);
    });
    await expect(first).resolves.toBe(false);
  });
});
