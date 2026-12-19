import { doc, getDoc, increment, updateDoc } from 'firebase/firestore';

import { db } from '@/config/firebase';
import { ShortLink } from '@/types';

export const SHORT_LINKS_COLLECTION = 'short_links';

export const resolveShortLink = async (
  code: string
): Promise<ShortLink | null> => {
  const ref = doc(db, SHORT_LINKS_COLLECTION, code);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  return snap.data() as ShortLink;
};

export const recordShortLinkClick = async (code: string): Promise<void> => {
  const ref = doc(db, SHORT_LINKS_COLLECTION, code);
  await updateDoc(ref, {
    clicks: increment(1),
    lastClickedAt: Date.now(),
  });
};
