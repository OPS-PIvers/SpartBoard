import { quizGradeApplies } from '@/utils/readQuizGrade';

type Doc = Record<string, unknown>;

const finite = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

export function readGuidedLearningGrade<T extends object>(
  own: T,
  grade: Doc | null | undefined
): T {
  const response = own as Doc;
  if (finite(response.score) !== null) return own;
  const submission = {
    status: finite(response.completedAt) === null ? 'joined' : 'completed',
    submittedAt: response.completedAt,
    turnIn: response.turnIn,
  };
  if (!quizGradeApplies(submission, grade)) return own;
  const score = finite(grade.score);
  return score === null ? own : { ...own, score };
}
