import { FieldPath, doc, getDoc, writeBatch } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { PeriodAccess } from '@/types';
import type { UseSetAssignmentTargetsResult } from '@/hooks/useSetAssignmentTargets';
import { rowsKeepingRunWindow } from '@/utils/periodAccess';
import { syncPointerWindows } from '@/utils/pointerWindowSync';
import { QUIZ_SESSIONS_COLLECTION } from '../useQuizSession';
import { QUIZ_ASSIGNMENTS_COLLECTION } from './writers';

/** Clears a quiz-wide close that has passed, so a pass or a reopen for chosen students lets them in; open class rows keep that close. */
export async function liftExpiredQuizClose(
  userId: string,
  assignmentId: string,
  setAssignmentTargets: UseSetAssignmentTargetsResult['setAssignmentTargets'],
  now = Date.now()
): Promise<boolean> {
  const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId);
  const data = (await getDoc(sessionRef)).data();
  const closeAt: unknown = data?.closeAt;
  if (typeof closeAt !== 'number' || closeAt > now) return false;
  const rows = rowsKeepingRunWindow(
    data?.periodAccess as Record<string, PeriodAccess> | undefined,
    { closeAt }
  );
  const pairs = Object.entries(rows).flatMap(([key, patch]) =>
    Object.entries(patch).flatMap(([field, value]) => [
      new FieldPath('periodAccess', key, field),
      value,
    ])
  );
  const batch = writeBatch(db);
  for (const ref of [
    sessionRef,
    doc(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId),
  ])
    batch.update(ref, new FieldPath('closeAt'), null, ...pairs);
  await batch.commit();
  // Each student's own copy of the close goes with it; a later accommodation close stays.
  await syncPointerWindows(
    setAssignmentTargets,
    {
      uid: userId,
      kind: 'quiz',
      assignmentCollection: QUIZ_ASSIGNMENTS_COLLECTION,
      assignmentId,
    },
    { closeAt: null },
    { closeAt: 'expired', futureOpenAt: false }
  );
  return true;
}
