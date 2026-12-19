import { createContext, useContext } from 'react';

export type FolderPanelMode = 'full' | 'rail' | 'hidden';

export interface LibraryFolderPanelContextValue {
  mode: FolderPanelMode;
}

export const LibraryFolderPanelContext =
  createContext<LibraryFolderPanelContextValue>({ mode: 'full' });

export const useFolderPanelMode = (): FolderPanelMode =>
  useContext(LibraryFolderPanelContext).mode;
