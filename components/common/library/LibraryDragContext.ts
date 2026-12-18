import { createContext, useContext } from 'react';

export interface LibraryDragState {
  enabled: boolean;
  canCreateFolder: boolean;
  draggingIds: ReadonlySet<string>;
  armedItemId: string | null;
  renamingFolderId: string | null;
  finishRename: (folderId: string, name: string | null) => void;
}

const EMPTY: ReadonlySet<string> = new Set();

export const LibraryDragContext = createContext<LibraryDragState>({
  enabled: false,
  canCreateFolder: false,
  draggingIds: EMPTY,
  armedItemId: null,
  renamingFolderId: null,
  finishRename: () => undefined,
});

export const useLibraryDrag = (): LibraryDragState =>
  useContext(LibraryDragContext);
