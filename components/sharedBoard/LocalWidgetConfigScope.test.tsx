import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DashboardContext } from '@/context/DashboardContextValue';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import {
  DashboardActionsContext,
  useDashboardActions,
  type DashboardActions,
} from '@/context/dashboardCanvasStore';
import type { WidgetData } from '@/types';
import { LocalWidgetConfigScope } from './LocalWidgetConfigScope';

const widget = {
  id: 'local-1',
  type: 'activity-wall',
  x: 0,
  y: 0,
  w: 100,
  h: 100,
  z: 1,
  flipped: false,
  config: { activeActivityId: null },
} as unknown as WidgetData;

const ActionsWriter: React.FC<{ widget: WidgetData }> = ({ widget: w }) => {
  const { updateWidget } = useDashboardActions();
  const id = (w.config as { activeActivityId: string | null }).activeActivityId;
  return (
    <button
      type="button"
      onClick={() =>
        updateWidget(w.id, { config: { activeActivityId: 'wall-1' } })
      }
    >
      {id ?? 'none'}
    </button>
  );
};

describe('LocalWidgetConfigScope', () => {
  // Activity Wall writes through the actions context; the Library page Monitor spun forever when that escaped the scope.
  it('keeps actions-context writes in local config', () => {
    const realUpdate = vi.fn();
    const dashboard = {
      updateWidget: realUpdate,
    } as unknown as DashboardContextValue;
    const actions = { updateWidget: realUpdate } as unknown as DashboardActions;
    render(
      <DashboardContext.Provider value={dashboard}>
        <DashboardActionsContext.Provider value={actions}>
          <LocalWidgetConfigScope widget={widget}>
            {(w) => <ActionsWriter widget={w} />}
          </LocalWidgetConfigScope>
        </DashboardActionsContext.Provider>
      </DashboardContext.Provider>
    );
    expect(screen.getByText('none')).toBeTruthy();
    act(() => screen.getByRole('button').click());
    expect(screen.getByText('wall-1')).toBeTruthy();
    expect(realUpdate).not.toHaveBeenCalled();
  });
});
