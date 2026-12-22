import { useMemo } from 'react';
import { QuizMetadata } from '@/types';
import { useSyncedQuizGroupsByIds } from '@/hooks/useSyncedQuizGroups';
import { usePlcAutoPullSync } from '@/hooks/usePlcAutoPullSync';

import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { UseQuizResult } from '@/hooks/useQuiz';

interface UseQuizSyncConflictsArgs {
  quizzes: QuizMetadata[];
  syncedGroups: ReturnType<typeof useSyncedQuizGroupsByIds>['groups'];
  editingMeta: QuizMetadata | null;
  savingQuizId: string | null;
  isDriveConnected: boolean;
  pullSyncedQuiz: UseQuizResult['pullSyncedQuiz'];
  attachSyncLinkage: UseQuizResult['attachSyncLinkage'];
  isDistrictCopy: (quiz: QuizMetadata) => boolean;
  addToast: DashboardContextValue['addToast'];
}

export const useQuizSyncConflicts = ({
  quizzes,
  syncedGroups,
  editingMeta,
  savingQuizId,
  isDriveConnected,
  pullSyncedQuiz,
  attachSyncLinkage,
  isDistrictCopy,
  addToast,
}: UseQuizSyncConflictsArgs) => {
  const syncedReplicas = useMemo(
    () => quizzes.filter((q) => !!q.sync),
    [quizzes]
  );
  const { conflicts: syncConflicts, resolveConflict: resolveSyncConflict } =
    usePlcAutoPullSync<QuizMetadata>({
      replicas: syncedReplicas,
      canonicalGroups: syncedGroups,
      dirtyReplicaId: editingMeta?.id ?? null,
      suspendedReplicaId: savingQuizId,
      enabled: isDriveConnected,
      pull: pullSyncedQuiz,
      acknowledgeVersion: (replica, canonicalVersion) => {
        if (!replica.sync) return Promise.resolve();
        return attachSyncLinkage(replica.id, {
          groupId: replica.sync.groupId,
          lastSyncedVersion: canonicalVersion,
        });
      },
      onAutoPulled: (replica) =>
        addToast(
          isDistrictCopy(replica)
            ? `"${replica.title}" updated with the district's latest corrections.`
            : `"${replica.title}" updated to your teammate's latest version.`,
          'info'
        ),
      onAutoPullError: (replica) =>
        addToast(
          `Couldn't pull the latest version of "${replica.title}". We'll retry on the next update.`,
          'error'
        ),
      onConflictPulled: (replica) =>
        addToast(
          `Pulled your teammate's version of "${replica.title}". Your unsaved edits were discarded.`,
          'info'
        ),
      onConflictKept: (replica) =>
        addToast(
          `Kept your edits to "${replica.title}". Save to publish them to your team.`,
          'info'
        ),
      onError: (replica, err) =>
        addToast(
          err instanceof Error
            ? err.message
            : `Couldn't resolve the sync conflict for "${replica.title}". Try again.`,
          'error'
        ),
    });

  return { syncConflicts, resolveSyncConflict };
};
