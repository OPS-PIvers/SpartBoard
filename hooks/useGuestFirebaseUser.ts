import { useEffect, useRef } from 'react';
import { signInAnonymously } from 'firebase/auth';
import { auth } from '@/config/firebase';
import { dropPinLogin } from '@/utils/pinLoginScope';
import {
  useResolvedFirebaseUser,
  type ResolvedFirebaseUser,
} from '@/hooks/useResolvedFirebaseUser';

export function useGuestFirebaseUser(label: string): ResolvedFirebaseUser {
  const resolvedUser = useResolvedFirebaseUser();
  const { user, resolved } = resolvedUser;
  const openChecked = useRef(false);
  useEffect(() => {
    if (!resolved) return;
    const atOpen = !openChecked.current;
    openChecked.current = true;
    if (user && !atOpen) return;
    void (user ? dropPinLogin(auth) : signInAnonymously(auth)).catch((err) => {
      console.error(`[${label}] Guest sign-in failed:`, err);
    });
  }, [resolved, user, label]);
  return resolvedUser;
}
