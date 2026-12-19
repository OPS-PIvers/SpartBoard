import { useEffect, useRef, useState } from 'react';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { canonicalBuildingId } from '@/config/buildings';
import { logError } from '@/utils/logError';
import type { SharedCollection } from '@/types';

const MAX_PERMISSION_DENIED_RETRIES = 3;

interface CollectionsSnapshot {
  buildingId: string;
  collections: SharedCollection[];
  errored: boolean;
  denied?: boolean;
}

export interface SubCollectionSharesState {
  collections: SharedCollection[];
  loading: boolean;
  errored: boolean;
  denied: boolean;
}

export function useSubCollectionShares(
  buildingId: string
): SubCollectionSharesState {
  const [snapshot, setSnapshot] = useState<CollectionsSnapshot | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const retryCountRef = useRef(0);
  const prevBuildingRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const canonical = canonicalBuildingId(buildingId);
    if (prevBuildingRef.current !== canonical) {
      retryCountRef.current = 0;
      prevBuildingRef.current = canonical;
    }
    const q = query(
      collection(db, 'shared_collections'),
      where('intendedMode', '==', 'substitute'),
      where('buildingId', '==', canonical),
      where('expiresAt', '>', Date.now())
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        retryCountRef.current = 0;
        const now = Date.now();
        const docs: SharedCollection[] = [];
        snap.docs.forEach((d) => {
          const data = d.data() as SharedCollection;
          const expiresAt =
            typeof data.expiresAt === 'number' ? data.expiresAt : 0;
          if (expiresAt <= now) return;
          if (
            typeof data.availableFrom === 'number' &&
            data.availableFrom > now
          )
            return;
          docs.push({ ...data, shareId: d.id });
        });
        setSnapshot({
          buildingId: canonical,
          collections: docs,
          errored: false,
        });
      },
      (err) => {
        if (
          err.code === 'permission-denied' &&
          retryCountRef.current < MAX_PERMISSION_DENIED_RETRIES
        ) {
          retryCountRef.current += 1;
          setSnapshot(null);
          setRetryToken((token) => token + 1);
          return;
        }
        logError('useSubCollectionShares.subscribe', err, { buildingId });
        setSnapshot({
          buildingId: canonical,
          collections: [],
          errored: true,
          denied: err.code === 'permission-denied',
        });
      }
    );
    return unsub;
  }, [buildingId, retryToken]);

  const canonical = canonicalBuildingId(buildingId);
  const settled =
    snapshot && snapshot.buildingId === canonical ? snapshot : null;
  return {
    collections: settled?.collections ?? [],
    loading: settled === null,
    errored: settled?.errored ?? false,
    denied: settled?.denied ?? false,
  };
}
