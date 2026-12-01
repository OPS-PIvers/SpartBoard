import type { NeedDoPutThenTile, WidgetData } from '@/types';

/** Need items from a Materials widget this one follows, or null when not connected. */
export const useMaterialsNeedItems = (
  _widget: WidgetData
): { items: NeedDoPutThenTile[]; leaderId: string } | null => null;
