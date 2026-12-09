import type {
  QuizPublicQuestion,
  QuizQuestion,
  Rubric,
  WrittenAnswerGrade,
} from '@/types';

/** The rubrics a written question can be graded on: original, Level 1 and Level 2. */
export type RubricLevels = Pick<
  QuizQuestion,
  'rubricSnapshot' | 'modifiedRubricSnapshot' | 'modifiedLevel2'
>;

export const levelRubrics = (q: RubricLevels): (Rubric | undefined)[] => [
  q.rubricSnapshot,
  q.modifiedRubricSnapshot,
  q.modifiedLevel2?.rubricSnapshot,
];

/** Level 2's student copy: no typed answer or rubric id, the rubric projected as the original is. */
export function publicLevel2(
  q: QuizQuestion,
  projectRubric: (rubric: Rubric, hidden: boolean) => Rubric
): QuizPublicQuestion['modifiedLevel2'] {
  const l2 = q.modifiedLevel2;
  if (!l2) return undefined;
  const out: NonNullable<QuizPublicQuestion['modifiedLevel2']> = {};
  if (l2.text?.trim()) out.text = l2.text.trim();
  if (l2.stimulusIds?.length) out.stimulusIds = [...l2.stimulusIds];
  if (l2.promptAudio?.driveFileId) out.promptAudio = { ...l2.promptAudio };
  if (l2.rubricSnapshot && q.rubricSnapshot)
    out.rubricSnapshot = projectRubric(
      l2.rubricSnapshot,
      q.rubricVisibleToStudents !== true
    );
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * True when `grade` carries rubric selections that don't yet cover every
 * criterion in the question's snapshot — a provisional save (M12 decision 8).
 * A grade with no `rubricScores` at all is a plain manual score, not partial.
 */
export function isPartialRubricGrade(
  question: RubricLevels,
  grade: WrittenAnswerGrade
): boolean {
  const criteria = question.rubricSnapshot?.criteria;
  if (!criteria || criteria.length === 0) return false;
  const scores = grade.rubricScores;
  if (!scores || scores.length === 0) return false;
  const scoredIds = new Set(scores.map((s) => s.criterionId));
  const covers = (rubric: Rubric | undefined) =>
    !!rubric?.criteria?.length &&
    rubric.criteria.every((c) => scoredIds.has(c.id));
  // A modified-group student is scored on their level's rubric instead.
  return !levelRubrics(question).some(covers);
}
