import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useOrgSubscriptionReset } from '@/hooks/useOrgSubscriptionReset';

export const useOrgCollection = <T extends { id: string }>(
  orgId: string | null,
  name: 'buildings' | 'domains' | 'roles',
  shouldSubscribe: boolean,
  logTag: string
) => {
  const [items, setItems] = useState<T[]>([]);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState<boolean>(shouldSubscribe);

  useOrgSubscriptionReset(shouldSubscribe, orgId, (shouldClear) => {
    setLoading(shouldSubscribe);
    if (shouldClear) {
      setItems([]);
      setError(null);
    }
  });

  useEffect(() => {
    if (!shouldSubscribe || !orgId) return;

    return onSnapshot(
      collection(db, 'organizations', orgId, name),
      (snapshot) => {
        setItems(
          snapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as unknown as T)
        );
        setError(null);
        setLoading(false);
      },
      (err) => {
        console.error(`[${logTag}:${orgId}] snapshot error:`, err);
        setError(err);
        setLoading(false);
      }
    );
  }, [shouldSubscribe, orgId, name, logTag]);

  return { items, error, loading };
};
