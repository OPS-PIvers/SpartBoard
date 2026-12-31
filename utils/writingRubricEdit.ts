import type { Rubric, WritingFeedback, WritingGrade } from '@/types';
import { rescoreGradeToTotal } from '@/functions/src/shared/rubricRescore';

export interface RescorableDraft {
  feedback?: Pick<WritingFeedback, 'pointsAwarded' | 'rubricScores'>;
  grade?: Pick<WritingGrade, 'maxPoints'>;
}

export const writingRescoreCount = (
  before: Rubric,
  after: Rubric,
  draftsByStudent: ReadonlyMap<string, readonly RescorableDraft[]>
): number =>
  [...draftsByStudent.values()].filter((drafts) =>
    drafts.some(
      ({ feedback, grade }) =>
        typeof feedback?.pointsAwarded === 'number' &&
        rescoreGradeToTotal(
          [before],
          after,
          {
            pointsAwarded: feedback.pointsAwarded,
            rubricScores: feedback.rubricScores,
          },
          grade?.maxPoints ?? null
        ) !== null
    )
  ).length;
