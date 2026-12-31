import { useCallback } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useDashboard } from '@/context/useDashboard';
import { useDialog } from '@/context/useDialog';
import type { MiniAppSession } from '@/types';
import { logError } from '@/utils/logError';
import { deleteMiniAppAttempt } from '@/utils/miniAppResults';
import {
  ATTEMPT_NOT_SAVED,
  attemptLabel,
  deleteAttemptDialog,
  deleteAttemptError,
  deleteAttemptMessage,
} from '@/components/widgets/QuizWidget/components/monitor/deleteAttemptMenu';

async function savedAttemptNumbers(
  sessionId: string,
  responseKey: string
): Promise<number[]> {
  const snap = await getDocs(
    collection(
      db,
      'mini_app_sessions',
      sessionId,
      'submissions',
      responseKey,
      'attempts'
    )
  );
  return snap.docs.map((d) => Number(d.id));
}

export function useDeleteMiniAppAttempt(
  session: Pick<MiniAppSession, 'id' | 'attemptLimit'>
) {
  const { addToast } = useDashboard();
  const { showConfirm } = useDialog();
  const { id: sessionId, attemptLimit } = session;
  return useCallback(
    async (responseKey: string, attempt: number, attempts: number) => {
      try {
        const saved = await savedAttemptNumbers(sessionId, responseKey);
        const earlier = saved.filter((n) => n < attempt);
        const latest = attempt === attempts;
        if (!saved.includes(attempt) || (latest && earlier.length === 0)) {
          addToast(ATTEMPT_NOT_SAVED, 'error');
          return;
        }
        const ok = await showConfirm(
          deleteAttemptMessage({
            attempt,
            backTo: latest ? Math.max(...earlier) : null,
            limited: typeof attemptLimit === 'number' && attemptLimit > 0,
          }),
          deleteAttemptDialog(attempt)
        );
        if (!ok) return;
        await deleteMiniAppAttempt(sessionId, responseKey, attempt);
        addToast(`${attemptLabel(attempt)} deleted.`, 'success');
      } catch (err) {
        logError('MiniAppSubmissionsModal.deleteAttempt', err);
        addToast(deleteAttemptError(err), 'error');
      }
    },
    [sessionId, attemptLimit, addToast, showConfirm]
  );
}
