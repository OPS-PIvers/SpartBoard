import { useCallback, useEffect, useMemo, useState } from 'react';

export type RemoteConnectionStatus = 'connected' | 'reconnecting';

export interface RemoteConnection {
  status: RemoteConnectionStatus;
  lastSyncedAt: number | null;
  markSynced: () => void;
}

export const useRemoteConnection = (): RemoteConnection => {
  const [status, setStatus] = useState<RemoteConnectionStatus>(
    typeof navigator !== 'undefined' && navigator.onLine === false
      ? 'reconnecting'
      : 'connected'
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  useEffect(() => {
    const online = () => setStatus('connected');
    const offline = () => setStatus('reconnecting');
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
    };
  }, []);
  const markSynced = useCallback(() => setLastSyncedAt(Date.now()), []);
  return useMemo(
    () => ({ status, lastSyncedAt, markSynced }),
    [status, lastSyncedAt, markSynced]
  );
};
