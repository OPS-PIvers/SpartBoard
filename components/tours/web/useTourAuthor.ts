import { useContext, useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { AuthContext } from '@/context/AuthContextValue';
import type { GlobalFeature } from '@/types';
import { logError } from '@/utils/logError';
import { TOUR_AUTHORS_COLLECTION } from './tourAuthors';

export interface TourAuthorState {
  ready: boolean;
  admin: boolean;
  author: boolean;
  passes: (featureId: GlobalFeature) => boolean;
}

const lookups = new Map<string, Promise<boolean>>();

function isOnList(email: string): Promise<boolean> {
  let pending = lookups.get(email);
  if (!pending) {
    pending = getDoc(doc(db, TOUR_AUTHORS_COLLECTION, email)).then(
      (snap) => snap.exists(),
      (err: unknown) => {
        logError('useTourAuthor', err);
        lookups.delete(email);
        return false;
      }
    );
    lookups.set(email, pending);
  }
  return pending;
}

export function useTourAuthor(): TourAuthorState {
  const auth = useContext(AuthContext);
  const email = auth?.user?.email?.toLowerCase() ?? null;
  const admin = auth?.isAdmin ?? null;
  const [listed, setListed] = useState<{
    email: string;
    on: boolean;
  } | null>(null);

  useEffect(() => {
    if (!email || admin !== false) return;
    let cancelled = false;
    void isOnList(email).then((on) => {
      if (!cancelled) setListed({ email, on });
    });
    return () => {
      cancelled = true;
    };
  }, [email, admin]);

  const known = listed?.email === email ? listed : null;
  const isAdmin = admin === true;
  const onList = known?.on === true;
  const ready =
    !!auth &&
    !auth.loading &&
    (!email || isAdmin || (admin === false && known !== null));
  return {
    ready,
    admin: isAdmin,
    author: isAdmin || onList,
    passes: (featureId) => {
      if (!auth) return false;
      if (isAdmin) return auth.canAccessFeature(featureId);
      if (!onList) return false;
      const saved = auth.globalPermissions.find(
        (p) => p.featureId === featureId
      );
      return saved ? saved.enabled : true;
    },
  };
}
