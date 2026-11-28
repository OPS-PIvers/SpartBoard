import React from 'react';
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { useImportClass } from './useImportClass';
import { useDashboard } from '@/context/useDashboard';
import { AuthContext } from '@/context/AuthContextValue';

vi.mock('@/context/useDashboard');

const rosters = [
  { id: 'r1', name: 'Period 1', studentCount: 1, students: [] },
  { id: 'r2', name: 'Period 2', studentCount: 1, students: [] },
];

const flagOn = ({ children }: { children: React.ReactNode }) => (
  <AuthContext.Provider
    value={
      {
        canAccessFeature: (id: string) => id === 'per-widget-class',
      } as unknown as React.ContextType<typeof AuthContext>
    }
  >
    {children}
  </AuthContext.Provider>
);

describe('useImportClass', () => {
  beforeEach(() => {
    (useDashboard as Mock).mockReturnValue({
      rosters,
      activeRosterId: 'r1',
      activeDashboard: { widgets: [], defaultRosterId: 'r2' },
    });
  });

  it("starts on the board's class and follows the pick", () => {
    const { result } = renderHook(() => useImportClass(), { wrapper: flagOn });
    expect(result.current.perWidget).toBe(true);
    expect(result.current.rosterId).toBe('r2');
    act(() => result.current.setRosterId('r1'));
    expect(result.current.roster?.name).toBe('Period 1');
  });

  it('prefers the class a widget already came from', () => {
    const { result } = renderHook(() => useImportClass('r1'), {
      wrapper: flagOn,
    });
    expect(result.current.rosterId).toBe('r1');
  });

  it('reports the flag off without a provider', () => {
    const { result } = renderHook(() => useImportClass());
    expect(result.current.perWidget).toBe(false);
  });
});
