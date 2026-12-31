// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useClassPageAgendas } from './useClassPageAgendas';

const listeners = vi.hoisted(() => [] as ((snap: { docs: never[] }) => void)[]);

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  onSnapshot: (_ref: unknown, next: (snap: { docs: never[] }) => void) => {
    listeners.push(next);
    return () => undefined;
  },
}));

describe('useClassPageAgendas loading', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    listeners.length = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stops loading as soon as an empty class page answers', () => {
    const { result } = renderHook(() => useClassPageAgendas('c1'));
    expect(result.current.loading).toBe(true);
    act(() => listeners[0]({ docs: [] }));
    expect(result.current).toEqual({ agendas: [], links: [], loading: false });
  });

  it('gives up after 1.5 seconds without an answer', () => {
    const { result } = renderHook(() => useClassPageAgendas('c1'));
    act(() => {
      vi.advanceTimersByTime(1499);
    });
    expect(result.current.loading).toBe(true);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.loading).toBe(false);
  });
});
