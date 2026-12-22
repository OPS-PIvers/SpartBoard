import { useEffect } from 'react';
import { QuizData } from '@/types';
import {
  autoRevealCount,
  sessionQuestionAt,
  sessionQuestionCount,
} from '@/utils/quizSessionPhase';
import { revealValueFor } from '@/utils/quizFibAlternates';

import type { UseQuizSessionTeacherResult } from '@/hooks/useQuizSession';

interface UseQuizAutoRevealArgs {
  liveSession: UseQuizSessionTeacherResult['session'];
  liveQuizData: QuizData | null;
  revealAnswer: UseQuizSessionTeacherResult['revealAnswer'];
}

export const useQuizAutoReveal = ({
  liveSession,
  liveQuizData,
  revealAnswer,
}: UseQuizAutoRevealArgs) => {
  useEffect(() => {
    if (!liveSession || !liveQuizData) return;
    if (liveSession.status !== 'active') return;

    const shouldReveal =
      (liveSession.showResultToStudent ?? false) ||
      liveSession.questionPhase === 'reviewing';
    if (!shouldReveal) return;

    const questions = liveQuizData.questions;
    const upTo = autoRevealCount(
      liveSession,
      sessionQuestionCount(liveSession, questions)
    );
    const notScored = new Set(
      (liveSession.sections ?? []).flatMap((s) =>
        s.notScored ? s.questionIds : []
      )
    );
    for (let i = 0; i < upTo; i++) {
      const q = sessionQuestionAt(liveSession, questions, i);
      if (q && notScored.has(q.id)) continue;
      if (q && !liveSession.revealedAnswers?.[q.id] && !q.calc) {
        void revealAnswer(q.id, revealValueFor(q));
      }
    }
  }, [
    liveSession?.currentQuestionIndex,
    liveSession?.status,
    liveSession?.showResultToStudent,
    liveSession?.questionPhase,
    liveSession?.revealedAnswers,
    liveQuizData,
    revealAnswer,
    liveSession,
  ]);
};
