import { quizGradeApplies } from './readQuizGrade';

type Doc = Record<string, unknown>;

const finite = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

export function readGuidedLearningGrade(
  response: Doc,
  grade: Doc | null | undefined
): Doc {
  if (finite(response.score) !== null) return response;
  const submission = {
    status: finite(response.completedAt) === null ? 'joined' : 'completed',
    submittedAt: response.completedAt,
    turnIn: response.turnIn,
  };
  if (!quizGradeApplies(submission, grade)) return response;
  const score = finite(grade.score);
  return score === null ? response : { ...response, score };
}
