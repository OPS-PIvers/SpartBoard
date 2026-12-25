import { useCallback } from 'react';
import { QuizMetadata, QuizData, QuizQuestion } from '@/types';
import { quizQuestionDedupeKey } from '@/utils/quizSearchText';
import { logError } from '@/utils/logError';
import { mergeQuizContent } from '@/utils/quizMerge';

import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { DialogContextValue } from '@/context/DialogContextValue';
import type { UseQuizResult } from '@/hooks/useQuiz';

interface UseQuizMergeArgs {
  loadQuizData: UseQuizResult['loadQuizData'];
  saveQuiz: UseQuizResult['saveQuiz'];
  showConfirm: DialogContextValue['showConfirm'];
  addToast: DashboardContextValue['addToast'];
  setEditingQuiz: (quiz: QuizData | null) => void;
  setEditingMeta: (meta: QuizMetadata | null) => void;
}

export const useQuizMerge = ({
  loadQuizData,
  saveQuiz,
  showConfirm,
  addToast,
  setEditingQuiz,
  setEditingMeta,
}: UseQuizMergeArgs) => {
  const handleMergeQuizzes = useCallback(
    async (metas: QuizMetadata[]): Promise<boolean> => {
      if (metas.length < 2) return false;
      let sources: QuizData[];
      try {
        sources = await Promise.all(
          metas.map((m) => loadQuizData(m.driveFileId))
        );
      } catch (err) {
        logError('QuizWidget.mergeQuizzes.load', err, {
          quizIds: metas.map((m) => m.id).join(','),
        });
        addToast(
          err instanceof Error
            ? err.message
            : 'Failed to load the selected quizzes for merging.',
          'error'
        );
        return false;
      }

      const questions: QuizQuestion[] = sources.flatMap((s) => s.questions);
      let removed: ReadonlySet<QuizQuestion> = new Set();
      const seen = new Set<string>();
      const repeats = new Set<QuizQuestion>();
      for (const q of questions) {
        const key = quizQuestionDedupeKey(q);
        if (seen.has(key)) repeats.add(q);
        else seen.add(key);
      }
      const dupCount = repeats.size;
      if (dupCount > 0) {
        const removeDupes = await showConfirm(
          `${dupCount} duplicate question${dupCount === 1 ? '' : 's'} found across the selected quizzes. Remove ${dupCount === 1 ? 'it' : 'them'} from the merged quiz, or keep every copy?`,
          {
            title: 'Merge Quizzes',
            variant: 'warning',
            confirmLabel: 'Remove Duplicates',
            cancelLabel: 'Keep All',
          }
        );
        if (removeDupes) removed = repeats;
      }

      const now = Date.now();
      const merged: QuizData = {
        id: crypto.randomUUID(),
        title: metas
          .map((m) => m.title || 'Untitled')
          .join(' + ')
          .slice(0, 120),
        ...mergeQuizContent(sources, removed),
        createdAt: now,
        updatedAt: now,
      };
      try {
        const meta = await saveQuiz(merged);
        addToast(
          `Merged ${metas.length} quizzes into "${meta.title}".`,
          'success'
        );
        setEditingQuiz(merged);
        setEditingMeta(meta);
        return true;
      } catch (err) {
        logError('QuizWidget.mergeQuizzes.save', err, {
          quizIds: metas.map((m) => m.id).join(','),
        });
        addToast(err instanceof Error ? err.message : 'Merge failed.', 'error');
        return false;
      }
    },
    [
      loadQuizData,
      saveQuiz,
      showConfirm,
      addToast,
      setEditingQuiz,
      setEditingMeta,
    ]
  );

  return { handleMergeQuizzes };
};
