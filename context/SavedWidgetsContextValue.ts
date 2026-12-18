import { createContext } from 'react';
import { SavedWidget } from '@/types';

export interface SavedWidgetsContextValue {
  savedWidgets: SavedWidget[];
  loading: boolean;
  saveSavedWidget: (
    widget: Omit<SavedWidget, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    }
  ) => Promise<string>;
  setPinnedToDock: (id: string, pinned: boolean) => Promise<void>;
  deleteSavedWidget: (id: string) => Promise<void>;
}

export const SavedWidgetsContext =
  createContext<SavedWidgetsContextValue | null>(null);
