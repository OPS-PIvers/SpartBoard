import type { PublishedTour } from '@/components/tours/tourSnapshot';
import type { FreshArticle } from '@/components/tours/web/freshserviceArticles';

/** A live tour's published copy and article for the `/live-tour-freshservice-dev` harness, which has no backend. */
export interface HelpFreshserviceDevSeed {
  published: PublishedTour | null;
  article: FreshArticle | null;
}

declare global {
  interface Window {
    __helpFreshserviceDevSeed?: HelpFreshserviceDevSeed;
  }
}

/** Dev builds only; always null in production. */
export const helpFreshserviceDevSeed = (): HelpFreshserviceDevSeed | null =>
  import.meta.env.DEV && typeof window !== 'undefined'
    ? (window.__helpFreshserviceDevSeed ?? null)
    : null;
