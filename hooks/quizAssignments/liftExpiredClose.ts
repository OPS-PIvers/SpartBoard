import { doc, getDoc, writeBatch } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { UseSetAssignmentTargetsResult } from '@/hooks/useSetAssignmentTargets';
import { syncPointerWindows } from '@/utils/pointerWindowSync';
import { QUIZ_SESSIONS_COLLECTION } from '../useQuizSession';
import { QUIZ_ASSIGNMENTS_COLLECTION } from './writers';

/** Clears a quiz-wide close that has passed, so a pass or a reopen for chosen students lets them in; class rows still hold everyone else. */
export async function liftExpiredQuizClose(
  userId: string,
  assignmentId: string,
  setAssignmentTargets: UseSetAssignmentTargetsResult['setAssignmentTargets'],
  now = Date.now()
): Promise<boolean> {
  const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId);
  const closeAt: unknown = (await getDoc(sessionRef)).data()?.closeAt;
  if (typeof closeAt !== 'number' || closeAt > now) return false;
  const batch = writeBatch(db);
  batch.update(sessionRef, { closeAt: null });
  batch.update(
    doc(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId),
    { closeAt: null }
  );
  await batch.commit();
  // Each student's own copy of the close goes with it.
  await syncPointerWindows(
    setAssignmentTargets,
    {
      uid: userId,
      kind: 'quiz',
      assignmentCollection: QUIZ_ASSIGNMENTS_COLLECTION,
      assignmentId,
    },
    { closeAt: null },
    { closeAt: 'all', futureOpenAt: false }
  );
  return true;
}
