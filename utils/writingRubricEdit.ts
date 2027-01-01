import type { Rubric, WritingFeedback, WritingGrade } from '@/types';
import { rescoreGradeToTotal } from '@/functions/src/shared/rubricRescore';

export const WRITING_LIBRARY_FAILED =
  'Rubric saved to this assignment. Your library did not update. Try again.';

export const WRITING_SCORES_AND_LIBRARY_FAILED =
  'Rubric saved to this assignment. Some scores and your library did not update. Try again.';

export const writingRubricSavedMessage = (libraryKept: boolean): string =>
  libraryKept
    ? 'Rubric saved to this assignment. The different version in your library was kept.'
    : 'Rubric saved.';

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
