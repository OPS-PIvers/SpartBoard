import { useCallback } from 'react';
import { doc, getDoc } from 'firebase/firestore';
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

async function attemptSubmittedAt(
  sessionId: string,
  responseKey: string,
  attempt: number
): Promise<number | null> {
  const snap = await getDoc(
    doc(
      db,
      'mini_app_sessions',
      sessionId,
      'submissions',
      responseKey,
      'attempts',
      String(attempt)
    )
  );
  const at: unknown = snap.data()?.submittedAt;
  return typeof at === 'number' ? at : null;
}

export function useDeleteMiniAppAttempt(
  session: Pick<MiniAppSession, 'id' | 'attemptLimit'>
) {
  const { addToast } = useDashboard();
  const { showConfirm } = useDialog();
  const { id: sessionId, attemptLimit } = session;
  return useCallback(
    async (responseKey: string, attempt: number, attempts: number[]) => {
      try {
        const submittedAt = await attemptSubmittedAt(
          sessionId,
          responseKey,
          attempt
        );
        if (submittedAt === null) {
          addToast(ATTEMPT_NOT_SAVED, 'error');
          return;
        }
        const latest = Math.max(...attempts);
        const earlier = attempts.filter((n) => n < attempt);
        const ok = await showConfirm(
          deleteAttemptMessage({
            attempt,
            backTo: attempt === latest ? Math.max(...earlier) : null,
            limited: typeof attemptLimit === 'number' && attemptLimit > 0,
          }),
          deleteAttemptDialog(attempt)
        );
        if (!ok) return;
        await deleteMiniAppAttempt({
          sessionId,
          responseKey,
          attempt,
          latest,
          submittedAt,
        });
        addToast(`${attemptLabel(attempt)} deleted.`, 'success');
      } catch (err) {
        logError('MiniAppSubmissionsModal.deleteAttempt', err);
        addToast(deleteAttemptError(err), 'error');
      }
    },
    [sessionId, attemptLimit, addToast, showConfirm]
  );
}
