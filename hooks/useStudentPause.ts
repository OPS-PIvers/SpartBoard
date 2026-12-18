import { useCallback } from 'react';
import { deleteField, doc, FieldPath, updateDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useDashboard } from '@/context/useDashboard';
import type { PeriodAccessSessionFields } from '@/types';
import { getServerNow } from '@/utils/serverTime';
import { logError } from '@/utils/logError';
import { hasPeriodAccess, studentCanEnter } from '@/utils/periodAccess';
import { resumePassUntil } from '@/utils/perClassConversion';
import type { PeriodAccessPatch } from '@/hooks/usePeriodAccess';

export const isPausedAlone = (
  session: { pausedStudents?: Record<string, number> } | null | undefined,
  uid: string | null | undefined
): boolean => !!uid && typeof session?.pausedStudents?.[uid] === 'number';

interface StudentPauseOptions {
  sessionCollection: string;
  session: (PeriodAccessSessionFields & { id: string }) | null | undefined;
  commit?: (patch: PeriodAccessPatch) => Promise<unknown>;
  letIn?: (uid: string, untilMs: number) => Promise<unknown>;
  logTag: string;
}

export function useStudentPause({
  sessionCollection,
  session,
  commit,
  letIn,
  logTag,
}: StudentPauseOptions): (
  uid: string,
  paused: boolean,
  classId?: string | null
) => Promise<void> {
  const { addToast } = useDashboard();
  return useCallback(
    async (uid: string, paused: boolean, classId?: string | null) => {
      try {
        if (!session) throw new Error('No session to pause');
        const at = paused ? getServerNow() : null;
        if (commit) await commit({ pausedStudents: { [uid]: at } });
        else
          await updateDoc(
            doc(db, sessionCollection, session.id),
            new FieldPath('pausedStudents', uid),
            at ?? deleteField()
          );
      } catch (err) {
        logError(`${logTag}.pauseStudent`, err);
        addToast(
          paused
            ? 'Could not pause the student. Try again.'
            : 'Could not resume the student. Try again.',
          'error'
        );
        return;
      }
      const now = getServerNow();
      if (
        paused ||
        !letIn ||
        !classId ||
        !hasPeriodAccess(session) ||
        studentCanEnter(session, [classId], uid, now)
      )
        return;
      try {
        await letIn(uid, resumePassUntil(now));
      } catch (err) {
        logError(`${logTag}.resumeLetIn`, err);
        addToast('Could not update the period. Try again.', 'error');
      }
    },
    [sessionCollection, session, commit, letIn, logTag, addToast]
  );
}
