import { quizGradeApplies } from './readQuizGrade';
import { isRecord, finiteOrNull } from './utils/guards';

type Doc = Record<string, unknown>;

const millis = (v: unknown): number | null => {
  if (isRecord(v) && typeof v.toMillis === 'function')
    return finiteOrNull((v as { toMillis: () => unknown }).toMillis());
  return finiteOrNull(v);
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
  if (finiteOrNull(response.score) !== null) return response;
  const submittedAt = glSubmittedAt(response);
  const submission = {
    status: submittedAt === null ? 'joined' : 'completed',
    submittedAt,
  };
  if (!quizGradeApplies(submission, grade)) return response;
  const score = finiteOrNull(grade.score);
  return score === null ? response : { ...response, score };
}
