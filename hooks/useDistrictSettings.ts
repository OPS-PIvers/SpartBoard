import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  DISTRICT_SETTINGS_COLLECTION,
  DISTRICT_SETTINGS_DOC,
  NO_DISTRICT_OFF_LISTS,
  offListsFromDoc,
  type DistrictOffLists,
} from '@/config/districtSettings';

export function useDistrictSettings(
  orgId: string | null
): DistrictOffLists | null | undefined {
  const [loaded, setLoaded] = useState<{
    orgId: string;
    lists: DistrictOffLists;
  } | null>(null);

  useEffect(() => {
    if (!orgId) return;
    const watchId = orgId;
    return onSnapshot(
      doc(
        db,
        'organizations',
        watchId,
        DISTRICT_SETTINGS_COLLECTION,
        DISTRICT_SETTINGS_DOC
      ),
      (snap) =>
        setLoaded({
          orgId: watchId,
          lists: snap.exists()
            ? offListsFromDoc(snap.data())
            : NO_DISTRICT_OFF_LISTS,
        }),
      (error) => {
        console.error('[useDistrictSettings] read failed', error);
        setLoaded({ orgId: watchId, lists: NO_DISTRICT_OFF_LISTS });
      }
    );
  }, [orgId]);

  if (orgId === null) return null;
  return loaded?.orgId === orgId ? loaded.lists : undefined;
}
