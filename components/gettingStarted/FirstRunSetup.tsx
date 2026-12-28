import React, { useEffect, useEffectEvent } from 'react';
import { doc, getDocFromServer, setDoc } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { DEFAULT_DOCK_TYPES } from '@/config/defaultDock';
import { useAuth } from '@/context/useAuth';
import { useToolVisibility } from '@/context/useToolVisibility';
import type { DockItem } from '@/types';
import { logError } from '@/utils/logError';
import {
  hasSavedDock,
  isProfileUnavailable,
  profileRetryDelayMs,
} from '@/utils/savedDock';
import { viewAsBlocksWrite } from '@/utils/viewAsTab';

const PROFILE_ONLINE_ATTEMPTS = 5;

interface SetupRun {
  cancelled: boolean;
  failures: number;
  onlineFailures: number;
}

export const FirstRunSetup: React.FC<{ fallback: React.ReactNode }> = ({
  fallback,
}) => {
  const { user, canAccessWidget, completeSetup } = useAuth();
  const {
    dockItems: currentDock,
    reorderDockItems,
    applySavedDock,
  } = useToolVisibility();

  const finishSetup = useEffectEvent(async (setup: SetupRun) => {
    const defaultDock: DockItem[] = DEFAULT_DOCK_TYPES.filter((type) =>
      canAccessWidget(type)
    ).map((type) => ({ type: 'tool', toolType: type }));
    let keepsSavedDock = false;
    let savedDock: DockItem[] = [];
    let profileUnreadable = false;
    if (user && !isAuthBypass && !viewAsBlocksWrite()) {
      const profileRef = doc(db, 'users', user.uid, 'userProfile', 'profile');
      try {
        const profile = (await getDocFromServer(profileRef)).data();
        keepsSavedDock = hasSavedDock(profile);
        if (keepsSavedDock && Array.isArray(profile?.dockItems))
          savedDock = profile.dockItems as DockItem[];
      } catch (err) {
        logError('FirstRunSetup.readProfile', err);
        setup.failures += 1;
        if (navigator.onLine) {
          setup.onlineFailures += 1;
          profileUnreadable =
            !isProfileUnavailable(err) ||
            setup.onlineFailures >= PROFILE_ONLINE_ATTEMPTS;
        }
        if (!profileUnreadable) return false;
      }
      if (!keepsSavedDock && !profileUnreadable && !setup.cancelled) {
        try {
          await setDoc(
            profileRef,
            {
              dockItems: defaultDock,
              dockInitialized: true,
              setupCompleted: true,
            },
            { merge: true }
          );
        } catch (err) {
          logError('FirstRunSetup', err);
        }
      }
    }
    if (setup.cancelled) return true;
    const dockAlreadyLoaded = profileUnreadable && currentDock.length > 0;
    if (savedDock.length > 0) applySavedDock(savedDock);
    else if (!keepsSavedDock && !dockAlreadyLoaded)
      reorderDockItems(defaultDock);
    await completeSetup();
    return true;
  });

  useEffect(() => {
    const setup: SetupRun = {
      cancelled: false,
      failures: 0,
      onlineFailures: 0,
    };
    let retry: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      if ((await finishSetup(setup)) || setup.cancelled) return;
      retry = setTimeout(() => void run(), profileRetryDelayMs(setup.failures));
    };
    void run();
    return () => {
      setup.cancelled = true;
      clearTimeout(retry);
    };
  }, []);

  return <>{fallback}</>;
};
