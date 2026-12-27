import { collection, getDocs } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { FIREBASE_APP_ID } from '@/config/firebaseAppId';
import type { CatalystRoutine, CatalystSet } from '@/types';

export const emptyCatalystSets = (): CatalystSet[] =>
  [1, 2, 3, 4].map((n) => ({
    id: `set-${n}`,
    title: `Set ${n}`,
    routines: [],
    createdAt: Date.now(),
  }));

export const loadInitialCatalystSets = async (): Promise<CatalystSet[]> => {
  const sets = emptyCatalystSets();
  try {
    const snapshot = await getDocs(
      collection(
        db,
        'artifacts',
        FIREBASE_APP_ID,
        'public',
        'data',
        'catalystRoutines'
      )
    );
    const routines: CatalystRoutine[] = [];
    snapshot.forEach((doc) => {
      routines.push({ ...doc.data(), id: doc.id } as CatalystRoutine);
    });
    routines.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
    if (routines.length > 0) {
      sets[0].title = 'Legacy Routines';
      sets[0].routines = routines;
    }
  } catch (err) {
    console.error('Failed to fetch legacy catalyst routines:', err);
  }
  return sets;
};
