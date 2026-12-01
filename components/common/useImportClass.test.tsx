import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { useImportClass } from './useImportClass';
import { useDashboard } from '@/context/useDashboard';

vi.mock('@/context/useDashboard');

const rosters = [
  { id: 'r1', name: 'Period 1', studentCount: 1, students: [] },
  { id: 'r2', name: 'Period 2', studentCount: 1, students: [] },
];

describe('useImportClass', () => {
  beforeEach(() => {
    (useDashboard as Mock).mockReturnValue({
      rosters,
      activeDashboard: { widgets: [], defaultRosterId: 'r2' },
    });
  });

  it("starts on the board's class and follows the pick", () => {
    const { result } = renderHook(() => useImportClass());
    expect(result.current.rosterId).toBe('r2');
    act(() => result.current.setRosterId('r1'));
    expect(result.current.roster?.name).toBe('Period 1');
  });

  it('ignores a view-only pick and falls back to the only class', () => {
    (useDashboard as Mock).mockReturnValue({
      rosters: [rosters[0]],
      viewerRosterId: 'r2',
      activeDashboard: { widgets: [] },
    });
    const { result } = renderHook(() => useImportClass());
    expect(result.current.rosterId).toBe('r1');
  });

  it('prefers the class a widget already came from', () => {
    const { result } = renderHook(() => useImportClass('r1'));
    expect(result.current.rosterId).toBe('r1');
  });
});
