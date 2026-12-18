import { useState } from 'react';
import {
  orgSubscriptionKey,
  shouldClearOnOrgKeyChange,
} from '@/utils/orgSubscriptionKey';

export function useOrgSubscriptionReset(
  shouldSubscribe: boolean,
  orgId: string | null,
  onTransition: (shouldClear: boolean) => void
): void {
  const nextKey = orgSubscriptionKey(shouldSubscribe, orgId);
  const [prevKey, setPrevKey] = useState(nextKey);
  if (prevKey !== nextKey) {
    const shouldClear = shouldClearOnOrgKeyChange(
      shouldSubscribe,
      orgId,
      prevKey
    );
    setPrevKey(nextKey);
    onTransition(shouldClear);
  }
}
