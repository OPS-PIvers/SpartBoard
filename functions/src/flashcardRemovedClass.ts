import * as logger from 'firebase-functions/logger';
import type * as admin from './firebaseAdmin';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
  STUDENT_PSEUDONYM_HMAC_SECRET,
} from './secrets';
import { parseSubmittedFlashcardCheck } from './plcFlashcardAggregate';
import {
  sessionClassPredicate,
  type SessionClassTargets,
} from './sessionClassFilter';
import { asRecord, asString, nonEmptyStringsIn } from './utils/guards';

type Firestore = admin.firestore.Firestore;

export const CLASS_LIST_SECRETS = [
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
  STUDENT_PSEUDONYM_HMAC_SECRET,
];

interface ProgressDoc {
  id: string;
  data: () => Record<string, unknown>;
}

function remainingClassIds(session: SessionClassTargets): string[] {
  const removed = new Set(
    nonEmptyStringsIn(asRecord(session.removedClasses).classIds)
  );
  const listed = nonEmptyStringsIn(session.classIds);
  const legacy = asString(session.classId);
  return [
    ...new Set([
      ...(listed.length > 0 ? listed : legacy ? [legacy] : []),
      ...Object.keys(asRecord(session.periodAccess)),
    ]),
  ].filter((id) => !removed.has(id));
}

async function enrolledUids(
  db: Firestore,
  teacherUid: string,
  classId: string
): Promise<ReadonlySet<string>> {
  try {
    const { sessionRowDeps } = await import('./gradebook/gradeSessionRow');
    return (await sessionRowDeps(db).enrollment(teacherUid, classId)).uids;
  } catch (err) {
    logger.warn('recomputePlcAssessments: class list not read', {
      classId,
      error: err instanceof Error ? err.message : String(err),
    });
    return new Set();
  }
}

export async function flashcardProgressInPlay(
  db: Firestore,
  session: SessionClassTargets & { teacherUid?: unknown },
  docs: readonly ProgressDoc[]
): Promise<Record<string, unknown>[]> {
  const keepClass = sessionClassPredicate(session);
  const kept: Record<string, unknown>[] = [];
  const dropped: ProgressDoc[] = [];
  for (const doc of docs) {
    const data = doc.data();
    if (keepClass(data)) kept.push(data);
    else if (parseSubmittedFlashcardCheck(data)) dropped.push(doc);
  }
  if (dropped.length === 0) return kept;
  const teacherUid = asString(session.teacherUid);
  const classes = await Promise.all(
    remainingClassIds(session).map(async (classId) => ({
      classId,
      uids: await enrolledUids(db, teacherUid, classId),
    }))
  );
  for (const doc of dropped) {
    const other = classes.find(({ uids }) => uids.has(doc.id));
    if (other) kept.push({ ...doc.data(), classId: other.classId });
  }
  return kept;
}
