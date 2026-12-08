import { useEffect, useState } from 'react';
import { getPaperBatch } from '@/utils/paperBatchStore';
import { logError } from '@/utils/logError';
import { normalizeQuizView } from '@/utils/quizView';

/** A paper assignment saves no classes; its printed stack names them for the Schoology push. */
export function usePaperRosterIds(
  uid: string | undefined,
  config: { view?: string; activeAssignmentId?: string | null },
  assignments: readonly { id: string; paper?: boolean; paperBatchId?: string }[]
): string[] | undefined {
  const batchId =
    normalizeQuizView(config.view) === 'results' && config.activeAssignmentId
      ? assignments.find((a) => a.id === config.activeAssignmentId && a.paper)
          ?.paperBatchId
      : undefined;
  const [loaded, setLoaded] = useState<{
    batchId: string;
    rosterIds: string[];
  } | null>(null);
  useEffect(() => {
    if (!batchId || !uid) return;
    let live = true;
    getPaperBatch(uid, batchId)
      .then((batch) => {
        if (live && batch) setLoaded({ batchId, rosterIds: batch.rosterIds });
      })
      .catch((err: unknown) => logError('QuizWidget.paperRosters', err));
    return () => {
      live = false;
    };
  }, [batchId, uid]);
  return loaded && loaded.batchId === batchId ? loaded.rosterIds : undefined;
}
