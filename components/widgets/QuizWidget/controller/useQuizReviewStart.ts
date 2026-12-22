import { QuizConfig, QuizMetadata, QuizData } from '@/types';
import { useReviewLaunch } from '../useReviewLaunch';

import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { UseQuizResult } from '@/hooks/useQuiz';
import type { UseQuizAssignmentsResult } from '@/hooks/useQuizAssignments';
import type { UseBankSourcesResult } from '@/hooks/useBankSources';

interface UseQuizReviewStartArgs {
  widgetId: string;
  config: QuizConfig;
  rosters: DashboardContextValue['rosters'];
  loadQuizQuietly: (meta: QuizMetadata) => Promise<QuizData | null>;
  loadBankContentsForQuiz: UseBankSourcesResult['loadBankContentsForQuiz'];
  saveDriveSnapshot: UseQuizResult['saveDriveSnapshot'];
  createAssignment: UseQuizAssignmentsResult['createAssignment'];
  loadAnswerKeyQuiz: (
    meta: QuizMetadata,
    assignment?: { resolvedDriveFileId?: string }
  ) => Promise<QuizData | null>;
  addToast: DashboardContextValue['addToast'];
  updateWidget: DashboardContextValue['updateWidget'];
}

export const useQuizReviewStart = ({
  widgetId,
  config,
  rosters,
  loadQuizQuietly,
  loadBankContentsForQuiz,
  saveDriveSnapshot,
  createAssignment,
  loadAnswerKeyQuiz,
  addToast,
  updateWidget,
}: UseQuizReviewStartArgs) => {
  const reviewLaunch = useReviewLaunch({
    config,
    rosters,
    loadQuiz: loadQuizQuietly,
    loadBankContentsForQuiz,
    saveDriveSnapshot,
    createAssignment,
    addToast,
    onLaunched: ({
      assignmentId,
      code,
      meta,
      rosterIds,
      resolvedDriveFileId,
    }) => {
      void (async () => {
        const data = await loadAnswerKeyQuiz(
          meta,
          resolvedDriveFileId ? { resolvedDriveFileId } : undefined
        );
        if (!data) return;
        const nextMap = { ...(config.lastRosterIdsByQuizId ?? {}) };
        if (rosterIds.length > 0) nextMap[meta.id] = rosterIds;
        else delete nextMap[meta.id];
        updateWidget(
          widgetId,
          {
            config: {
              ...config,
              view: 'monitor',
              selectedQuizId: meta.id,
              selectedQuizTitle: meta.title,
              activeAssignmentId: assignmentId,
              activeLiveSessionCode: code,
              lastRosterIdsByQuizId: nextMap,
            },
          },
          { pickItem: true }
        );
      })();
    },
  });

  return { reviewLaunch };
};
