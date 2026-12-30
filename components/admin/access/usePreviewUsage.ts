import { useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions, isAuthBypass } from '@/config/firebase';

export interface PreviewUsageCounts {
  reach: number;
  used: number;
}

type UsageMap = Partial<Record<string, PreviewUsageCounts>>;

export function usePreviewUsage(): UsageMap {
  const [counts, setCounts] = useState<UsageMap>({});
  useEffect(() => {
    let live = true;
    if (isAuthBypass) {
      if (import.meta.env.DEV)
        void import('@/components/dev/analyticsSample').then((m) => {
          if (live) setCounts(m.samplePreviewUsage());
        });
      return () => {
        live = false;
      };
    }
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
