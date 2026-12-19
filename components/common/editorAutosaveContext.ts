import { createContext, useContext } from 'react';
import type { AutosaveStatus } from '@/hooks/useAutosave';

export interface EditorAutosaveState {
  status: AutosaveStatus;
  flush: () => Promise<unknown> | void;
}

export const EditorAutosaveContext = createContext<EditorAutosaveState | null>(
  null
);

export const useEditorAutosave = (): EditorAutosaveState | null =>
  useContext(EditorAutosaveContext);
