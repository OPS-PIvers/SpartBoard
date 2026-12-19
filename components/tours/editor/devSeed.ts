import type { TourPublishStatus } from '@/components/tours/tourSnapshot';

export interface TourEditorDevSeed {
  publish?: TourPublishStatus;
  checkNeeded?: boolean;
}

declare global {
  interface Window {
    __tourEditorDevSeed?: TourEditorDevSeed;
  }
}

export const tourEditorDevSeed = (): TourEditorDevSeed | null =>
  import.meta.env.DEV && typeof window !== 'undefined'
    ? (window.__tourEditorDevSeed ?? null)
    : null;
