import {
  collection,
  doc,
  getDocsFromServer,
  query,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import type { Dashboard, DrawingConfig } from '@/types';
import { drawingSourceFor } from '@/utils/drawingSourceFor';
import { isPermissionDenied } from '@/utils/firestoreErrors';
import { logError } from '@/utils/logError';

const FIRESTORE_BATCH_LIMIT = 450;

export const keepOwnDrawings = async (
  db: Firestore,
  uid: string,
  board: Dashboard
): Promise<void> => {
  const { collaborates, ownerUid, ownerDashboardId } = drawingSourceFor(
    board,
    true
  );
  if (!collaborates || !ownerUid || !ownerDashboardId) return;
  for (const widget of board.widgets) {
    if (widget.type !== 'drawing') continue;
    const config = widget.config as DrawingConfig;
    if (!config.subcollectionMigrated) continue;
    for (const page of config.pages ?? []) {
      const objectsOf = (owner: string, dashboardId: string) =>
        collection(
          db,
          'users',
          owner,
          'dashboards',
          dashboardId,
          'drawings',
          widget.id,
          'pages',
          page.id,
          'objects'
        );
      let drawn;
      try {
        drawn = await getDocsFromServer(
          query(
            objectsOf(ownerUid, ownerDashboardId),
            where('authorUid', '==', uid)
          )
        );
      } catch (err) {
        if (!isPermissionDenied(err)) throw err;
        logError('keepOwnDrawings', err, { dashboardId: board.id });
        return;
      }
      const own = objectsOf(uid, board.id);
      for (let i = 0; i < drawn.docs.length; i += FIRESTORE_BATCH_LIMIT) {
        const batch = writeBatch(db);
        for (const d of drawn.docs.slice(i, i + FIRESTORE_BATCH_LIMIT)) {
          const { authorUid: _authorUid, ...object } = d.data();
          batch.set(doc(own, d.id), { ...object, id: d.id });
        }
        await batch.commit();
      }
    }
  }
};
