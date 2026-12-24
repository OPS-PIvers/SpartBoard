import { useCallback } from 'react';
import { QuizMetadata, QuizData } from '@/types';
import {
  assignmentFrozenFileId,
  withCurrentAnswerKeys,
  keyFixOptionsFor,
} from '@/utils/quizAssignBankDraw';
import { logError } from '@/utils/logError';
import {
  applySectionCounts,
  sectionRuleChanges,
  sessionNeedsCounts,
} from '@/hooks/quizCountedChoicesWrite';
import { type QuizAssignment } from '@/types';
import {
  changesSectionScoring,
  type SectionRuleChanges,
} from '@/utils/quizCountedChoices';

import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { DialogContextValue } from '@/context/DialogContextValue';
import type { UseQuizResult } from '@/hooks/useQuiz';
import type { UseBankSourcesResult } from '@/hooks/useBankSources';

interface UseQuizChooseCountsArgs {
  assignments: QuizAssignment[];
  showConfirm: DialogContextValue['showConfirm'];
  loadQuizData: UseQuizResult['loadQuizData'];
  loadBankContentsForQuiz: UseBankSourcesResult['loadBankContentsForQuiz'];
  addToast: DashboardContextValue['addToast'];
}

export const useQuizChooseCounts = ({
  assignments,
  showConfirm,
  loadQuizData,
  loadBankContentsForQuiz,
  addToast,
}: UseQuizChooseCountsArgs) => {
  const applyChooseCounts = useCallback(
    async (
      changes: SectionRuleChanges,
      after: QuizData,
      meta: QuizMetadata
    ): Promise<void> => {
      const run = async (ask: boolean): Promise<void> => {
        try {
          const mine = assignments.filter((a) => a.quizId === meta.id);
          const needs = await Promise.all(
            mine.map((a) => sessionNeedsCounts(a.id, changes, after))
          );
          const targets = mine.filter((_, i) => needs[i]);
          if (targets.length === 0) return;
          if (ask) {
            const what = changesSectionScoring(changes)
              ? 'section scoring'
              : 'answer count';
            const ok = await showConfirm(
              targets.length === 1
                ? `This quiz has 1 assignment. Use the new ${what} there too? Scores update to match.`
                : `This quiz has ${targets.length} assignments. Use the new ${what} there too? Scores update to match.`,
              { title: 'Update assignments', confirmLabel: 'Update' }
            );
            if (!ok) return;
          }
          for (const a of targets) {
            const frozenId = assignmentFrozenFileId(a);
            const quiz =
              !frozenId || frozenId === meta.driveFileId
                ? after
                : await withCurrentAnswerKeys(
                    await loadQuizData(frozenId),
                    meta.driveFileId,
                    { loadQuizData, loadBankContentsForQuiz },
                    keyFixOptionsFor(a)
                  );
            await applySectionCounts({ sessionId: a.id, changes, quiz });
          }
          addToast(
            targets.length === 1
              ? 'Assignment updated.'
              : `${targets.length} assignments updated.`,
            'success'
          );
        } catch (err) {
          logError('QuizWidget.applySectionCounts', err, { quizId: meta.id });
          addToast('Could not update the assignments.', 'error', {
            label: 'Retry',
            onClick: () => void run(false),
          });
        }
      };
      await run(true);
    },
    [assignments, showConfirm, loadQuizData, loadBankContentsForQuiz, addToast]
  );

  const offerChooseCountUpdate = useCallback(
    async (
      before: QuizData | null,
      after: QuizData,
      meta: QuizMetadata
    ): Promise<void> => {
      const changes = sectionRuleChanges(before, after);
      if (changes.size === 0) return;
      await applyChooseCounts(changes, after, meta);
    },
    [applyChooseCounts]
  );

  return { offerChooseCountUpdate };
};
