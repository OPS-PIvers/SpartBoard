import type { Rubric, WritingFeedback } from '@/types';
import { rescoreRubricGrades } from '@/utils/rubricRescore';

export const writingRescoreCount = (
  before: Rubric,
  after: Rubric,
  draftsByStudent: ReadonlyMap<
    string,
    readonly {
      feedback?: Pick<WritingFeedback, 'pointsAwarded' | 'rubricScores'>;
    }[]
  >
): number =>
  [...draftsByStudent.values()].filter((drafts) =>
    drafts.some(
      ({ feedback }) =>
        typeof feedback?.pointsAwarded === 'number' &&
        rescoreRubricGrades(before, after, {
          draft: {
            pointsAwarded: feedback.pointsAwarded,
            rubricScores: feedback.rubricScores,
          },
        }).length > 0
    )
  ).length;
