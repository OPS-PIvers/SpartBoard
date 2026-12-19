import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '@/config/firebase';

export interface ResolvedFirebaseUser {
  user: User | null;
  resolved: boolean;
}

export function useResolvedFirebaseUser(): ResolvedFirebaseUser {
  const [state, setState] = useState<ResolvedFirebaseUser>({
    user: null,
    resolved: false,
  });

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (next) => {
      setState({ user: next, resolved: true });
    });
    return unsubscribe;
  }, []);

  return state;
}
