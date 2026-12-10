// Saves the Modified version level on a quiz response when the student starts, so a later group change never rewrites what they saw.
import type { Firestore } from 'firebase-admin/firestore';
import { modificationLevelOf } from './quizModificationLevels.gen';

type Doc = Record<string, unknown>;

const isRecord = (v: unknown): v is Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Stamps `modificationLevel` (0, 1 or 2) once, from the teacher's override for this student. Returns the doc as stamped. */
export async function stampModificationLevel(
  db: Firestore,
  sessionId: string,
  docId: string,
  after: Doc | undefined
): Promise<Doc | undefined> {
  if (!after || after.modificationLevel !== undefined) return after;
  // A lobby join isn't a start: the teacher may still set the student's group.
  const answered = Array.isArray(after.answers) && after.answers.length > 0;
  if (after.status === 'joined' && !answered) return after;
  const studentUid = after.studentUid;
  if (typeof studentUid !== 'string' || !studentUid) return after;
  const sessionRef = db.collection('quiz_sessions').doc(sessionId);
  const session = (await sessionRef.get()).data();
  const teacherUid: unknown = session?.teacherUid;
  if (typeof teacherUid !== 'string' || !teacherUid) return after;
  const assignmentId =
    typeof session?.assignmentId === 'string' && session.assignmentId
      ? session.assignmentId
      : sessionId;
  const assignment = (
    await db
      .collection('users')
      .doc(teacherUid)
      .collection('quiz_assignments')
      .doc(assignmentId)
      .get()
  ).data();
  const overrides: unknown = assignment?.overridesByStudentUid;
  const override = isRecord(overrides) ? overrides[studentUid] : undefined;
  const level = modificationLevelOf(isRecord(override) ? override : undefined);
  const ref = sessionRef.collection('responses').doc(docId);
  const stamped = await db.runTransaction(async (tx) => {
    const fresh = (await tx.get(ref)).data();
    if (!fresh || fresh.modificationLevel !== undefined) return false;
    tx.update(ref, { modificationLevel: level });
    return true;
  });
  return stamped ? { ...after, modificationLevel: level } : after;
}
