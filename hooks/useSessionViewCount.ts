import { useEffect, useState } from 'react';
import { collection, getCountFromServer } from 'firebase/firestore';
import { db } from '@/config/firebase';

const VIEW_TRACKING_COLLECTIONS = [
  'quiz_sessions',
  'video_activity_sessions',
  'mini_app_sessions',
  'guided_learning_sessions',
] as const;

export type ViewTrackingCollection = (typeof VIEW_TRACKING_COLLECTIONS)[number];

export const isViewTracked = (name: string): name is ViewTrackingCollection =>
  VIEW_TRACKING_COLLECTIONS.some((c) => c === name);

interface CacheEntry {
  count: number | null;
  promise: Promise<number> | null;
  failedAt?: number;
}

const FAILURE_TTL_MS = 60_000;

const cache = new Map<string, CacheEntry>();

function cacheKey(collectionName: ViewTrackingCollection, sessionId: string) {
  return `${collectionName}:${sessionId}`;
}

export function invalidateSessionViewCount(
  collectionName: ViewTrackingCollection,
  sessionId: string
): void {
  cache.delete(cacheKey(collectionName, sessionId));
}

const VISIBILITY_REFRESH_MIN_MS = 5000;

const subscribers = new Set<() => void>();
let lastVisibilityRefreshAt = 0;

export function _testVisibilityRefresh(now: number = Date.now()): boolean {
  if (now - lastVisibilityRefreshAt < VISIBILITY_REFRESH_MIN_MS) return false;
  lastVisibilityRefreshAt = now;
  cache.clear();
  subscribers.forEach((cb) => cb());
  return true;
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    _testVisibilityRefresh();
  });
}

export interface UseSessionViewCountResult {
  count: number | null;
  loading: boolean;
}

export function useSessionViewCount(
  collectionName: ViewTrackingCollection,
  sessionId: string | undefined,
  enabled: boolean
): UseSessionViewCountResult {
  const key = enabled && sessionId ? cacheKey(collectionName, sessionId) : null;

  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const cb = () => setRevision((r) => r + 1);
    subscribers.add(cb);
    return () => {
      subscribers.delete(cb);
    };
  }, []);

  useEffect(() => {
    if (!key) return;

    const cached = cache.get(key);
    const failureExpired =
      cached?.failedAt != null && Date.now() - cached.failedAt > FAILURE_TTL_MS;
    if (failureExpired) {
      cache.delete(key);
    } else if (cached?.count != null) {
      return;
    }
    if (!failureExpired && cached?.promise) {
      let cancelled = false;
      void cached.promise.then(() => {
        if (!cancelled) setRevision((r) => r + 1);
      });
      return () => {
        cancelled = true;
      };
    }

    let succeeded = true;
    const inFlight: Promise<number> = getCountFromServer(
      collection(db, collectionName, sessionId as string, 'views')
    ).then(
      (snap) => snap.data().count,
      (err: unknown) => {
        succeeded = false;
        console.warn('[useSessionViewCount] count query failed', err);
        return 0;
      }
    );
    cache.set(key, { count: null, promise: inFlight });

    let cancelled = false;
    void inFlight.then((n) => {
      if (cache.get(key)?.promise === inFlight) {
        cache.set(
          key,
          succeeded
            ? { count: n, promise: null }
            : { count: n, promise: null, failedAt: Date.now() }
        );
      }
      if (!cancelled) setRevision((r) => r + 1);
    });

    return () => {
      cancelled = true;
    };
    // `revision` participates so a global cache flush (visibility refresh,
    // or any future trigger) re-runs this effect against the empty cache.
  }, [collectionName, sessionId, enabled, key, revision]);

  if (!key) return { count: null, loading: false };
  const cached = cache.get(key);
  return {
    count: cached?.count ?? null,
    loading: cached?.count == null,
  };
}
