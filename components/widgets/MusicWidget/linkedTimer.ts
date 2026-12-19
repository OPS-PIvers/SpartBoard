import type { WidgetData } from '@/types';

export const resolveSyncedTimer = (
  widgets: readonly WidgetData[],
  linkedTimerId: string | undefined
): WidgetData | undefined =>
  (linkedTimerId
    ? widgets.find((w) => w.id === linkedTimerId && w.type === 'time-tool')
    : undefined) ?? widgets.find((w) => w.type === 'time-tool');
