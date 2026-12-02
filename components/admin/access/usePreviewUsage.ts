import { useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions, isAuthBypass } from '@/config/firebase';

export interface PreviewUsageCounts {
  reach: number;
  used: number;
}

type UsageMap = Partial<Record<string, PreviewUsageCounts>>;

/** Distinct teachers per preview over the last week; empty until loaded or on failure. */
export function usePreviewUsage(): UsageMap {
  const [counts, setCounts] = useState<UsageMap>({});
  useEffect(() => {
    if (isAuthBypass) return;
    let live = true;
    httpsCallable<unknown, { counts: UsageMap }>(
      functions,
      'getPreviewUsageV1'
    )({})
      .then((res) => {
        if (live) setCounts(res.data.counts);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return counts;
}
