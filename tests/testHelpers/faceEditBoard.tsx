import React from 'react';
import { act, render } from '@testing-library/react';
import { vi } from 'vitest';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import {
  DashboardContext,
  type DashboardContextValue,
} from '@/context/DashboardContextValue';
import {
  createDashboardCanvasStore,
  DashboardCanvasStoreContext,
  type DashboardCanvasState,
} from '@/context/dashboardCanvasStore';
import type { Dashboard, WidgetData } from '@/types';

type Undo = { label: string; onClick: () => void };

export const renderOnBoard = <Config extends object>(
  Widget: React.ComponentType<{ widget: WidgetData }>,
  initial: Omit<Partial<WidgetData>, 'config'> & {
    type: WidgetData['type'];
    config: Config;
  },
  options: { flag?: boolean; selected?: boolean; readOnly?: boolean } = {}
) => {
  const { flag = true, selected = true, readOnly = false } = options;
  const start: object = {
    id: 'w1',
    x: 0,
    y: 0,
    w: 400,
    h: 300,
    z: 1,
    flipped: false,
    ...initial,
  };
  let widget = start as WidgetData;
  let isSelected = selected;
  const updateWidget = vi.fn((_id: string, changes: Partial<WidgetData>) => {
    widget = {
      ...widget,
      ...changes,
      config: Object.assign({}, widget.config, changes.config),
    };
    rerender();
  });
  const addToast = vi.fn();
  const updateDashboard = vi.fn();
  const auth = {
    canAccessFeature: (id: string) => flag && id === 'widget-face-edit',
    canAccessWidget: () => true,
  } as unknown as AuthContextType;

  const state = (): DashboardCanvasState => ({
    activeDashboard: { id: 'b1', widgets: [widget] } as unknown as Dashboard,
    selectedWidgetId: isSelected ? 'w1' : null,
    selectedWidgetIds: [],
    groupBuildMode: false,
    zoom: 1,
    isActiveBoardReadOnly: readOnly,
    rosters: [],
  });
  const store = createDashboardCanvasStore(state());

  const tree = () => (
    <AuthContext.Provider value={auth}>
      <DashboardCanvasStoreContext.Provider value={store}>
        <DashboardContext.Provider
          value={
            {
              ...store.getState(),
              updateWidget,
              updateDashboard,
              addToast,
              addWidget: vi.fn(),
            } as unknown as DashboardContextValue
          }
        >
          <div data-draggable-window data-widget-id="w1">
            <Widget widget={widget} />
          </div>
        </DashboardContext.Provider>
      </DashboardCanvasStoreContext.Provider>
    </AuthContext.Provider>
  );
  const view = render(tree());
  function rerender() {
    store.setStateFromRender(state());
    act(() => store.notify());
    view.rerender(tree());
  }
  return {
    ...view,
    updateWidget,
    addToast,
    updateDashboard,
    config: () => widget.config as unknown as Config,
    setSelected: (next: boolean) => {
      isSelected = next;
      rerender();
    },
    undo: () => {
      const action = addToast.mock.lastCall?.[2] as Undo;
      act(() => action.onClick());
    },
  };
};
