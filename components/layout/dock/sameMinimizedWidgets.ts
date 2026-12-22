import type { WidgetData, WidgetType } from '@/types';

export const sameMinimizedWidgets = (
  a: Record<WidgetType, WidgetData[]>,
  b: Record<WidgetType, WidgetData[]>
): boolean => {
  const types = Object.keys(a) as WidgetType[];
  return (
    types.length === Object.keys(b).length &&
    types.every(
      (type) =>
        a[type].length === b[type]?.length &&
        a[type].every((widget, i) => widget === b[type][i])
    )
  );
};
