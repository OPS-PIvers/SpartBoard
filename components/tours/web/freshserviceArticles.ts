import { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { listenInDistrict } from '@/components/tours/districtListen';
import { logError } from '@/utils/logError';
import type { AdminDocProvenance } from '@/utils/superAdmin';
import { webToursDevSeed } from './webToursDevSeed';

const FRESHSERVICE_ARTICLES = 'freshservice_articles';

export interface FreshArticle {
  published: boolean;
  url: string | null;
  sentAt: number;
}

export type FreshState = 'none' | 'draft' | 'published' | 'stale';

export const FRESH_LABEL: Record<Exclude<FreshState, 'none'>, string> = {
  draft: 'Draft',
  published: 'Published',
  stale: 'Needs update',
};

const ARTICLE_URL =
  /^https:\/\/[a-z0-9-]+\.freshservice\.com\/a\/solutions\/articles\/\d+$/;

export function freshArticleOf(data: unknown): FreshArticle | null {
  const d = (data ?? {}) as Record<string, unknown>;
  if (typeof d.articleId !== 'number') return null;
  return {
    published: d.status === 2,
    url: typeof d.url === 'string' && ARTICLE_URL.test(d.url) ? d.url : null,
    sentAt: typeof d.sentAt === 'number' ? d.sentAt : 0,
  };
}

export function freshStateOf(
  article: FreshArticle | undefined,
  publishedAt: number | null
): FreshState {
  if (!article) return 'none';
  if (publishedAt !== null && publishedAt > article.sentAt) return 'stale';
  return article.published ? 'published' : 'draft';
}

export function useFreshserviceArticles(
  enabled: boolean,
  adminDoc: AdminDocProvenance | null
): Record<string, FreshArticle> | null {
  const [articles, setArticles] = useState<Record<string, FreshArticle> | null>(
    null
  );
  useEffect(() => {
    if (!enabled) return;
    if (webToursDevSeed()?.articles) return;
    const all = collection(db, FRESHSERVICE_ARTICLES);
    return listenInDistrict(adminDoc, (orgId) =>
      onSnapshot(
        orgId ? query(all, where('orgId', '==', orgId)) : all,
        (snap) => {
          const next: Record<string, FreshArticle> = {};
          snap.forEach((d) => {
            const article = freshArticleOf(d.data());
            if (article) next[d.id] = article;
          });
          setArticles(next);
        },
        (err) => {
          logError('useFreshserviceArticles', err);
          setArticles(null);
        }
      )
    );
  }, [enabled, adminDoc]);
  return enabled ? (webToursDevSeed()?.articles ?? articles) : null;
}

export function useFreshserviceArticle(
  setId: string,
  enabled: boolean
): FreshArticle | null {
  const [state, setState] = useState<{
    setId: string;
    article: FreshArticle | null;
  } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    return onSnapshot(
      doc(db, FRESHSERVICE_ARTICLES, setId),
      (snap) => setState({ setId, article: freshArticleOf(snap.data()) }),
      (err) => {
        logError('useFreshserviceArticle', err, { setId });
        setState({ setId, article: null });
      }
    );
  }, [setId, enabled]);
  return enabled && state?.setId === setId ? state.article : null;
}
