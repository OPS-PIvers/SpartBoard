import React, { useEffect, useEffectEvent } from 'react';
import {
  doc,
  getDocFromServer,
  setDoc,
  type DocumentData,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { DEFAULT_DOCK_TYPES } from '@/config/defaultDock';
import { useAuth } from '@/context/useAuth';
import { useToolVisibility } from '@/context/useToolVisibility';
import type { DockItem } from '@/types';
import { logError } from '@/utils/logError';
import { viewAsBlocksWrite } from '@/utils/viewAsTab';

const hasSavedDock = (profile: DocumentData | undefined): boolean =>
  profile?.dockInitialized !== false &&
  (profile?.dockInitialized === true ||
    (Array.isArray(profile?.dockItems) && profile.dockItems.length > 0));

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
        keepsSavedDock = true;
        logError('FirstRunSetup.readProfile', err);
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
    if (signal.cancelled) return;
    if (!keepsSavedDock) reorderDockItems(dockItems);
    await completeSetup();
  });

  useEffect(() => {
    const signal = { cancelled: false };
    void finishSetup(signal);
    return () => {
      signal.cancelled = true;
    };
  }, []);

  return <>{fallback}</>;
};
