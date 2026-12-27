import { useRef } from 'react';
import { httpsCallable } from 'firebase/functions';
import type { QuizAssignment, QuizData } from '@/types';
import type { AuthContextType } from '@/context/AuthContextValue';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import { functions } from '@/config/firebase';
import {
  PAPER_REWORD_SYNC_FEATURE,
  newlySkippedRewords,
  paperRewordQuestions,
} from '@/utils/paperRewordSync';
import { isSandboxed } from '@/utils/tourSandbox';

interface UseQuizPaperRewordSyncArgs {
  paperSheets: { enabled: boolean };
  canAccessFeature: AuthContextType['canAccessFeature'];
  assignments: QuizAssignment[];
  addToast: DashboardContextValue['addToast'];
}

export const useQuizPaperRewordSync = ({
  paperSheets,
  canAccessFeature,
  assignments,
  addToast,
}: UseQuizPaperRewordSyncArgs) => {
  const rewordSyncOn =
    paperSheets.enabled && canAccessFeature(PAPER_REWORD_SYNC_FEATURE);
  const lastRewordSync = useRef(new Map<string, string>());
  const lastRewordErrorAt = useRef(0);
  const rewordSkippedSeen = useRef(new Map<string, Set<string>>());
  const rewordSyncRuns = useRef(new Map<string, Promise<void>>());
  const syncPaperRewords = async (quiz: QuizData) => {
    if (
      !rewordSyncOn ||
      isSandboxed(quiz.id) ||
      !assignments.some((a) => a.quizId === quiz.id && a.hasPaperResponses)
    ) {
      return;
    }
    const questions = paperRewordQuestions(quiz);
    const payload = JSON.stringify(questions);
    if (
      questions.length === 0 ||
      lastRewordSync.current.get(quiz.id) === payload
    ) {
      return;
    }
    const prev = rewordSyncRuns.current.get(quiz.id) ?? Promise.resolve();
    const run = prev.then(() => callRewordSync(quiz.id, questions, payload));
    rewordSyncRuns.current.set(quiz.id, run);
    await run;
  };
  const callRewordSync = async (
    quizId: string,
    questions: ReturnType<typeof paperRewordQuestions>,
    payload: string
  ) => {
    if (lastRewordSync.current.get(quizId) === payload) return;
    try {
      const res = await httpsCallable<
        unknown,
        { responsesSkipped?: number; questionsSkipped?: string[] } | null
      >(
        functions,
        'paperRewordSyncV1'
      )({ quizId, questions });
      if ((res.data?.responsesSkipped ?? 0) > 0) throw new Error('skipped');
      lastRewordSync.current.set(quizId, payload);
      const fresh = newlySkippedRewords(
        rewordSkippedSeen.current,
        quizId,
        res.data?.questionsSkipped ?? []
      );
      if (fresh.length > 0) {
        addToast(
          'Some scanned answers were not updated. Their choices changed too much.',
          'info'
        );
      }
    } catch {
      lastRewordSync.current.delete(quizId);
      if (Date.now() - lastRewordErrorAt.current < 60_000) return;
      lastRewordErrorAt.current = Date.now();
      addToast(
        'Quiz saved, but scanned answers could not be updated. Save again to retry.',
        'error'
      );
    }
  };

  return syncPaperRewords;
};
