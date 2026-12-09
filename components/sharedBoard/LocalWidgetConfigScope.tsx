// Runs a widget on a config kept in local state, so its views never write the board.
import React, { useMemo, useState } from 'react';
import { DashboardContext } from '@/context/DashboardContextValue';
import { useDashboard } from '@/context/useDashboard';
import type { WidgetData } from '@/types';

/** Widget config without the whole config union, which is too wide to spread. */
export type WidgetConfigRecord = Record<string, unknown>;

interface LocalWidgetConfigScopeProps {
  widget: WidgetData;
  /** Config keys the host controls; they win over local state and their changes go to `onConfigPatch`. */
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
  const realUpdate = dashboard.updateWidget;
  const value = useMemo(
    () => ({
      ...dashboard,
      updateWidget: (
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
    }),
    [dashboard, realUpdate, widgetId, onConfigPatch]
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
      {children(localWidget)}
    </DashboardContext.Provider>
  );
};
