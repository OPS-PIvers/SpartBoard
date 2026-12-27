import type { VideoActivityResponse } from '@/types';
import { quizGradeApplies } from '@/utils/readQuizGrade';

type Doc = Record<string, unknown>;

export type VideoActivityGradesByKey = ReadonlyMap<string, Doc>;

const isRecord = (v: unknown): v is Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const has = (doc: Doc, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(doc, key);

const millisOf = (at: unknown): unknown =>
  isRecord(at) && typeof at.toMillis === 'function'
    ? (at as { toMillis: () => number }).toMillis()
    : at;

function answerList(answers: unknown): Doc[] {
  return Array.isArray(answers) ? (answers as unknown[]).filter(isRecord) : [];
}

function missingGrading(response: Doc, fromGrade: unknown): Doc | null {
  if (!isRecord(fromGrade)) return null;
  const own = isRecord(response.grading) ? response.grading : {};
  const answers = answerList(response.answers);
  const added = Object.entries(fromGrade).filter(([questionId, mark]) => {
    if (has(own, questionId)) return false;
    const markedAt = isRecord(mark) ? mark.answeredAt : undefined;
    return (
      markedAt === undefined ||
      answers.some(
        (a) => a.questionId === questionId && a.answeredAt === markedAt
      )
    );
  });
  return added.length > 0 ? { ...own, ...Object.fromEntries(added) } : null;
}

function withVerdicts(answers: unknown, isCorrect: unknown): unknown[] | null {
  if (!Array.isArray(answers) || !isRecord(isCorrect)) return null;
  const seen = new Set<unknown>();
  let added = false;
  const out = (answers as unknown[]).map((a) => {
    if (!isRecord(a) || seen.has(a.questionId)) return a;
    seen.add(a.questionId);
    const verdict = isCorrect[a.questionId as string];
    if (has(a, 'isCorrect') || typeof verdict !== 'boolean') return a;
    added = true;
    return { ...a, isCorrect: verdict };
  });
  return added ? out : null;
}

export function readVideoActivityGrade<T extends object>(
  own: T,
  grade: Doc | null | undefined
): T {
  const response = own as Doc;
  const completedAt = response.completedAt;
  if (completedAt === undefined || completedAt === null) return own;
  const submission = {
    status: 'completed',
    completedAttempts: response.completedAttempts,
    submittedAt: millisOf(completedAt),
  };
  if (!quizGradeApplies(submission, grade)) return own;
  const patch: Doc = {};
  if (response.score === undefined || response.score === null) {
    if (typeof grade.score === 'number' && Number.isFinite(grade.score))
      patch.score = grade.score;
    if (!has(response, 'verdictsWithheld') && grade.verdictsWithheld === true)
      patch.verdictsWithheld = true;
    const answers = withVerdicts(response.answers, grade.isCorrect);
    if (answers) patch.answers = answers;
  }
  const grading = missingGrading(response, grade.grading);
  if (grading) patch.grading = grading;
  return Object.keys(patch).length > 0 ? { ...own, ...patch } : own;
}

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
