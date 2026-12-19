import {
  documentId,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';

export const FIRESTORE_PAGE_SIZE = 500;

export async function readAllDocsPaged(
  coll: Query<DocumentData>,
  pageSize: number = FIRESTORE_PAGE_SIZE
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  if (!(pageSize >= 1)) {
    throw new RangeError(`pageSize must be >= 1 (received ${pageSize})`);
  }
  const docs: QueryDocumentSnapshot<DocumentData>[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  for (;;) {
    const pageQuery: Query<DocumentData> = cursor
      ? query(coll, orderBy(documentId()), startAfter(cursor), limit(pageSize))
      : query(coll, orderBy(documentId()), limit(pageSize));
    const pageSnap = await getDocs(pageQuery);
    docs.push(...pageSnap.docs);
    if (pageSnap.docs.length < pageSize) break;
    cursor = pageSnap.docs[pageSnap.docs.length - 1];
  }
  return docs;
}
