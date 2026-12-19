import type { ReactNode } from 'react';
import type { PaperMarkupItem } from '@/types';
import type { PaperAnswerBoxState } from './usePaperAnswerBox';

export interface PaperMarkupBinding {
  items: readonly PaperMarkupItem[];
  onChange: (next: PaperMarkupItem[]) => void;
  box: PaperAnswerBoxState;
  onActivity?: () => void;
  needsScore?: boolean;
  notice?: ReactNode;
  savedComments?: SavedMarkupComments;
  earlierScan?: { onLooksRight: () => void };
}

export interface SavedMarkupComments {
  list: readonly string[];
  max: number;
  add: (text: string) => boolean;
  remove: (text: string) => void;
  restore: (text: string, index: number) => void;
}

export type MarkupTool =
  'select' | 'highlight' | 'rect' | 'ellipse' | 'stamp' | 'pin';

export type DrawTool = Extract<MarkupTool, 'highlight' | 'rect' | 'ellipse'>;
