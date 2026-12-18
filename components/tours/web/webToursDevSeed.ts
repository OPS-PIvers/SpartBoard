import type { GuidedLearningSet } from '@/types';
import type { PublishedTour } from '@/components/tours/tourSnapshot';
import type { TourRun } from '@/components/tours/tourRuns';
import type { TourCounts } from './useTourCounts';
import type { FreshArticle } from './freshserviceArticles';

export interface WebToursDevSeed {
  tours: GuidedLearningSet[];
  published: Record<string, PublishedTour | null>;
  counts: Record<string, TourCounts>;
  runs: Record<string, TourRun[]>;
  articles?: Record<string, FreshArticle>;
}

declare global {
  interface Window {
    __webToursDevSeed?: WebToursDevSeed;
  }
}

export const webToursDevSeed = (): WebToursDevSeed | null =>
  import.meta.env.DEV && typeof window !== 'undefined'
    ? (window.__webToursDevSeed ?? null)
    : null;
