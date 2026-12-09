import React, { useMemo } from 'react';
import {
  caseloadCopyGroup,
  caseloadCopyPick,
  caseloadCopyRosters,
  caseloadPaperQuiz,
} from '@/utils/supportStaff/paperCopy';
import { printedGroupRecord } from '@/utils/paperPrintedVersions';
import { PaperPrintModal } from '@/components/widgets/QuizWidget/components/PaperPrintModal';
import type { PaperBatch } from '@/types';
import type { CaseloadPaperCopy } from '@/utils/supportStaff/caseload';

/** The teacher's own print dialog for this one student's copy, saved to the teacher's stacks. */
export const CaseloadPaperPrint: React.FC<{
  copy: CaseloadPaperCopy;
  onSave: (batch: PaperBatch) => Promise<void>;
  onClose: () => void;
  onError: (message: string) => void;
}> = ({ copy, onSave, onClose, onError }) => {
  const pick = useMemo(() => caseloadCopyPick(copy), [copy]);
  const quiz = useMemo(() => caseloadPaperQuiz(copy), [copy]);
  const group = useMemo(() => caseloadCopyGroup(copy, pick), [copy, pick]);
  const rosters = useMemo(() => caseloadCopyRosters(copy), [copy]);
  return (
    <PaperPrintModal
      quiz={quiz}
      group={group}
      rosters={rosters}
      onSaveBatch={(batch) =>
        onSave({
          ...batch,
          // A question subset grades only the questions this copy printed.
          ...(pick.questionIds && !batch.versions
            ? {
                versions: [
                  {
                    label: '',
                    servedQuestionIds: pick.questionIds,
                    swaps: {},
                  },
                ],
              }
            : {}),
          printedGroup: printedGroupRecord(pick),
        })
      }
      onClose={onClose}
      onError={onError}
    />
  );
};
