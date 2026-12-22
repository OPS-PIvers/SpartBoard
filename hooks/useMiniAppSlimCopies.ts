import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import {
  MINI_APP_SLIM_COPIES_SETTINGS_DOC,
  normalizeMiniAppSlimCopiesSettings,
} from '@/config/miniAppSlimCopies';

export function useMiniAppSlimCopies(): boolean {
  const { canAccessFeature } = useAuth();
  const allowed = canAccessFeature('mini-app-slim-copies');
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    return onSnapshot(
      doc(db, 'admin_settings', MINI_APP_SLIM_COPIES_SETTINGS_DOC),
      (snap) =>
        setEnabled(
          snap.exists() &&
            normalizeMiniAppSlimCopiesSettings(snap.data()).enabled
        ),
      () => setEnabled(false)
    );
  }, [allowed]);

  return allowed && enabled;
}
