import type { QuizAssignment, QuizMetadata } from '@/types';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { DialogContextValue } from '@/context/DialogContextValue';
import type { UseQuizResult } from '@/hooks/useQuiz';
import type { UseQuizAssignmentsResult } from '@/hooks/useQuizAssignments';
import { logError } from '@/utils/logError';

interface UseQuizSyncActionsArgs {
  quizzes: QuizMetadata[];
  isDistrictCopy: (quiz: QuizMetadata) => boolean;
  addToast: DashboardContextValue['addToast'];
  showConfirm: DialogContextValue['showConfirm'];
  pullSyncedQuiz: UseQuizResult['pullSyncedQuiz'];
  detachSyncedQuiz: UseQuizResult['detachSyncedQuiz'];
  previewSyncRemovals: UseQuizAssignmentsResult['previewSyncRemovals'];
  syncAssignmentToLatest: UseQuizAssignmentsResult['syncAssignmentToLatest'];
  refreshPublishedScores: (assignment: QuizAssignment) => Promise<void>;
}

export const useQuizSyncActions = ({
  quizzes,
  isDistrictCopy,
  addToast,
  showConfirm,
  pullSyncedQuiz,
  detachSyncedQuiz,
  previewSyncRemovals,
  syncAssignmentToLatest,
  refreshPublishedScores,
}: UseQuizSyncActionsArgs) => {
  const onPullSyncedQuiz = async (quiz: QuizMetadata) => {
    try {
      await pullSyncedQuiz(quiz);
      addToast('Quiz updated to latest version.', 'success');
    } catch (err) {
      logError('Widget.onPullSyncedQuiz', err, {
        quizId: quiz.id,
        syncGroupId: quiz.sync?.groupId ?? null,
      });
      addToast(
        err instanceof Error ? err.message : 'Failed to pull synced quiz.',
        'error'
      );
    }
  };

  const onDetachSyncedQuiz = async (quiz: QuizMetadata) => {
    try {
      await detachSyncedQuiz(quiz);
      addToast('Stopped syncing.', 'success');
    } catch (err) {
      logError('Widget.onDetachSyncedQuiz', err, {
        quizId: quiz.id,
        syncGroupId: quiz.sync?.groupId ?? null,
      });
      addToast(
        err instanceof Error ? err.message : 'Failed to stop syncing.',
        'error'
      );
    }
  };

  const onSyncAssignment = async (a: QuizAssignment) => {
    try {
      const quizMeta = quizzes.find((q) => q.id === a.quizId);
      const { removed, responseCount } = await previewSyncRemovals(a.id, {
        linkedCopy: !!quizMeta && isDistrictCopy(quizMeta),
      }).catch((err: unknown) => {
        logError('Widget.onSyncAssignment.preview', err, {
          assignmentId: a.id,
        });
        return { removed: [] as string[], responseCount: 0 };
      });
      if (responseCount > 0) {
        const ok = await showConfirm(
          `The latest version drops ${removed.length} ${removed.length === 1 ? 'question' : 'questions'} that ${responseCount} ${responseCount === 1 ? 'student has' : 'students have'} already answered. Syncing removes those questions from this assignment. Sync anyway?`,
          {
            title: 'Questions removed',
            variant: 'warning',
            confirmLabel: 'Sync anyway',
          }
        );
        if (!ok) return;
      }
      const result = await syncAssignmentToLatest(a.id);
      if (!result.updated) {
        addToast('Assignment is already at the latest version.', 'info');
        return;
      }
      await refreshPublishedScores({
        ...a,
        ...(a.sync
          ? { sync: { ...a.sync, syncedVersion: result.version } }
          : {}),
        syncedPoints: result.syncedPoints,
      });
      const tagSummary =
        result.taggedResponseCount > 0
          ? ` ${result.taggedResponseCount} prior response${result.taggedResponseCount === 1 ? '' : 's'} tagged.`
          : '';
      addToast(`Assignment synced.${tagSummary}`, 'success');
    } catch (err) {
      logError('Widget.onSyncAssignment', err, {
        assignmentId: a.id,
        syncGroupId: a.sync?.groupId ?? null,
      });
      addToast(
        err instanceof Error ? err.message : 'Failed to sync assignment.',
        'error'
      );
    }
  };

  return { onPullSyncedQuiz, onDetachSyncedQuiz, onSyncAssignment };
};
