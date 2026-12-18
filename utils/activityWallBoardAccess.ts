import {
  arrayRemove,
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';

export const closeWallsToBoard = async (
  uid: string,
  boardShareId: string,
  keepActivityIds: ReadonlySet<string>
): Promise<void> => {
  if (isAuthBypass) return;
  const sessions = await getDocs(
    query(
      collection(db, 'activity_wall_sessions'),
      where('teacherUid', '==', uid),
      where('boardAccessAt', '>', 0)
    )
  );
  await Promise.all(
    sessions.docs.map(async (session) => {
      const activityId: unknown = session.data().activityId;
      if (typeof activityId === 'string' && keepActivityIds.has(activityId)) {
        return;
      }
      const accessRef = doc(session.ref, 'boardAccess', 'boards');
      const access = await getDoc(accessRef);
      const ids: unknown = access.data()?.boardShareIds;
      const all: unknown[] = Array.isArray(ids) ? ids : [];
      const listed = all.filter(
        (id): id is string =>
          typeof id === 'string' &&
          (id === boardShareId || id.startsWith(`${boardShareId}/`))
      );
      if (listed.length === 0) return;
      const batch = writeBatch(db);
      batch.update(accessRef, { boardShareIds: arrayRemove(...listed) });
      batch.update(session.ref, {
        boardAccessAt:
          listed.length === all.length ? deleteField() : Date.now(),
      });
      await batch.commit();
    })
  );
};
