import { use, useContext } from 'react';
import { DashboardActionsContext } from '@/context/dashboardCanvasStore';
import { DashboardContext } from '@/context/DashboardContextValue';
import { logError } from '@/utils/logError';
import type { LibraryFolderColor } from '@/types';
import type { FolderDeleteConfig, FolderSidebarProps } from './FolderSidebar';

interface FolderViewSidebarOptions extends Omit<
  FolderDeleteConfig,
  'onDeleted'
> {
  setFolderColor: (
    folderId: string,
    color: LibraryFolderColor | null
  ) => Promise<void>;
  reorderSiblings?: (
    parentId: string | null,
    orderedIds: string[]
  ) => Promise<void>;
}

export function useFolderViewSidebar({
  setFolderColor,
  reorderSiblings,
  ...deleteConfig
}: FolderViewSidebarOptions): Pick<
  FolderSidebarProps,
  'onSetFolderColor' | 'folderDelete' | 'onReorderSiblings'
> {
  const addToast =
    useContext(DashboardActionsContext)?.addToast ??
    use(DashboardContext)?.addToast;
  return {
    onSetFolderColor: setFolderColor,
    onReorderSiblings: reorderSiblings,
    folderDelete: {
      ...deleteConfig,
      onDeleted: (message, undo) =>
        addToast?.(
          message,
          'success',
          undo
            ? {
                label: 'Undo',
                onClick: () => {
                  undo().catch((err: unknown) => {
                    logError('useFolderViewSidebar.undo', err);
                    addToast('Could not undo. Try again.', 'error');
                  });
                },
              }
            : undefined
        ),
    },
  };
}
