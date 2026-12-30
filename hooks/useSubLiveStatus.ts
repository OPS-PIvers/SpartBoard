import { useContext, useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import { logError } from '@/utils/logError';

export interface SubLiveStatusRequest {
  shareId: string;
  kind: 'videoActivity';
  action: 'live-status';
  itemId: string;
}

export interface SubLiveStatus {
  liveLaunch: boolean;
  openSessionId: string | null;
}

const CLOSED: SubLiveStatus = { liveLaunch: false, openSessionId: null };

export function useSubLiveStatus(
  itemId: string | null | undefined,
  enabled: boolean,
  version = 0
): SubLiveStatus {
  const share = useContext(SubShareContentContext);
  const shareId = share?.shareId ?? null;
  const key =
    enabled && shareId && itemId ? `${shareId}::${itemId}::${version}` : '';
  const [snapshot, setSnapshot] = useState<{
    key: string;
    status: SubLiveStatus;
  } | null>(null);

  useEffect(() => {
    if (!key || !shareId || !itemId) return;
    let cancelled = false;
    const callable = httpsCallable<SubLiveStatusRequest, SubLiveStatus>(
      functions,
      'controlSubAssignmentV1'
    );
    callable({ shareId, kind: 'videoActivity', action: 'live-status', itemId })
      .then((res) => {
        if (!cancelled) setSnapshot({ key, status: res.data });
      })
      .catch((err: unknown) => {
        if (
          (err as { code?: unknown } | null)?.code !==
          'functions/permission-denied'
        ) {
          logError('useSubLiveStatus', err, { shareId });
        }
        if (!cancelled) setSnapshot({ key, status: CLOSED });
      });
    return () => {
      cancelled = true;
    };
  }, [key, shareId, itemId]);

  return snapshot && snapshot.key === key ? snapshot.status : CLOSED;
}
