// Mirrors utils/quizAnswerVerdict.ts: verdict fields a grader writes on a quiz answer.

const norm = (s: string): string =>
  s.trim().toLowerCase().replace(/\s+/g, ' ').replace(/ё/g, 'е');

const parts = (value: string): string[] =>
  (value ?? '').split('|').filter((s) => s.trim().length > 0);

export interface AnswerVerdictFields {
  isCorrect?: boolean;
  earnedPoints?: number;
  possiblePoints?: number;
  rightPicks?: string[];
}

/** The answer with every verdict field removed. */
export function withoutAnswerVerdict<T extends AnswerVerdictFields>(
  a: T
): Omit<T, keyof AnswerVerdictFields> {
  const {
    isCorrect: _c,
    earnedPoints: _e,
    possiblePoints: _p,
    rightPicks: _r,
    ...rest
  } = a;
  void _c;
  void _e;
  void _p;
  void _r;
  return rest;
}

/** Verdict fields for one graded answer; points only once the answer has a final grade. */
export function answerVerdict(
  question: { type: string; correctAnswer?: string | null },
  studentAnswer: string,
  grade: {
    isCorrect: boolean;
    pointsEarned: number;
    pointsMax: number;
    state?: string;
  },
  withPoints = true
): AnswerVerdictFields {
  const out: AnswerVerdictFields = { isCorrect: grade.isCorrect };
  if (grade.state === 'awaiting-grade' || !withPoints) return out;
  out.earnedPoints = Math.round(grade.pointsEarned * 100) / 100;
  out.possiblePoints = Math.round(grade.pointsMax * 100) / 100;
  if (question.type === 'MA' && typeof question.correctAnswer === 'string') {
    const key = new Set(parts(question.correctAnswer).map(norm));
    const picks = (studentAnswer ?? '').split('|').filter((p) => p.length > 0);
    const right = picks.filter((p) => key.has(norm(p)));
    // Picks that cover every right option plus extras would list the whole key.
    if (!(right.length >= key.size && picks.length > right.length))
      out.rightPicks = right;
  }
  return out;
}
