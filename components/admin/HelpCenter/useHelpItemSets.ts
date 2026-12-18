import { useEffect, useRef, useState } from 'react';
import type {
  GuidedLearningBuildingSetIndex,
  GuidedLearningSet,
} from '@/types';
import { loadBuildingSet } from '@/hooks/useGuidedLearning';
import { loadWebTourDraft } from '@/components/tours/webTours';

const RETRY_MS = 5000;
const MAX_RETRIES = 3;

const loadItemSet = async (
  setId: string
): Promise<GuidedLearningSet | null> => {
  let failed: unknown;
  const building = await loadBuildingSet(setId).catch((err: unknown) => {
    failed = err;
    return null;
  });
  if (building) return building;
  const draft = await loadWebTourDraft(setId).catch((err: unknown) => {
    failed = err;
    return null;
  });
  if (draft) return draft;
  if (failed)
    throw failed instanceof Error ? failed : new Error('Help set read failed');
  return null;
};

export function useHelpItemSets(
  setIds: readonly string[],
  index: readonly GuidedLearningBuildingSetIndex[]
): ReadonlyMap<string, GuidedLearningSet | null> | undefined {
  const versions = new Map(index.map((entry) => [entry.id, entry.updatedAt]));
  const key = [...new Set(setIds)]
    .sort()
    .map((id) => `${id}@${versions.get(id) ?? '-'}`)
    .join(',');
  const [loaded, setLoaded] = useState<{
    key: string;
    sets: Map<string, GuidedLearningSet | null>;
  } | null>(null);
  const cacheRef = useRef(new Map<string, GuidedLearningSet | null>());
  const [retry, setRetry] = useState({ key: '', n: 0 });
  const attempt = retry.key === key ? retry.n : 0;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const parts = key ? key.split(',') : [];
    const cache = cacheRef.current;
    let anyFailed = false;
    void Promise.all(
      parts.map(async (part) => {
        if (cache.has(part)) return cache.get(part) ?? null;
        try {
          const set = await loadItemSet(part.split('@')[0]);
          cache.set(part, set);
          return set;
        } catch {
          anyFailed = true;
          return null;
        }
      })
    ).then((sets) => {
      if (cancelled) return;
      setLoaded({
        key,
        sets: new Map(parts.map((part, i) => [part.split('@')[0], sets[i]])),
      });
      if (anyFailed && attempt < MAX_RETRIES)
        timer = setTimeout(() => setRetry({ key, n: attempt + 1 }), RETRY_MS);
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, attempt]);

  return loaded?.sets;
}
