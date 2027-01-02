import { useMemo } from 'react';
import { QuizConfig, QuizMetadata, QuizData } from '@/types';
import { logError } from '@/utils/logError';
import { stableStringify } from '@/utils/stableStringify';
import { refreshScoreOnSubmitKey } from '@/hooks/quizAssignments/refreshScoreKey';
import {
  quizPublishedSource,
  syncPublishedQuizScores,
  usePublishedScoreSync,
} from '@/hooks/quizAssignments/publishedScoreSync';
import { useQuizLoader } from '@/hooks/useQuizLoader';
import { type QuizAssignment } from '@/types';

import type { AuthContextType } from '@/context/AuthContextValue';
import type { UseQuizSessionTeacherResult } from '@/hooks/useQuizSession';

interface UseQuizPublishedSyncArgs {
  user: AuthContextType['user'];
  config: QuizConfig;
  quizzes: QuizMetadata[];
  assignments: QuizAssignment[];
  editingQuiz: QuizData | null;
  responses: UseQuizSessionTeacherResult['responses'];
  loadKeyQuizFor: ReturnType<typeof useQuizLoader>['loadKeyQuizFor'];
}

export const useQuizPublishedSync = ({
  user,
  config,
  quizzes,
  assignments,
  editingQuiz,
  responses,
  loadKeyQuizFor,
}: UseQuizPublishedSyncArgs) => {
  const syncedAssignment = config.activeAssignmentId
    ? assignments.find((a) => a.id === config.activeAssignmentId)
    : undefined;
  const syncUid = user?.uid;
  const syncedVisibility = syncedAssignment?.scoreVisibility;
  const syncedPublishedAt = syncedAssignment?.scorePublishedAt;
  const syncedPointsKey = stableStringify(syncedAssignment?.syncedPoints);
  const syncedContentAt = quizzes.find(
    (q) => q.id === syncedAssignment?.quizId
  )?.updatedAt;
  const publishedSyncVersion = useMemo(
    () => ({
      visibility: syncedVisibility,
      publishedAt: syncedPublishedAt,
      contentAt: syncedContentAt,
      points: syncedPointsKey,
    }),
    [syncedVisibility, syncedPublishedAt, syncedContentAt, syncedPointsKey]
  );
  usePublishedScoreSync({
    assignmentId:
      syncUid &&
      !editingQuiz &&
      syncedAssignment?.scoreVisibility &&
      syncedAssignment.scoreVisibility !== 'none'
        ? syncedAssignment.id
        : undefined,
    responses,
    loadSource: async () => {
      if (!syncUid || !syncedAssignment) return null;
      const quizData = await loadKeyQuizFor(syncedAssignment);
      if (!quizData) return null;
      const syncedAt = syncedAssignment.syncedPoints?.at;
      if (syncedAt === undefined || (syncedContentAt ?? 0) > syncedAt)
        await refreshScoreOnSubmitKey(
          syncUid,
          syncedAssignment.id,
          quizData
        ).catch((err: unknown) =>
          logError('QuizWidget.publishedSync.key', err, {
            assignmentId: syncedAssignment.id,
          })
        );
      return quizPublishedSource(
        syncUid,
        syncedAssignment.id,
        quizData,
        syncedAssignment
      );
    },
    version: publishedSyncVersion,
  });

  const refreshScores = async (a: QuizAssignment, refreshKey: boolean) => {
    const uid = user?.uid;
    if (!uid || !a.scoreVisibility || a.scoreVisibility === 'none') return;
    try {
      const quizData = await loadKeyQuizFor(a);
      if (quizData)
        await syncPublishedQuizScores({
          userId: uid,
          assignmentId: a.id,
          quizData,
          loadedFor: a,
          refreshKey,
        });
    } catch (err) {
      logError('QuizWidget.refreshPublishedScores', err, {
        assignmentId: a.id,
      });
    }
  };

  const syncPublishedAssignmentsOf = (quizId: string) => {
    void (async () => {
      for (const a of assignments)
        if (a.quizId === quizId) await refreshScores(a, true);
    })();
  };

  const refreshPublishedScores = (a: QuizAssignment) => refreshScores(a, false);

  return { syncPublishedAssignmentsOf, refreshPublishedScores };
};
