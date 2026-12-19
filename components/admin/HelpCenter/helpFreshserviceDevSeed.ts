import type { PublishedTour } from '@/components/tours/tourSnapshot';
import type { FreshArticle } from '@/components/tours/web/freshserviceArticles';

export interface HelpFreshserviceDevSeed {
  published: PublishedTour | null;
  article: FreshArticle | null;
}

declare global {
  interface Window {
    __helpFreshserviceDevSeed?: HelpFreshserviceDevSeed;
  }
}

export const helpFreshserviceDevSeed = (): HelpFreshserviceDevSeed | null =>
  import.meta.env.DEV && typeof window !== 'undefined'
    ? (window.__helpFreshserviceDevSeed ?? null)
    : null;
