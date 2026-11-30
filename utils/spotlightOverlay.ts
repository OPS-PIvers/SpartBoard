import type { DashboardSettings, WidgetData } from '@/types';

// Minimizing hides the overlay but keeps the setting, so a restore brings it back.
export function isSpotlightLive(
  settings: DashboardSettings | undefined,
  widgets: readonly WidgetData[]
): boolean {
  const id = settings?.spotlightWidgetId;
  if (!id) return false;
  return widgets.some((w) => w.id === id && !w.minimized);
}
