type Doc = Record<string, unknown>;

export interface QuizGradeWriteTimes {
  responseAt?: number | null;
  gradeAt?: number | null;
}

const isRecord = (v: unknown): v is Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const finite = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

export function quizGradeApplies(
  response: Doc,
  grade: Doc | null | undefined,
  times: QuizGradeWriteTimes = {}
): grade is Doc {
  if (!isRecord(grade)) return false;
  if (response.status !== 'completed') return false;
  const attempt = finite(response.completedAttempts) ?? 0;
  if (grade.attempt !== attempt) return false;
  const responseAt = finite(times.responseAt);
  if (responseAt === null) return true;
  const gradeAt = finite(times.gradeAt) ?? finite(grade.updatedAt);
  return gradeAt !== null && gradeAt >= responseAt;
}

function withVerdicts(answers: unknown, isCorrect: Doc): unknown {
  if (!Array.isArray(answers)) return answers;
  return (answers as unknown[]).map((a) => {
    if (!isRecord(a) || typeof a.questionId !== 'string') return a;
    const verdict = isCorrect[a.questionId];
    return typeof verdict === 'boolean' ? { ...a, isCorrect: verdict } : a;
  });
}

export function readQuizGrade(
  response: Doc,
  grade: Doc | null | undefined,
  times: QuizGradeWriteTimes = {}
): Doc {
  if (!quizGradeApplies(response, grade, times)) return response;
  const out: Doc = { ...response };
  if (finite(grade.score) !== null) out.score = grade.score;
  if (isRecord(grade.scorePoints)) out.scorePoints = grade.scorePoints;
  if (isRecord(grade.grading))
    out.grading = {
      ...(isRecord(response.grading) ? response.grading : {}),
      ...grade.grading,
    };
  if (isRecord(grade.isCorrect))
    out.answers = withVerdicts(response.answers, grade.isCorrect);
  return out;
}
