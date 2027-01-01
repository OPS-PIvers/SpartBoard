import type { VideoActivityResponse } from '@/types';
import { readVideoActivityGrade } from '@/functions/src/shared/readVideoActivityGrade';

export type VideoActivityGradesByKey = ReadonlyMap<
  string,
  Record<string, unknown>
>;

export function applyVideoActivityGrades(
  responses: VideoActivityResponse[],
  grades: VideoActivityGradesByKey | null | undefined
): VideoActivityResponse[] {
  if (!grades || grades.size === 0) return responses;
  let changed = false;
  const out = responses.map((response) => {
    const next = readVideoActivityGrade(
      response,
      grades.get(response._responseKey ?? response.studentUid)
    );
    if (next !== response) changed = true;
    return next;
  });
  return changed ? out : responses;
}
