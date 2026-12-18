import { createContext } from 'react';

export type RecordingNoticeDrawing = 'narrated' | 'draw-only' | null;

export const RecordingNoticeDrawingContext =
  createContext<RecordingNoticeDrawing>(null);
