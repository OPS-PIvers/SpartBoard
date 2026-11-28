import React from 'react';
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import {
  classSwitchPatch,
  resolveWidgetRosterId,
  startingRosterId,
  useWidgetRoster,
  widgetsOnOtherClass,
} from './useWidgetRoster';
import { useDashboard } from '@/context/useDashboard';
import { AuthContext } from '@/context/AuthContextValue';
import type { WidgetData } from '@/types';

vi.mock('@/context/useDashboard');

const rosters = [
  { id: 'r1', name: 'Period 1', studentCount: 1, students: [] },
  { id: 'r2', name: 'Period 2', studentCount: 1, students: [] },
];

const widget = (
  type: WidgetData['type'],
  config: Record<string, unknown> = {},
  id = 'w1'
): WidgetData =>
  ({ id, type, config, x: 0, y: 0, w: 1, h: 1, z: 1 }) as unknown as WidgetData;

describe('startingRosterId', () => {
  it('prefers the board default, then the star, then the only class', () => {
    expect(startingRosterId(rosters, 'r2', 'r1')).toBe('r2');
    expect(startingRosterId(rosters, 'gone', 'r1')).toBe('r1');
    expect(startingRosterId(rosters, undefined, null)).toBeNull();
    expect(startingRosterId([rosters[0]], undefined, null)).toBe('r1');
  });
});

describe('resolveWidgetRosterId', () => {
  const base = { rosters, defaultRosterId: undefined, starId: 'r1' };
  it('keeps its own class', () => {
    expect(resolveWidgetRosterId({ ...base, own: 'r2', readOnly: false })).toBe(
      'r2'
    );
  });
  it('shows no class when its own class was deleted', () => {
    expect(
      resolveWidgetRosterId({ ...base, own: 'gone', readOnly: false })
    ).toBeNull();
  });
  it('keeps its id while classes are still loading', () => {
    expect(
      resolveWidgetRosterId({
        ...base,
        rosters: [],
        own: 'r2',
        readOnly: false,
      })
    ).toBe('r2');
  });
  it("falls back to the viewer's star on a view-only board", () => {
    expect(
      resolveWidgetRosterId({ ...base, own: 'host-class', readOnly: true })
    ).toBe('r1');
  });
});

describe('classSwitchPatch', () => {
  it('clears the Randomizer draw and pool', () => {
    expect(classSwitchPatch('random', 'r2')).toMatchObject({
      rosterId: 'r2',
      lastResult: null,
      remainingStudents: [],
      lockedNames: [],
      doneNames: [],
      lockedRosterGroupIds: [],
      rosterPoolGroupId: null,
    });
  });
  it('clears the pool for Checklist', () => {
    expect(classSwitchPatch('checklist', 'r2')).toEqual({
      rosterId: 'r2',
      rosterPoolGroupId: null,
    });
  });
});

describe('widgetsOnOtherClass', () => {
  it('counts class widgets on another class only', () => {
    const board = {
      widgets: [
        widget('random', { rosterId: 'r1' }, 'self'),
        widget('stations', { rosterId: 'r1' }, 'a'),
        widget('seating-chart', { rosterId: 'r2' }, 'b'),
        widget('checklist', { mode: 'manual', rosterId: 'r1' }, 'c'),
        widget('lunchCount', { rosterMode: 'custom' }, 'd'),
        widget('clock', {}, 'e'),
      ],
    };
    expect(widgetsOnOtherClass(board, 'self', 'r2').map((w) => w.id)).toEqual([
      'a',
    ]);
  });
});

