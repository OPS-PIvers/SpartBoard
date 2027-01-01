import * as admin from './firebaseAdmin';
import {
  hasStudentTimesDoc,
  readsStudentTimeDocs,
  STUDENT_TIMES_COLLECTION,
  studentTimeDocWrite,
  withStudentTimeDocs,
  type StudentTimeDocs,
  type StudentTimePatches,
} from './shared/studentTimeDocs';

type Ref = admin.firestore.DocumentReference;
type Writer =
  | Pick<admin.firestore.Transaction, 'set'>
  | Pick<admin.firestore.WriteBatch, 'set'>;

export async function withQuizStudentTimes<T extends object>(
  sessionRef: Ref,
  session: T,
  tx?: admin.firestore.Transaction,
  uid?: unknown
): Promise<T> {
  if (!readsStudentTimeDocs(session)) return session;
  const all = sessionRef.collection(STUDENT_TIMES_COLLECTION);
  if (typeof uid === 'string') {
    if (!hasStudentTimesDoc(uid)) return session;
    const one = await (tx ? tx.get(all.doc(uid)) : all.doc(uid).get());
    return withStudentTimeDocs(session, { [uid]: one.data() });
  }
  const snap = await (tx ? tx.get(all) : all.get());
  const docs: StudentTimeDocs = Object.fromEntries(
    snap.docs.map((d) => [d.id, d.data()])
  );
  return withStudentTimeDocs(session, docs);
}

export function setStudentTimeDocs(
  writer: Writer,
  sessionRef: Ref,
  patches: StudentTimePatches
): void {
  for (const [uid, patch] of Object.entries(patches)) {
    if (!hasStudentTimesDoc(uid)) continue;
    const { data, fields } = studentTimeDocWrite(uid, patch);
    if (fields.length === 0) continue;
    (writer as Pick<admin.firestore.WriteBatch, 'set'>).set(
      sessionRef.collection(STUDENT_TIMES_COLLECTION).doc(uid),
      data,
      {
        mergeFields: fields.map((f) => new admin.firestore.FieldPath(...f)),
      }
    );
  }
}
