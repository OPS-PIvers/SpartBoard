import {
  multiAnswerCorrectOptions,
  parseMultiAnswer,
} from '@/utils/quizMultiAnswer';

const norm = (s: string) =>
  s.trim().toLowerCase().replace(/\s+/g, ' ').replace(/ё/g, 'е');

export interface AnswerVerdictFields {
  isCorrect?: boolean;
  earnedPoints?: number;
  possiblePoints?: number;
  rightPicks?: string[];
}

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
    const key = new Set(
      multiAnswerCorrectOptions(question.correctAnswer).map(norm)
    );
    const picks = parseMultiAnswer(studentAnswer);
    const right = picks.filter((p) => key.has(norm(p)));
    if (picks.length <= key.size) out.rightPicks = right;
  }
  return out;
}
