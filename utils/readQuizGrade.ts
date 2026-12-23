type Doc = Record<string, unknown>;

const isRecord = (v: unknown): v is Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const finite = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

export const GRADE_STAMP_SLACK_MS = 15_000;

export interface QuizSubmissionTimes {
  submittedAt?: unknown;
  turnIn?: unknown;
}

function submissionTime(response: QuizSubmissionTimes): unknown {
  const stamp = isRecord(response.turnIn) ? response.turnIn.at : undefined;
  return stamp ?? response.submittedAt;
}

export function quizGradeStamp(
  response: QuizSubmissionTimes,
  now: number
): number {
  const at = finite(submissionTime(response));
  return at === null ? now : Math.max(now, at);
}

function writtenForThisSubmission(response: Doc, grade: Doc): boolean {
  const at = submissionTime(response);
  if (at === undefined || at === null) return true;
  const submittedAt = finite(at);
  const gradedAt = finite(grade.updatedAt);
  return (
    submittedAt !== null &&
    gradedAt !== null &&
    gradedAt + GRADE_STAMP_SLACK_MS >= submittedAt
  );
}

export function quizGradeApplies(
  response: Doc,
  grade: Doc | null | undefined
): grade is Doc {
  if (!isRecord(grade)) return false;
  if (response.status !== 'completed') return false;
  const attempt = finite(response.completedAttempts) ?? 0;
  if (grade.attempt !== attempt) return false;
  return writtenForThisSubmission(response, grade);
}

function representativeIndexes(answers: unknown[]): Map<string, number> {
  const best = new Map<string, { index: number; take: number }>();
  answers.forEach((a, index) => {
    if (!isRecord(a) || typeof a.questionId !== 'string') return;
    const take = finite(a.takeIndex) ?? 0;
    const prev = best.get(a.questionId);
    if (!prev || take >= prev.take) best.set(a.questionId, { index, take });
  });
  return new Map([...best].map(([id, b]) => [id, b.index]));
}

function withVerdicts(answers: unknown, isCorrect: Doc): unknown[] | null {
  if (!Array.isArray(answers)) return null;
  const list = answers as unknown[];
  const representative = representativeIndexes(list);
  let added = false;
  const out = list.map((a, index) => {
    if (!isRecord(a) || typeof a.questionId !== 'string') return a;
    if (representative.get(a.questionId) !== index) return a;
    if (has(a, 'isCorrect')) return a;
    const verdict = isCorrect[a.questionId];
    if (typeof verdict !== 'boolean') return a;
    added = true;
    return { ...a, isCorrect: verdict };
  });
  return added ? out : null;
}

function has(doc: Doc, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(doc, key);
}

function missingKeys(own: unknown, fromGrade: Doc): Doc | null {
  const base = isRecord(own) ? own : {};
  const added = Object.entries(fromGrade).filter(([key]) => !has(base, key));
  return added.length > 0 ? { ...base, ...Object.fromEntries(added) } : null;
}

export function readQuizGrade<T extends object>(
  own: T,
  grade: Doc | null | undefined
): T {
  const response = own as Doc;
  if (!quizGradeApplies(response, grade)) return own;
  const patch: Doc = {};
  if (!has(response, 'score') && finite(grade.score) !== null)
    patch.score = grade.score;
  if (!has(response, 'scorePoints') && isRecord(grade.scorePoints))
    patch.scorePoints = grade.scorePoints;
  const grading = isRecord(grade.grading)
    ? missingKeys(response.grading, grade.grading)
    : null;
  if (grading) patch.grading = grading;
  const answers =
    !has(response, 'score') && isRecord(grade.isCorrect)
      ? withVerdicts(response.answers, grade.isCorrect)
      : null;
  if (answers) patch.answers = answers;
  return Object.keys(patch).length > 0 ? { ...own, ...patch } : own;
}
