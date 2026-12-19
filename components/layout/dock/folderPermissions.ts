import { arrayMove } from '@dnd-kit/sortable';
import { WidgetType, InternalToolType, DockItem } from '@/types';
import { TOOLS } from '@/config/tools';

export function shouldShowFolder(
  isEditMode: boolean,
  items: (WidgetType | InternalToolType)[] | undefined,
  canAccessTool: (type: WidgetType | InternalToolType) => boolean
): boolean {
  return isEditMode || (items ?? []).some(canAccessTool);
}

export function reorderPreservingHidden<T>(
  allItems: T[],
  visibleItems: T[],
  activeType: T,
  overType: T
): T[] | null {
  const oldVisibleIndex = visibleItems.indexOf(activeType);
  const newVisibleIndex = visibleItems.indexOf(overType);
  if (oldVisibleIndex === -1 || newVisibleIndex === -1) return null;
  const reorderedVisible = arrayMove(
    visibleItems,
    oldVisibleIndex,
    newVisibleIndex
  );
  const visibleSet = new Set(visibleItems);
  let cursor = 0;
  return allItems.map((item) =>
    visibleSet.has(item) ? reorderedVisible[cursor++] : item
  );
}

export function dockItemId(item: DockItem): string {
  return item.type === 'tool' ? item.toolType : item.folder.id;
}

export function isDockItemVisible(
  item: DockItem,
  isEditMode: boolean,
  canAccessTool: (type: WidgetType | InternalToolType) => boolean
): boolean {
  return item.type === 'tool'
    ? !!TOOLS.find((t) => t.type === item.toolType) &&
        canAccessTool(item.toolType)
    : shouldShowFolder(isEditMode, item.folder.items, canAccessTool);
}

export function reorderDockItemsPreservingHidden(
  allItems: DockItem[],
  isVisible: (item: DockItem) => boolean,
  activeId: string,
  overId: string
): DockItem[] | null {
  const visibleIds = allItems.filter(isVisible).map(dockItemId);
  const allIds = allItems.map(dockItemId);
  const reorderedIds = reorderPreservingHidden(
    allIds,
    visibleIds,
    activeId,
    overId
  );
  if (!reorderedIds) return null;
  const byId = new Map(allItems.map((item) => [dockItemId(item), item]));
  return reorderedIds
    .map((id) => byId.get(id))
    .filter((item): item is DockItem => item !== undefined);
}