describe('useWidgetRoster', () => {
  const updateWidget = vi.fn();
  const updateDashboard = vi.fn();
  const addToast = vi.fn();
  const setActiveRoster = vi.fn();

  const mockDashboard = (overrides: Record<string, unknown> = {}) =>
    (useDashboard as Mock).mockReturnValue({
      rosters,
      activeRosterId: 'r1',
      setActiveRoster,
      updateWidget,
      updateDashboard,
      addToast,
      isActiveBoardReadOnly: false,
      activeDashboard: { widgets: [] },
      ...overrides,
    });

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

  beforeEach(() => {
    vi.clearAllMocks();
    mockDashboard();
  });

  it('reads the star with the flag off', () => {
    const { result } = renderHook(() =>
      useWidgetRoster(widget('seating-chart', { rosterId: 'r2' }))
    );
    expect(result.current.perWidget).toBe(false);
    expect(result.current.rosterId).toBe('r1');
    act(() => result.current.selectRoster('r2'));
    expect(setActiveRoster).toHaveBeenCalledWith('r2');
    expect(updateWidget).not.toHaveBeenCalled();
  });

  it("keeps the owner's class on a view-only board with the viewer's flag off", () => {
    mockDashboard({ isActiveBoardReadOnly: true });
    const { result } = renderHook(() =>
      useWidgetRoster(widget('seating-chart', { rosterId: 'r2' }))
    );
    expect(result.current.perWidget).toBe(false);
    expect(result.current.rosterId).toBe('r2');
  });

  it('keeps the star on a view-only board when the saved class is not shared', () => {
    mockDashboard({ isActiveBoardReadOnly: true });
    const { result } = renderHook(() =>
      useWidgetRoster(widget('seating-chart', { rosterId: 'gone' }))
    );
    expect(result.current.rosterId).toBe('r1');
  });

  it("reads the widget's own class with the flag on", () => {
    const { result } = renderHook(
      () => useWidgetRoster(widget('seating-chart', { rosterId: 'r2' })),
      { wrapper: flagOn }
    );
    expect(result.current.rosterId).toBe('r2');
    expect(result.current.roster?.name).toBe('Period 2');
  });

  it('stamps an older widget with the star and seeds the board default', () => {
    renderHook(() => useWidgetRoster(widget('stations', {}), { stamp: true }), {
      wrapper: flagOn,
    });
    expect(updateWidget).toHaveBeenCalledWith('w1', {
      config: { rosterId: 'r1' },
    });
    expect(updateDashboard).toHaveBeenCalledWith({ defaultRosterId: 'r1' });
  });

  it('does not stamp a typed list or a view-only board', () => {
    renderHook(
      () =>
        useWidgetRoster(widget('stations', { rosterMode: 'custom' }), {
          stamp: true,
        }),
      { wrapper: flagOn }
    );
    mockDashboard({ isActiveBoardReadOnly: true });
    renderHook(() => useWidgetRoster(widget('stations', {}), { stamp: true }), {
      wrapper: flagOn,
    });
    expect(updateWidget).not.toHaveBeenCalled();
  });

  it('switches only this widget and offers to switch the others', () => {
    mockDashboard({
      activeDashboard: {
        widgets: [
          widget('random', { rosterId: 'r1' }),
          widget('stations', { rosterId: 'r1' }, 'w2'),
          widget('lunchCount', { rosterId: 'r1' }, 'w3'),
        ],
      },
    });
    const { result } = renderHook(
      () => useWidgetRoster(widget('random', { rosterId: 'r1' })),
      { wrapper: flagOn }
    );
    act(() => result.current.selectRoster('r2'));
    expect(updateWidget).toHaveBeenCalledWith('w1', {
      config: classSwitchPatch('random', 'r2'),
    });
    expect(updateDashboard).toHaveBeenCalledWith({ defaultRosterId: 'r2' });
    expect(setActiveRoster).not.toHaveBeenCalled();
    const [message, , action] = addToast.mock.calls[0] as [
      string,
      string,
      { label: string; onClick: () => void },
    ];
    expect(message).toBe('Period 2 selected.');
    expect(action.label).toBe('Switch the other 2 widgets too');
    updateWidget.mockClear();
    act(() => action.onClick());
    expect(updateWidget).toHaveBeenCalledWith('w2', {
      config: classSwitchPatch('stations', 'r2'),
    });
    expect(updateWidget).toHaveBeenCalledWith('w3', {
      config: classSwitchPatch('lunchCount', 'r2'),
    });
  });

  it('shows no toast when no other widget is on another class', () => {
    const { result } = renderHook(
      () => useWidgetRoster(widget('random', { rosterId: 'r1' })),
      { wrapper: flagOn }
    );
    act(() => result.current.selectRoster('r2'));
    expect(addToast).not.toHaveBeenCalled();
  });
});
