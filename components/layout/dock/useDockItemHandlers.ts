import { useLayoutEffect, useRef, useState } from 'react';
import { TOOLS } from '@/config/tools';
import type { InternalToolType, WidgetData, WidgetType } from '@/types';

type ToolType = WidgetType | InternalToolType;

export interface DockItemActions {
  activate: (type: ToolType) => void;
  addFromFolder: (type: ToolType) => void;
  restore: (id: string) => void;
  remove: (id: string) => void;
  removeAllMinimized: (type: ToolType) => void;
  removeFromDock: (type: ToolType) => void;
  removeFromFolder: (folderId: string, type: ToolType) => void;
}

export interface DockToolHandlers {
  onAdd: () => void;
  onDeleteAll: () => void;
  onRemoveFromDock: () => void;
}

export const NO_MINIMIZED_WIDGETS: WidgetData[] = [];

export const useDockItemHandlers = (actions: DockItemActions) => {
  const latest = useRef(actions);
  useLayoutEffect(() => {
    latest.current = actions;
  });

  const [handlers] = useState(() => ({
    byType: new Map<ToolType, DockToolHandlers>(
      TOOLS.map(({ type }) => [
        type,
        {
          onAdd: () => latest.current.activate(type),
          onDeleteAll: () => latest.current.removeAllMinimized(type),
          onRemoveFromDock: () => latest.current.removeFromDock(type),
        },
      ])
    ),
    addFromFolder: (type: ToolType) => latest.current.addFromFolder(type),
    restore: (id: string) => latest.current.restore(id),
    remove: (id: string) => latest.current.remove(id),
    removeFromFolder: (folderId: string, type: ToolType) =>
      latest.current.removeFromFolder(folderId, type),
    ignore: () => undefined,
  }));

  return handlers;
};
