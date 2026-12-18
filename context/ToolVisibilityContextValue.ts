import { createContext } from 'react';
import { WidgetType, DockItem, InternalToolType } from '@/types';

export interface ToolVisibilityContextValue {
  visibleTools: (WidgetType | InternalToolType)[];
  dockItems: DockItem[];
  libraryOrder: (WidgetType | InternalToolType)[];
  hiddenTools: (WidgetType | InternalToolType)[];
  toggleToolHidden: (type: WidgetType | InternalToolType) => void;
  toggleToolVisibility: (type: WidgetType | InternalToolType) => void;
  setAllToolsVisibility: (visible: boolean) => void;
  reorderTools: (tools: (WidgetType | InternalToolType)[]) => void;
  reorderLibrary: (tools: (WidgetType | InternalToolType)[]) => void;
  reorderDockItems: (items: DockItem[]) => void;
  resetDockToDefaults: () => void;
  addFolder: (name: string) => void;
  createFolderWithItems: (
    name: string,
    items: (WidgetType | InternalToolType)[]
  ) => void;
  renameFolder: (id: string, name: string) => void;
  deleteFolder: (id: string) => void;
  addItemToFolder: (
    folderId: string,
    type: WidgetType | InternalToolType
  ) => void;
  removeItemFromFolder: (
    folderId: string,
    type: WidgetType | InternalToolType
  ) => void;
  moveItemOutOfFolder: (
    folderId: string,
    type: WidgetType | InternalToolType,
    index: number
  ) => void;
  reorderFolderItems: (
    folderId: string,
    newItems: (WidgetType | InternalToolType)[]
  ) => void;
}

export const ToolVisibilityContext =
  createContext<ToolVisibilityContextValue | null>(null);
