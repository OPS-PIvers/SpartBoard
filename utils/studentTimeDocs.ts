import {
  collection,
  doc,
  FieldPath,
  deleteDoc,
  getDocs,
  updateDoc,
  writeBatch,
  type DocumentReference,
  type Transaction,
  type WriteBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { QUIZ_SESSIONS_COLLECTION } from '@/hooks/quizSession/collections';
import {
  hasStudentTimesDoc,
  readsStudentTimeDocs,
  STUDENT_TIME_FIELDS,
  STUDENT_TIMES_COLLECTION,
  studentTimeDocWrite,
  withStudentTimeDocs,
  type StudentTimeDocs,
  type StudentTimePatch,
  type StudentTimePatches,
} from '@/functions/src/shared/studentTimeDocs';

type Writer = Pick<WriteBatch, 'set'> | Pick<Transaction, 'set'>;

export const studentTimesCollection = (sessionRef: DocumentReference) =>
  collection(sessionRef, STUDENT_TIMES_COLLECTION);

export const studentTimesRef = (
  sessionRef: DocumentReference,
  uid: string
): DocumentReference => doc(sessionRef, STUDENT_TIMES_COLLECTION, uid);

export function setStudentTimeDocs(
  writer: Writer,
  sessionRef: DocumentReference,
  patches: StudentTimePatches
): void {
  for (const [uid, patch] of Object.entries(patches)) {
    if (!hasStudentTimesDoc(uid)) continue;
    const { data, fields } = studentTimeDocWrite(uid, patch);
    if (fields.length === 0) continue;
    (writer as Pick<WriteBatch, 'set'>).set(
      studentTimesRef(sessionRef, uid),
      data,
      { mergeFields: fields.map((f) => new FieldPath(...f)) }
    );
  }
}

export async function updateStudentPass(
  sessionRef: DocumentReference,
  sessionCollection: string,
  uid: string,
  patch: StudentTimePatch
): Promise<void> {
  const fields = STUDENT_TIME_FIELDS.flatMap((field) =>
    field in patch ? [new FieldPath(field, uid), patch[field]] : []
  );
  const [first, value, ...rest] = fields as [FieldPath, unknown, ...unknown[]];
  if (sessionCollection !== QUIZ_SESSIONS_COLLECTION) {
    await updateDoc(sessionRef, first, value, ...rest);
    return;
  }
  const batch = writeBatch(db);
  batch.update(sessionRef, first, value, ...rest);
  setStudentTimeDocs(batch, sessionRef, { [uid]: patch });
  await batch.commit();
}

export async function deleteStudentTimes(
  sessionRef: DocumentReference
): Promise<void> {
  const snap = await getDocs(studentTimesCollection(sessionRef));
  await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
}

export async function withAllStudentTimes<T extends object | undefined>(
  sessionRef: DocumentReference,
  session: T
): Promise<T> {
  if (!session || !readsStudentTimeDocs(session)) return session;
  const snap = await getDocs(studentTimesCollection(sessionRef));
  const docs: StudentTimeDocs = Object.fromEntries(
    snap.docs.map((d) => [d.id, d.data()])
  );
  return withStudentTimeDocs(session, docs);
}

export async function withStudentTimesIn<T extends object>(
  tx: Pick<Transaction, 'get'>,
  sessionRef: DocumentReference,
  session: T,
  uid: string
): Promise<T> {
  if (!readsStudentTimeDocs(session) || !hasStudentTimesDoc(uid))
    return session;
  const snap = await tx.get(studentTimesRef(sessionRef, uid));
  return withStudentTimeDocs(session, { [uid]: snap.data() });
}
