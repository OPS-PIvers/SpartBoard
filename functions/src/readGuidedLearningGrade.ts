import { quizGradeApplies } from './readQuizGrade';

type Doc = Record<string, unknown>;

const finite = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

const isRecord = (v: unknown): v is Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const millis = (v: unknown): number | null => {
  if (isRecord(v) && typeof v.toMillis === 'function')
    return finite((v as { toMillis: () => unknown }).toMillis());
  return finite(v);
};

export function glSubmittedAt(response: {
  completedAt?: unknown;
  turnIn?: unknown;
}): number | null {
  const completedAt = millis(response.completedAt);
  if (completedAt === null) return null;
  const turnedInAt = isRecord(response.turnIn)
    ? millis(response.turnIn.at)
    : null;
  return Math.max(completedAt, turnedInAt ?? completedAt);
}

export function readGuidedLearningGrade(
  response: Doc,
  grade: Doc | null | undefined
): Doc {
  if (finite(response.score) !== null) return response;
  const submittedAt = glSubmittedAt(response);
  const submission = {
    status: submittedAt === null ? 'joined' : 'completed',
    submittedAt,
  };
  if (!quizGradeApplies(submission, grade)) return response;
  const score = finite(grade.score);
  return score === null ? response : { ...response, score };
}
