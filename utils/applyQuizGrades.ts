import type { QuizResponse } from '@/types';
import { readQuizGrade } from '@/utils/readQuizGrade';

export type QuizGradesByKey = ReadonlyMap<string, Record<string, unknown>>;

export function applyQuizGrade<T extends QuizResponse>(
  response: T,
  grade: Record<string, unknown> | null | undefined
): T {
  return readQuizGrade(
    response as unknown as Record<string, unknown>,
    grade
  ) as unknown as T;
}

export function applyQuizGrades(
  responses: QuizResponse[],
  grades: QuizGradesByKey | null | undefined
): QuizResponse[] {
  if (!grades || grades.size === 0) return responses;
  let changed = false;
  const out = responses.map((response) => {
    const next = applyQuizGrade(
      response,
      grades.get(response._responseKey ?? response.studentUid)
    );
    if (next !== response) changed = true;
    return next;
  });
  return changed ? out : responses;
}
