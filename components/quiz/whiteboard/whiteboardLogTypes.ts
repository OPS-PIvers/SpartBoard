import type { DrawableObject } from '@/types';

export const WHITEBOARD_PAGE = { w: 1600, h: 1200 } as const;
export const WHITEBOARD_BITMAP_SCALE = 2;
export const WHITEBOARD_LOG_BUDGET_BYTES = 4 * 1024 * 1024;

export type WhiteboardLogCommand =
  | { kind: 'add'; object: DrawableObject; pointTimes?: number[] }
  | { kind: 'remove'; id: string }
  | { kind: 'update'; after: DrawableObject }
  | { kind: 'reorder'; id: string; toZ: number }
  | { kind: 'clear' }
  | { kind: 'bulkRemove'; ids: string[] };

export type WhiteboardLogEntry =
  { op: 'do'; cmd: WhiteboardLogCommand } | { op: 'undo' } | { op: 'redo' };

export type WhiteboardLogEvent = WhiteboardLogEntry & { t: number };

export interface WhiteboardLog {
  v: 1;
  page: typeof WHITEBOARD_PAGE;
  startingPageId: string;
  events: WhiteboardLogEvent[];
}
