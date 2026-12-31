import type { QuizResponse } from '@/types';
import { readQuizGrade } from '@/functions/src/shared/readQuizGrade';

export type QuizGradesByKey = ReadonlyMap<string, Record<string, unknown>>;

export function applyQuizGrades(
  responses: QuizResponse[],
  grades: QuizGradesByKey | null | undefined
): QuizResponse[] {
  if (!grades || grades.size === 0) return responses;
  let changed = false;
  const out = responses.map((response) => {
    const next = readQuizGrade(
      response,
      grades.get(response._responseKey ?? response.studentUid)
    );
    if (next !== response) changed = true;
    return next;
  });
  return changed ? out : responses;
}
