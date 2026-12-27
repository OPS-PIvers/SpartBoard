import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({
  get: vi.fn(),
  save: vi.fn(),
}));

vi.mock('@/config/firebase', () => ({ functions: {}, isAuthBypass: false }));
vi.mock('firebase/functions', () => ({
  httpsCallable: (_f: unknown, name: string) =>
    name === 'getSupportAccommodationsV1' ? calls.get : calls.save,
}));

import { AuthContext } from '@/context/AuthContextValue';
import { saveSharedAccommodations } from '@/utils/supportStaff/sharedAccommodations';
import {
  SHARED_SETS_POLL_MS,
  SHARED_SETS_STALE_MS,
  resetTeacherSharedSetsForTest,
  useFreshSharedAccommodations,
  useTeacherSharedAccommodations,
} from './useTeacherSharedAccommodations';

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AuthContext.Provider
    value={
      {
        user: { uid: 'teacher' },
        canAccessFeature: () => true,
      } as unknown as React.ContextType<typeof AuthContext>
    }
  >
    {children}
  </AuthContext.Provider>
);

const setsWith = (language: string) => ({
  data: {
    classes: {
      c1: {
        s1: {
          wide: {
            override: { language },
            cleared: [],
            changes: { language: { byEmail: 'cm@x', at: 1 } },
            carriedIn: false,
          },
          cls: null,
        },
      },
    },
  },
});

const language = (
  sets: ReturnType<typeof useTeacherSharedAccommodations>
): unknown => sets?.c1?.s1?.wide?.override.language;

describe('useTeacherSharedAccommodations', () => {
  beforeEach(() => {
    resetTeacherSharedSetsForTest();
    calls.get.mockReset();
    calls.save.mockReset().mockResolvedValue({ data: {} });
  });
  afterEach(() => vi.restoreAllMocks());

  it('reloads after a case manager saves from Caseload in the same app', async () => {
    calls.get.mockResolvedValueOnce(setsWith('es'));
    const { result } = renderHook(
      () => useTeacherSharedAccommodations('teacher'),
      { wrapper }
    );
    await waitFor(() => expect(language(result.current)).toBe('es'));

    calls.get.mockResolvedValueOnce(setsWith('fr'));
    await act(() =>
      saveSharedAccommodations({
        studentSourcedId: 's1',
        classlinkClassId: null,
        set: { language: 'fr' },
        clear: [],
      })
    );
    await waitFor(() => expect(language(result.current)).toBe('fr'));
    expect(calls.get).toHaveBeenCalledTimes(2);
  });

  it('reloads when a fresh screen opens, even though the sets are loaded', async () => {
    calls.get.mockResolvedValueOnce(setsWith('es'));
    const board = renderHook(() => useTeacherSharedAccommodations('teacher'), {
      wrapper,
    });
    await waitFor(() => expect(language(board.result.current)).toBe('es'));

    calls.get.mockResolvedValueOnce(setsWith('fr'));
    const editClass = renderHook(
      () => useTeacherSharedAccommodations('teacher', { fresh: true }),
      { wrapper }
    );
    await waitFor(() => expect(language(editClass.result.current)).toBe('fr'));
    expect(language(board.result.current)).toBe('fr');
  });

  it('runs one more load, not one per save, when saves land during a load', async () => {
    let finish: (v: unknown) => void = () => undefined;
    calls.get.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve))
    );
    const { result } = renderHook(
      () => useTeacherSharedAccommodations('teacher'),
      { wrapper }
    );
    await waitFor(() => expect(calls.get).toHaveBeenCalledTimes(1));
    calls.get.mockResolvedValue(setsWith('fr'));
    for (let i = 0; i < 5; i += 1)
      await saveSharedAccommodations({
        studentSourcedId: 's1',
        classlinkClassId: null,
        set: { language: 'fr' },
        clear: [],
      });
    await new Promise((r) => setTimeout(r, 400));
    act(() => finish(setsWith('es')));
    await waitFor(() => expect(language(result.current)).toBe('fr'));
    expect(calls.get).toHaveBeenCalledTimes(2);
  });

  it('reloads when the tab comes back after a while', async () => {
    calls.get.mockResolvedValueOnce(setsWith('es'));
    const { result } = renderHook(
      () => useTeacherSharedAccommodations('teacher'),
      { wrapper }
    );
    await waitFor(() => expect(language(result.current)).toBe('es'));

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(calls.get).toHaveBeenCalledTimes(1);

    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + SHARED_SETS_STALE_MS + 1);
    calls.get.mockResolvedValueOnce(setsWith('fr'));
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(language(result.current)).toBe('fr'));
  });

  it('reloads once when Assign opens in a tab that has been open a while', async () => {
    calls.get.mockResolvedValueOnce(setsWith('es'));
    const board = renderHook(() => useTeacherSharedAccommodations('teacher'), {
      wrapper,
    });
    await waitFor(() => expect(language(board.result.current)).toBe('es'));

    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 60_000);
    calls.get.mockResolvedValueOnce(setsWith('fr'));
    const assign = renderHook(
      ({ open }: { open: boolean }) => useFreshSharedAccommodations(open),
      { wrapper, initialProps: { open: false } }
    );
    expect(calls.get).toHaveBeenCalledTimes(1);
    assign.rerender({ open: true });
    await waitFor(() => expect(language(board.result.current)).toBe('fr'));
    assign.rerender({ open: false });
    assign.rerender({ open: true });
    expect(calls.get).toHaveBeenCalledTimes(2);
  });

  it('keeps checking while a monitor waits for students, only when the teacher has support staff', async () => {
    vi.useFakeTimers();
    try {
      calls.get.mockResolvedValueOnce(setsWith('es'));
      const { result, unmount } = renderHook(
        () => useTeacherSharedAccommodations('teacher', { watch: true }),
        { wrapper }
      );
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(language(result.current)).toBe('es');
      calls.get.mockResolvedValueOnce({ data: { classes: {} } });
      await act(() => vi.advanceTimersByTimeAsync(SHARED_SETS_POLL_MS));
      expect(result.current).toBeNull();
      await act(() => vi.advanceTimersByTimeAsync(SHARED_SETS_POLL_MS * 3));
      expect(calls.get).toHaveBeenCalledTimes(2);
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});
