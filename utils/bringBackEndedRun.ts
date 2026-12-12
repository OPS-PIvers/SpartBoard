import { doc, updateDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { QuizAssignment } from '@/types';
import type { QuizLifecycle } from '@/hooks/useQuizClassActions';
import { logError } from '@/utils/logError';

/** Brings an ended run back for scheduled students; returns how to end it again, marks restored. */
export async function bringBackEndedRun(
  a: QuizAssignment,
  lifecycle: QuizLifecycle
): Promise<() => Promise<void>> {
  const { doneAt, closedAt } = a;
  const end = async () => {
    await lifecycle.deactivateAssignment(a.id);
    await updateDoc(doc(db, 'users', a.teacherUid, 'quiz_assignments', a.id), {
      doneAt: doneAt ?? null,
      closedAt: closedAt ?? null,
    });
  };
  await lifecycle.reopenAssignment(a.id);
  try {
    await lifecycle.resumeAssignment(a.id);
  } catch (err) {
    await end().catch((e: unknown) => logError('QuizAssignedTab.reEnd', e));
    throw err;
  }
  return end;
}
