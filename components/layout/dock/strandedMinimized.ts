import { WidgetType, WidgetData, InternalToolType } from '@/types';
import { findToolForMinimized } from '@/config/tools';

export function strandedMinimizedTypes(
  minimizedWidgetsByType: Partial<Record<WidgetType, WidgetData[]>>,
  shownTypes: ReadonlySet<string>,
  canAccessTool: (type: WidgetType | InternalToolType) => boolean
): WidgetType[] {
  return (Object.keys(minimizedWidgetsByType) as WidgetType[]).filter(
    (type) =>
      type !== 'custom-widget' &&
      (minimizedWidgetsByType[type]?.length ?? 0) > 0 &&
      !shownTypes.has(type) &&
      findToolForMinimized(type) !== undefined &&
      canAccessTool(type)
  );
}
