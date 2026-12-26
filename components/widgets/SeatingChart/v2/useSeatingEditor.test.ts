// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { useLayoutEffect, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { SeatingChartConfig, WidgetData } from '@/types';
import { useSeatingEditor } from './useSeatingEditor';

const updates = vi.hoisted(() => ({
  apply: (_config: unknown): void => undefined,
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    updateWidget: (_id: string, change: { config: unknown }) =>
      updates.apply(change.config),
    addToast: vi.fn(),
    rosters: [],
  }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/components/common/useWidgetRoster', () => ({
  useWidgetRoster: () => ({ roster: null, rosterId: null }),
}));
vi.mock('@/hooks/useRosterGroupsGate', () => ({
  useRosterGroupsGate: () => false,
}));
vi.mock('@/components/studentPhotos/photoUtils', () => ({
  photoKeyFor: () => '',
  useStudentPhotos: () => ({ urlFor: () => undefined }),
}));

const desk = {
  id: 'desk-1',
  type: 'desk' as const,
  x: 100,
  y: 100,
  width: 80,
  height: 60,
  rotation: 0,
};

const bindUpdates = (apply: (config: unknown) => void) => {
  updates.apply = apply;
};

const useHarness = () => {
  const [config, setConfig] = useState<SeatingChartConfig>({
    furniture: [desk],
  } as unknown as SeatingChartConfig);
  useLayoutEffect(() => {
    bindUpdates((change) =>
      setConfig((c) => ({ ...c, ...(change as Partial<SeatingChartConfig>) }))
    );
  }, []);
  return useSeatingEditor({
    id: 'w1',
    type: 'seating-chart',
    config,
  } as unknown as WidgetData);
};

describe('useSeatingEditor label undo', () => {
  it('undoes a typed label in one step and keeps the earlier move', () => {
    const { result } = renderHook(useHarness);
    act(() => result.current.updatePiece('desk-1', { x: 300 }));
    for (const label of ['B', 'Bl', 'Blue']) {
      act(() => result.current.updatePiece('desk-1', { label }));
    }

    act(() => result.current.undo());
    expect(result.current.furniture[0]).toMatchObject({ x: 300 });
    expect(result.current.furniture[0].label).toBeUndefined();

    act(() => result.current.undo());
    expect(result.current.furniture[0]).toMatchObject({ x: 100 });
    expect(result.current.canUndo).toBe(false);
  });

  it('starts a new undo step after the label field loses focus', () => {
    const { result } = renderHook(useHarness);
    act(() => result.current.updatePiece('desk-1', { label: 'Blue' }));
    act(() => result.current.endLabelEdit());
    act(() => result.current.updatePiece('desk-1', { label: 'Blue table' }));

    act(() => result.current.undo());
    expect(result.current.furniture[0].label).toBe('Blue');
  });
});
