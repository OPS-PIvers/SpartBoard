import React, { useContext, useMemo, useState } from 'react';
import { DashboardContext } from '@/context/DashboardContextValue';
import { DashboardActionsContext } from '@/context/dashboardCanvasStore';
import { useDashboard } from '@/context/useDashboard';
import type { WidgetData } from '@/types';

export type WidgetConfigRecord = Record<string, unknown>;

interface LocalWidgetConfigScopeProps {
  widget: WidgetData;
  controlled?: WidgetConfigRecord;
  onConfigPatch?: (patch: WidgetConfigRecord) => void;
  children: (widget: WidgetData) => React.ReactNode;
}

export const LocalWidgetConfigScope: React.FC<LocalWidgetConfigScopeProps> = ({
  widget,
  controlled,
  onConfigPatch,
  children,
}) => {
  const dashboard = useDashboard();
  const [config, setConfig] = useState<WidgetConfigRecord>(
    widget.config as WidgetConfigRecord
  );
  const widgetId = widget.id;
  const actions = useContext(DashboardActionsContext);
  const realUpdate = actions?.updateWidget ?? dashboard.updateWidget;
  const updateWidget = useMemo(
    () =>
      (
        id: string,
        updates: Partial<WidgetData>,
        opts?: {
          immediate?: boolean;
          skipHistory?: boolean;
          joinHistory?: boolean;
          pickItem?: boolean;
        }
      ) => {
        if (id !== widgetId) {
          realUpdate(id, updates, opts);
          return;
        }
        const { config: nextConfig, ...rest } = updates;
        if (nextConfig) {
          const patch = nextConfig as WidgetConfigRecord;
          setConfig((prev) => ({ ...prev, ...patch }));
          onConfigPatch?.(patch);
        }
        if (Object.keys(rest).length > 0) realUpdate(id, rest, opts);
      },
    [realUpdate, widgetId, onConfigPatch]
  );
  const value = useMemo(
    () => ({ ...dashboard, updateWidget }),
    [dashboard, updateWidget]
  );
  const scopedActions = useMemo(
    () => (actions ? { ...actions, updateWidget } : null),
    [actions, updateWidget]
  );
  const localWidget = useMemo(
    (): WidgetData => ({
      ...widget,
      config: { ...config, ...controlled },
    }),
    [widget, config, controlled]
  );

  return (
    <DashboardContext.Provider value={value}>
      <DashboardActionsContext.Provider value={scopedActions}>
        {children(localWidget)}
      </DashboardActionsContext.Provider>
    </DashboardContext.Provider>
  );
};
