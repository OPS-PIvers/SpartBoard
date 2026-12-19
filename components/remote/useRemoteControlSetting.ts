import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';

export const useRemoteControlSetting = (): boolean => {
  const { user, remoteControlEnabled } = useAuth();
  const uid = user?.uid ?? null;
  const [live, setLive] = useState<{ uid: string; value: boolean } | null>(
    null
  );

  useEffect(() => {
    if (isAuthBypass || !uid) return;
    return onSnapshot(
      doc(db, 'users', uid, 'userProfile', 'profile'),
      (snap) => {
        const data: Record<string, unknown> | undefined = snap.data();
        const value = data?.remoteControlEnabled;
        setLive({ uid, value: typeof value === 'boolean' ? value : true });
      },
      (err: unknown) => {
        console.error(
          '[useRemoteControlSetting] profile listener failed:',
          err
        );
      }
    );
  }, [uid]);

  return live && live.uid === uid ? live.value : remoteControlEnabled;
};
