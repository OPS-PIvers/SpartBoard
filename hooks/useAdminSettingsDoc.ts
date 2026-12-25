import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';

export function useAdminSettingsDoc<T>(
  docId: string,
  normalize: (data: unknown) => T,
  fallback: T,
  enabled: boolean
): { settings: T; loaded: boolean } {
  const [state, setState] = useState({ settings: fallback, loaded: false });

  useEffect(() => {
    if (!enabled) return;
    return onSnapshot(
      doc(db, 'admin_settings', docId),
      (snap) =>
        setState({
          settings: snap.exists() ? normalize(snap.data()) : fallback,
          loaded: true,
        }),
      () => setState({ settings: fallback, loaded: true })
    );
  }, [docId, normalize, fallback, enabled]);

  return state;
}
