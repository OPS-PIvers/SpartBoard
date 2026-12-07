import { useMemo, useState } from 'react';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import { useDashboard } from '@/context/useDashboard';
import type { WidgetData } from '@/types';

/** Widget config without the whole config union, which is too wide to spread. */
export type WidgetConfigRecord = Record<string, unknown>;

/** A widget whose config lives here instead of on the board; give `value` to a DashboardContext.Provider. */
export function useLocalWidgetDashboard(widget: WidgetData): {
  value: DashboardContextValue;
  localWidget: WidgetData;
} {
  const dashboard = useDashboard();
  const [config, setConfig] = useState<WidgetConfigRecord>(
    widget.config as WidgetConfigRecord
  );
  const widgetId = widget.id;
  const realUpdate = dashboard.updateWidget;
  const value = useMemo(
    (): DashboardContextValue => ({
      ...dashboard,
      updateWidget: (id, updates, opts) => {
        if (id !== widgetId) {
          realUpdate(id, updates, opts);
          return;
        }
        const { config: nextConfig, ...rest } = updates;
        if (nextConfig) {
          const patch = nextConfig as WidgetConfigRecord;
          setConfig((prev) => ({ ...prev, ...patch }));
        }
        if (Object.keys(rest).length > 0) realUpdate(id, rest, opts);
      },
    }),
    [dashboard, realUpdate, widgetId]
  );
  const localWidget = useMemo(
    (): WidgetData => ({ ...widget, config }),
    [widget, config]
  );
  return { value, localWidget };
}
