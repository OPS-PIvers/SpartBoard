import { createContext, useContext } from 'react';
import type { LibraryFolder } from '@/types';
import type {
  FolderDropHint,
  FolderIndex,
  FolderTotals,
  ItemNoun,
  LibraryLocation,
} from './folderView';

export interface FolderRowReorder {
  draggingId: string | null;
  hint: FolderDropHint | null;
  start: (folderId: string) => void;
  over: (hint: FolderDropHint) => void;
  leave: (folderId: string) => void;
  drop: () => void;
  end: () => void;
}

export interface LibraryFolderRow {
  folder: LibraryFolder;
  label: string;
}

export interface LibraryFolderViewModel {
  location: LibraryLocation;
  navigate: (location: LibraryLocation) => void;
  index: FolderIndex;
  totals: Map<string, FolderTotals>;
  folderRows: LibraryFolderRow[];
  itemNoun: ItemNoun;
  searchActive: boolean;
  searchScope: 'folder' | 'all';
  setSearchScope: (scope: 'folder' | 'all') => void;
  pathByItemId: Map<string, string>;
  folderIdOf: (itemId: string) => string | null;
  emptyFolder: boolean;
  folderReorder: FolderRowReorder | null;
}

export const LibraryFolderViewContext =
  createContext<LibraryFolderViewModel | null>(null);

export const useLibraryFolderView = (): LibraryFolderViewModel | null =>
  useContext(LibraryFolderViewContext);
