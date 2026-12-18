import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';

const FIRESTORE_BATCH_LIMIT = 450;

interface Options {
  db: Firestore;
  uid: string;
  dashboardId: string;
  widgetId: string;
  pageId: string;
}

export const deleteDrawingPageSubcollection = async ({
  db,
  uid,
  dashboardId,
  widgetId,
  pageId,
}: Options): Promise<void> => {
  const objectsCol = collection(
    db,
    'users',
    uid,
    'dashboards',
    dashboardId,
    'drawings',
    widgetId,
    'pages',
    pageId,
    'objects'
  );

  const snapshot = await getDocs(objectsCol);
  const ids = snapshot.docs.map((d) => d.id);

  for (let i = 0; i < ids.length; i += FIRESTORE_BATCH_LIMIT) {
    const batch = writeBatch(db);
    const slice = ids.slice(i, i + FIRESTORE_BATCH_LIMIT);
    for (const id of slice) {
      batch.delete(doc(objectsCol, id));
    }
    await batch.commit();
  }

  await deleteDoc(
    doc(
      db,
      'users',
      uid,
      'dashboards',
      dashboardId,
      'drawings',
      widgetId,
      'pages',
      pageId
    )
  );
};
