import type * as admin from './firebaseAdmin';

export async function quizJoinCodeOwner(
  db: admin.firestore.Firestore,
  normCode: string
): Promise<string | null> {
  if (!normCode) return null;
  const snap = await db.collection('quiz_join_codes').doc(normCode).get();
  const owner: unknown = snap.exists ? snap.data()?.teacherUid : null;
  return typeof owner === 'string' && owner ? owner : null;
}
