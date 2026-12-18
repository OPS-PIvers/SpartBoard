import type { TourPublishStatus } from '@/components/tours/tourSnapshot';
import type { GuidedLearningSet } from '@/types';
import type { WritingRequestStep, WritingResult } from './writeWithClaude';

export interface WebTourEditorDevSeed {
  publish?: TourPublishStatus;
  canCheck?: boolean;
  canFix?: boolean;
  checking?: boolean;
  writing?: (requests: WritingRequestStep[]) => WritingResult;
  offline?: boolean;
  publishedSet?: GuidedLearningSet;
  pictures?: Record<string, Blob>;
}

declare global {
  interface Window {
    __webTourEditorDevSeed?: WebTourEditorDevSeed;
  }
}

export const webTourEditorDevSeed = (): WebTourEditorDevSeed | null =>
  import.meta.env.DEV && typeof window !== 'undefined'
    ? (window.__webTourEditorDevSeed ?? null)
    : null;
