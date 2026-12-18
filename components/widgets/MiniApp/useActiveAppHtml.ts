import { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { MiniAppItem } from '@/types';
import { logError } from '@/utils/logError';

type Fetched = { key: string; html: string };

/** A slim `activeApp` (an id, no html and no Drive file) gets its html from the owner's library, read once. */
export function useActiveAppHtml(
  activeApp: MiniAppItem | null,
  uid: string | undefined
): { app: MiniAppItem | null; loading: boolean } {
  const id = activeApp?.id;
  const slim = !!activeApp && !!id && !activeApp.html && !activeApp.htmlFile;
  const key = slim && uid ? `${uid}/${id}` : null;
  const [fetched, setFetched] = useState<Fetched | null>(null);

  useEffect(() => {
    if (!key || !uid || !id) return;
    let live = true;
    getDoc(doc(db, 'users', uid, 'miniapps', id)).then(
      (snap) => {
        const data = snap.exists() ? (snap.data() as Partial<MiniAppItem>) : {};
        if (live) setFetched({ key, html: data.html ?? '' });
      },
      (err) => {
        logError('useActiveAppHtml', err);
        if (live) setFetched({ key, html: '' });
      }
    );
    return () => {
      live = false;
    };
  }, [key, uid, id]);

  if (!key || !activeApp) return { app: activeApp, loading: false };
  if (fetched?.key !== key) return { app: activeApp, loading: true };
  return { app: { ...activeApp, html: fetched.html }, loading: false };
}
