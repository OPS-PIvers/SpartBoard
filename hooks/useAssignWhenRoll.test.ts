import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useAssignWhen } from './useLastAssignWhen';
import { defaultAvailability } from '@/utils/assignAvailability';
import type { AssignWhenValue } from '@/components/common/library/assignStepper/assignWhenValue';

vi.mock('@/hooks/useLastAssignSettings', () => ({
  useLastAssignSettings: () => ({
    lastUsed: null,
    loaded: true,
    save: vi.fn(),
  }),
  resetLastAssignSettingsCache: vi.fn(),
}));

const seed: AssignWhenValue = {
  mode: 'scheduled',
  availability: defaultAvailability(new Date(2026, 9, 2, 23, 58), false),
};

describe('useAssignWhen past midnight', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 2, 23, 58));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('rolls the untouched default close to the new day', () => {
    const { result, rerender } = renderHook(() =>
      useAssignWhen('quiz', () => seed)
    );
    expect(result.current.when.availability.all.closes.day).toBe('2026-10-02');
    vi.setSystemTime(new Date(2026, 9, 3, 7, 30));
    rerender();
    expect(result.current.when.availability.all.closes).toEqual({
      day: '2026-10-03',
      time: '23:59',
    });
  });

  it('never moves an edited close', () => {
    const { result, rerender } = renderHook(() =>
      useAssignWhen('quiz', () => seed)
    );
    const closes = { day: '2026-10-02', time: '23:30' };
    act(() =>
      result.current.setWhen({
        ...result.current.when,
        availability: {
          ...result.current.when.availability,
          all: { ...result.current.when.availability.all, closes },
        },
      })
    );
    vi.setSystemTime(new Date(2026, 9, 3, 7, 30));
    rerender();
    expect(result.current.when.availability.all.closes).toEqual(closes);
  });
});
