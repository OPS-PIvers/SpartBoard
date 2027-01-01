import {
  collection,
  doc,
  getDocsFromServer,
  query,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore';
import type { Dashboard, DrawingConfig } from '@/types';
import { drawingSourceFor } from '@/utils/drawingSourceFor';
import { isPermissionDenied } from '@/utils/firestoreErrors';
import { logError } from '@/utils/logError';

const BATCH_MAX_OBJECTS = 450;
const BATCH_MAX_BYTES = 4 * 1024 * 1024;

const inBatches = (
  objects: readonly DocumentData[]
): readonly DocumentData[][] => {
  const encoder = new TextEncoder();
  const batches: DocumentData[][] = [];
  let bytes = 0;
  for (const object of objects) {
    const size = encoder.encode(JSON.stringify(object)).length;
    const current = batches.at(-1);
    if (
      current &&
      current.length < BATCH_MAX_OBJECTS &&
      bytes + size <= BATCH_MAX_BYTES
    ) {
      current.push(object);
      bytes += size;
    } else {
      batches.push([object]);
      bytes = size;
    }
  }
  return batches;
};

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
      const kept = drawn.docs.map((d) => {
        const { authorUid: _authorUid, ...object } = d.data();
        return { ...object, id: d.id };
      });
      for (const objects of inBatches(kept)) {
        const batch = writeBatch(db);
        for (const object of objects) {
          batch.set(doc(own, object.id as string), object);
        }
        await batch.commit();
      }
    }
  }
};
