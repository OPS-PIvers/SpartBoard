import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GettingStartedProgress } from '@/utils/gettingStartedProgress';

const h = vi.hoisted(
  (): {
    loading: boolean;
    progress: GettingStartedProgress;
  } => ({
    loading: false,
    progress: { finished: {} },
  })
);

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'u1' },
  }),
}));
vi.mock('@/hooks/useGettingStarted', () => ({
  useGettingStartedProgress: () => ({
    progress: h.progress,
    loading: h.loading,
  }),
}));

const { useFirstRun } = await import('./useFirstRun');
const { QUIET_START_MS } = await import('@/utils/gettingStartedProgress');

beforeEach(() => {
  h.loading = false;
  h.progress = { finished: {} };
});

describe('useFirstRun', () => {
  it('shows a pending welcome in the first week and holds quiet start', () => {
    h.progress = {
      finished: {},
      welcome: 'pending',
      firstSignInAt: Date.now() - 1000,
    };
    expect(renderHook(() => useFirstRun()).result.current).toEqual({
      welcomePending: true,
      starterBoardPending: false,
      quiet: true,
      firstRun: true,
    });
  });

  it('drops a welcome left pending past the first week', () => {
    h.progress = {
      finished: {},
      welcome: 'pending',
      firstSignInAt: Date.now() - QUIET_START_MS - 1000,
    };
    const { welcomePending, quiet } = renderHook(() => useFirstRun()).result
      .current;
    expect(welcomePending).toBe(false);
    expect(quiet).toBe(false);
  });

  it('offers the starter board only in the first week', () => {
    h.progress = {
      finished: {},
      starterBoard: 'pending',
      firstSignInAt: Date.now() - 1000,
    };
    expect(
      renderHook(() => useFirstRun()).result.current.starterBoardPending
    ).toBe(true);
    h.progress = { ...h.progress, firstSignInAt: Date.now() - QUIET_START_MS };
    expect(
      renderHook(() => useFirstRun()).result.current.starterBoardPending
    ).toBe(false);
    h.progress = {
      finished: {},
      starterBoard: 'done',
      firstSignInAt: Date.now() - 1000,
    };
    expect(
      renderHook(() => useFirstRun()).result.current.starterBoardPending
    ).toBe(false);
  });

  it('holds alerts while the doc loads', () => {
    h.loading = true;
    expect(renderHook(() => useFirstRun()).result.current.quiet).toBe(true);
  });
});
