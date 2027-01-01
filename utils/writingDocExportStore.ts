import type { WritingDocStudent } from '@/utils/writingDocExport';

export interface WritingDocLink {
  kind: 'doc' | 'folder';
  url: string;
}

export interface WritingDocExportState {
  exporting: boolean;
  link: WritingDocLink | null;
  failed: WritingDocStudent[];
  error: string | null;
  asFolder: boolean;
}

const IDLE: WritingDocExportState = {
  exporting: false,
  link: null,
  failed: [],
  error: null,
  asFolder: false,
};

const states = new Map<string, WritingDocExportState>();
const listeners = new Set<() => void>();

export const readWritingDocExport = (
  sessionId: string
): WritingDocExportState => states.get(sessionId) ?? IDLE;

export const writeWritingDocExport = (
  sessionId: string,
  state: WritingDocExportState
): void => {
  states.set(sessionId, state);
  listeners.forEach((listener) => listener());
};

export const subscribeWritingDocExport = (
  listener: () => void
): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const resetWritingDocExports = (): void => {
  states.clear();
  listeners.forEach((listener) => listener());
};
