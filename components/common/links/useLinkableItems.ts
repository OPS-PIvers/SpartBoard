import { useEffect, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { logError } from '@/utils/logError';
import type { WidgetType } from '@/types';
import { LINKABLE_LIBRARIES } from './linkTargets';

export interface LinkableItem {
  id: string;
  title: string;
}

/** Test and harness hosts pass their own items instead of reading Firestore. */
export type LinkableItemsSource = (
  uid: string,
  type: WidgetType
) => Promise<LinkableItem[]>;

// Sign-in bypass (local checks only) has no Firestore, so it lists sample titles.
const BYPASS_ITEMS: LinkableItem[] = [
  { id: 'sample-1', title: 'Fractions warm-up' },
  { id: 'sample-2', title: 'Unit 3 review' },
  { id: 'sample-3', title: 'Weekly vocabulary' },
];

export const readLinkableItems: LinkableItemsSource = async (uid, type) => {
  const ref = LINKABLE_LIBRARIES[type];
  if (!ref) return [];
  if (isAuthBypass) return BYPASS_ITEMS;
  const snap = await getDocs(collection(db, 'users', uid, ref.collection));
  return snap.docs
    .map((d) => {
      const title: unknown = d.data().title;
      return {
        id: d.id,
        title: typeof title === 'string' && title.trim() ? title : 'Untitled',
      };
    })
    .sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })
    );
};

/** The teacher's library items for one widget, read once while the link dialog shows it. */
export function useLinkableItems(
  uid: string | undefined,
  type: WidgetType | null,
  source: LinkableItemsSource = readLinkableItems
): { items: LinkableItem[]; loading: boolean; failed: boolean } {
  const key = uid && type && LINKABLE_LIBRARIES[type] ? `${uid}/${type}` : null;
  const [state, setState] = useState<{
    key: string | null;
    items: LinkableItem[];
    failed: boolean;
  }>({ key: null, items: [], failed: false });

  useEffect(() => {
    if (!key || !uid || !type) return undefined;
    let live = true;
    source(uid, type)
      .then((items) => {
        if (live) setState({ key, items, failed: false });
      })
      .catch((err: unknown) => {
        logError('useLinkableItems', err, { type });
        if (live) setState({ key, items: [], failed: true });
      });
    return () => {
      live = false;
    };
  }, [key, uid, type, source]);

  if (!key) return { items: [], loading: false, failed: false };
  if (state.key !== key) return { items: [], loading: true, failed: false };
  return { items: state.items, loading: false, failed: state.failed };
}
