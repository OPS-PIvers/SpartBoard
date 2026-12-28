import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { logError } from '@/utils/logError';

export const VERSIONS_SUBCOLLECTION = 'versions';
export const VERSION_HISTORY_LIMIT = 10;

const versionsRef = (collectionName: string, groupId: string) =>
  collection(db, collectionName, groupId, VERSIONS_SUBCOLLECTION);

async function pruneVersions(
  collectionName: string,
  groupId: string
): Promise<void> {
  const snap = await getDocs(
    query(versionsRef(collectionName, groupId), orderBy('version', 'asc'))
  );
  const overflow = snap.docs.length - VERSION_HISTORY_LIMIT;
  if (overflow <= 0) return;
  await Promise.all(snap.docs.slice(0, overflow).map((d) => deleteDoc(d.ref)));
}

export async function writeSyncedGroupVersion<T extends { version: number }>(
  collectionName: string,
  logTag: string,
  groupId: string,
  snapshot: T
): Promise<void> {
  try {
    await setDoc(
      doc(
        db,
        collectionName,
        groupId,
        VERSIONS_SUBCOLLECTION,
        String(snapshot.version)
      ),
      snapshot
    );
    await pruneVersions(collectionName, groupId);
  } catch (err) {
    logError(`${logTag}.writeVersionSnapshot`, err, { groupId });
  }
}

export async function listSyncedGroupVersions<T>(
  collectionName: string,
  groupId: string
): Promise<T[]> {
  const snap = await getDocs(
    query(versionsRef(collectionName, groupId), orderBy('version', 'desc'))
  );
  return snap.docs.map((d) => d.data() as T);
}
