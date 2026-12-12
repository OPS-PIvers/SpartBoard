import { createContext, useContext } from 'react';

/** Set on the sidebar Library page: one title row, folders in the page's own menu. */
export interface LibraryPageChrome {
  /** The section name shown as the list's title. */
  title: string;
  /** Where the section's folders render, under its entry in the page menu. */
  folderSlot: HTMLElement | null;
  /** The folder list calls this so selecting the section returns to its top level. */
  setRootHandler: (handler: (() => void) | null) => void;
  /** Opens one assignment's page under Assigned. */
  openAssignment?: (assignmentId: string) => void;
}

export const LibraryPageChromeContext = createContext<LibraryPageChrome | null>(
  null
);

export const useLibraryPageChrome = (): LibraryPageChrome | null =>
  useContext(LibraryPageChromeContext);
