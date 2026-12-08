import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useOpenEntrance } from './useOpenEntrance';

describe('useOpenEntrance', () => {
  it('animates only the instance that opened from closed', () => {
    const { result, rerender } = renderHook(
      ({ k }: { k: string | null }) => useOpenEntrance(k),
      { initialProps: { k: null as string | null } }
    );
    expect(result.current).toBe(false);
    rerender({ k: 'a:0' });
    expect(result.current).toBe(true);
    rerender({ k: 'b:0' });
    expect(result.current).toBe(false);
    // Switching back to the first class still skips the entrance.
    rerender({ k: 'a:0' });
    expect(result.current).toBe(false);
    rerender({ k: 'a:1' });
    expect(result.current).toBe(false);
    rerender({ k: null });
    expect(result.current).toBe(false);
    rerender({ k: 'b:1' });
    expect(result.current).toBe(true);
  });

  it('animates an editor that is open on first render', () => {
    const { result } = renderHook(() => useOpenEntrance('a:0'));
    expect(result.current).toBe(true);
  });
});
