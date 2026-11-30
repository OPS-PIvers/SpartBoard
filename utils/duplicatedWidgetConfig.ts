import type { NextUpConfig, WidgetData } from '@/types';

/** A copy gets its own Next Up queue, never the original's Drive file. */
export function duplicatedWidgetConfig(
  target: WidgetData
): WidgetData['config'] {
  const config = structuredClone(target.config);
  if (target.type !== 'nextUp') return config;
  const next = config as NextUpConfig;
  return {
    ...next,
    activeDriveFileId: null,
    sessionName: null,
    isActive: false,
    createdAt: 0,
    lastUpdated: 0,
  };
}
