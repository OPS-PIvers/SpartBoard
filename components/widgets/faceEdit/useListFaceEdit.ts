import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import {
  useDashboardActions,
  useDashboardCanvasStateGetter,
} from '@/context/dashboardCanvasStore';
import type { WidgetConfig } from '@/types';

export const useListFaceEdit = <Item extends { id: string }>({
  widgetId,
  read,
  write,
  deletedMessage,
}: {
  widgetId: string;
  read: (config: WidgetConfig) => Item[];
  write: (items: Item[], config: WidgetConfig) => Partial<WidgetConfig>;
  deletedMessage: string;
}) => {
  const { t } = useTranslation();
  const { updateWidget, addToast } = useDashboardActions();
  const getState = useDashboardCanvasStateGetter();

  const change = useCallback(
    (next: (items: Item[]) => Item[]) => {
      const widget = getState().activeDashboard?.widgets.find(
        (w) => w.id === widgetId
      );
      if (!widget) return;
      const items = read(widget.config);
      const changed = next(items);
      if (changed !== items)
        updateWidget(widgetId, { config: write(changed, widget.config) });
    },
    [getState, updateWidget, widgetId, read, write]
  );

  const add = (item: Item) => change((items) => [...items, item]);

  const patch = (id: string, fields: Partial<Item>) =>
    change((items) =>
      items.map((item) => (item.id === id ? { ...item, ...fields } : item))
    );

  const remove = useCallback(
    (id: string) => {
      const boardId = getState().activeDashboard?.id;
      let removed: { item: Item; index: number } | null = null;
      change((items) => {
        const index = items.findIndex((item) => item.id === id);
        if (index === -1) return items;
        removed = { item: items[index], index };
        return items.filter((item) => item.id !== id);
      });
      if (!removed) return;
      const { item, index } = removed as { item: Item; index: number };
      addToast(deletedMessage, 'info', {
        label: t('widgets.faceEdit.undo'),
        onClick: () => {
          if (getState().activeDashboard?.id !== boardId) {
            addToast(t('toasts.switchBoardToUndo'), 'info');
            return;
          }
          change((items) =>
            items.some((existing) => existing.id === id)
              ? items
              : [...items.slice(0, index), item, ...items.slice(index)]
          );
        },
      });
    },
    [addToast, change, deletedMessage, getState, t]
  );

  return { add, change, patch, remove };
};
