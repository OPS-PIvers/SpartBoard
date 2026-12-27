import React, { useEffect, useEffectEvent } from 'react';
import { doc, getDocFromServer, setDoc } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { DEFAULT_DOCK_TYPES } from '@/config/defaultDock';
import { useAuth } from '@/context/useAuth';
import { useToolVisibility } from '@/context/useToolVisibility';
import type { DockItem } from '@/types';
import { logError } from '@/utils/logError';
import { hasSavedDock } from '@/utils/savedDock';
import { viewAsBlocksWrite } from '@/utils/viewAsTab';

const PROFILE_RETRY_MS = 3000;

export const FirstRunSetup: React.FC<{ fallback: React.ReactNode }> = ({
  fallback,
}) => {
  const { user, canAccessWidget, completeSetup } = useAuth();
  const { reorderDockItems } = useToolVisibility();

  const finishSetup = useEffectEvent(async (signal: { cancelled: boolean }) => {
    const dockItems: DockItem[] = DEFAULT_DOCK_TYPES.filter((type) =>
      canAccessWidget(type)
    ).map((type) => ({ type: 'tool', toolType: type }));
    let keepsSavedDock = false;
    if (user && !isAuthBypass && !viewAsBlocksWrite()) {
      const profileRef = doc(db, 'users', user.uid, 'userProfile', 'profile');
      try {
        keepsSavedDock = hasSavedDock(
          (await getDocFromServer(profileRef)).data()
        );
      } catch (err) {
        logError('FirstRunSetup.readProfile', err);
        return false;
      }
      if (!keepsSavedDock && !signal.cancelled) {
        try {
          await setDoc(
            profileRef,
            { dockItems, dockInitialized: true, setupCompleted: true },
            { merge: true }
          );
        } catch (err) {
          logError('FirstRunSetup', err);
        }
      }
    }
    if (signal.cancelled) return true;
    if (!keepsSavedDock) reorderDockItems(dockItems);
    await completeSetup();
    return true;
  });

  useEffect(() => {
    const signal = { cancelled: false };
    let retry: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      if ((await finishSetup(signal)) || signal.cancelled) return;
      retry = setTimeout(() => void run(), PROFILE_RETRY_MS);
    };
    void run();
    return () => {
      signal.cancelled = true;
      clearTimeout(retry);
    };
  }, []);

  return <>{fallback}</>;
};
