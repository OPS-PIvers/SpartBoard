import React from 'react';
import { QuizConfig, QuizMetadata } from '@/types';
import { useLiveSessionQuiz } from '../useLiveSessionQuiz';
import { assignmentFrozenFileId } from '@/utils/quizAssignBankDraw';
import { useReopenWithCurrentKey } from '@/hooks/quizAssignments/refreshScoreKey';
import { useQuizLoader } from '@/hooks/useQuizLoader';
import { type QuizAssignment } from '@/types';

import type { AuthContextType } from '@/context/AuthContextValue';
import type { UseQuizSessionTeacherResult } from '@/hooks/useQuizSession';

interface UseQuizLiveQuizArgs {
  user: AuthContextType['user'];
  quizzes: QuizMetadata[];
  quizzesLoading: boolean;
  assignments: QuizAssignment[];
  assignmentsLoading: boolean;
  bankSourcesLoading: boolean;
  liveSession: UseQuizSessionTeacherResult['session'];
  endQuizSession: UseQuizSessionTeacherResult['endQuizSession'];
  reopenStudentAttempt: UseQuizSessionTeacherResult['reopenStudentAttempt'];
  loadedQuizData: ReturnType<typeof useQuizLoader>['loadedQuizData'];
  loadedQuizFileId: ReturnType<typeof useQuizLoader>['loadedQuizFileId'];
  loadingQuizData: ReturnType<typeof useQuizLoader>['loadingQuizData'];
  loadAnswerKeyQuiz: ReturnType<typeof useQuizLoader>['loadAnswerKeyQuiz'];
  loadAnswerKeyQuizQuietly: ReturnType<
    typeof useQuizLoader
  >['loadAnswerKeyQuizQuietly'];
  setView: (view: QuizConfig['view']) => void;
}

export const useQuizLiveQuiz = ({
  user,
  quizzes,
  quizzesLoading,
  assignments,
  assignmentsLoading,
  bankSourcesLoading,
  liveSession,
  endQuizSession,
  reopenStudentAttempt,
  loadedQuizData,
  loadedQuizFileId,
  loadingQuizData,
  loadAnswerKeyQuiz,
  loadAnswerKeyQuizQuietly,
  setView,
}: UseQuizLiveQuizArgs) => {
  React.useEffect(() => {
    if (
      !loadedQuizData &&
      !loadingQuizData &&
      !assignmentsLoading &&
      quizzes.length > 0 &&
      liveSession &&
      liveSession.status !== 'ended'
    ) {
      const meta = quizzes.find((q) => q.id === liveSession.quizId);
      const assignment = assignments.find(
        (a) => a.id === liveSession.assignmentId
      );
      if (meta && assignment?.resolvedDriveFileId && bankSourcesLoading) return;
      if (meta) {
        void loadAnswerKeyQuiz(meta, assignment);
      } else if (quizzesLoading === false) {
        console.warn('Active session found for deleted quiz. Auto-ending.');
        void endQuizSession();
        setView('manager');
      }
    }
  }, [
    liveSession,
    loadedQuizData,
    loadingQuizData,
    assignmentsLoading,
    quizzes,
    assignments,
    bankSourcesLoading,
    loadAnswerKeyQuiz,
    quizzesLoading,
    endQuizSession,
    setView,
  ]);

  const liveSessionMeta = quizzes.find((q) => q.id === liveSession?.quizId);
  const liveSessionAssignment = assignments.find(
    (a) => a.id === liveSession?.assignmentId
  );
  const liveQuizData = useLiveSessionQuiz(
    loadedQuizData,
    loadedQuizFileId,
    liveSession,
    liveSession
      ? (assignmentFrozenFileId(liveSessionAssignment) ??
          liveSessionMeta?.driveFileId)
      : undefined,
    () =>
      liveSessionMeta && liveSessionAssignment
        ? loadAnswerKeyQuizQuietly(liveSessionMeta, liveSessionAssignment)
        : Promise.resolve(null)
  );

  const reopenWithCurrentKey = useReopenWithCurrentKey(
    reopenStudentAttempt,
    liveSession,
    user?.uid,
    () =>
      liveSessionMeta && liveSessionAssignment
        ? loadAnswerKeyQuizQuietly(liveSessionMeta, liveSessionAssignment)
        : Promise.resolve(liveQuizData)
  );

  return { liveQuizData, reopenWithCurrentKey };
};
