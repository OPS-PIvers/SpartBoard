import { createContext, useContext } from 'react';

export interface LibraryPageChrome {
  title: string;
  framed?: boolean;
  folderSlot: HTMLElement | null;
  setRootHandler: (handler: (() => void) | null) => void;
  openAssignment?: (assignmentId: string) => void;
}

export const LibraryPageChromeContext = createContext<LibraryPageChrome | null>(
  null
);

export const useLibraryPageChrome = (): LibraryPageChrome | null =>
  useContext(LibraryPageChromeContext);
