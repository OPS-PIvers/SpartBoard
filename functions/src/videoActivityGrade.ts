// Ports of gradeVideoActivityAnswer and toVideoActivityPublicQuestion; videoActivity{Grade,Public}.cases.json pin both sides.

export interface VaKeyQuestion {
  id: string;
  type?: string;
  text?: string;
  timestamp?: number;
  correctAnswer?: string;
  incorrectAnswers?: string[];
  acceptableVariants?: string[];
  allowPartialCredit?: boolean;
  points?: number;
  imageDriveFileId?: string;
}

export interface VaPublicQuestion {
  id: string;
  timestamp: number;
  text: string;
  type: string;
  options?: string[];
  imageDriveFileId?: string;
}

export const normalize = (s: string): string =>
  s
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/ё/g, 'е')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

const splitKey = (s: string): string[] =>
  s
    .split('|')
    .map(normalize)
    .filter((x) => x.length > 0);

export interface VaManualGrade {
  pointsAwarded?: unknown;
  excused?: unknown;
}

/** SA has no key: it counts as answered and is right only once the teacher marks full points. */
export const isVaShortAnswer = (q: { type?: unknown }): boolean =>
  q.type === 'SA';

export function gradeVaAnswer(
  q: VaKeyQuestion,
  answer: string,
  grade?: VaManualGrade
): boolean {
  const type = q.type ?? 'MC';
  const correct = q.correctAnswer ?? '';
  if (type === 'SA') {
    if (!grade || grade.excused === true) return false;
    const max = q.points ?? 1;
    const raw = Number(grade.pointsAwarded);
    const earned = Math.min(max, Math.max(0, Number.isFinite(raw) ? raw : 0));
    return max > 0 && earned >= max;
  }
  if (type === 'MC') {
    const key = normalize(correct);
    return key.length > 0 && key === normalize(answer);
  }
  if (type === 'FIB') {
    const given = normalize(answer);
    return [correct, ...(q.acceptableVariants ?? [])]
      .map(normalize)
      .some((a) => a.length > 0 && a === given);
  }
  if (type === 'MA') {
    const key = new Set(splitKey(correct));
    const given = new Set(splitKey(answer));
    return (
      key.size > 0 &&
      given.size === key.size &&
      [...given].every((g) => key.has(g))
    );
  }
  return false;
}

/** Points for an auto-graded VA answer; choose-all partial credit is (right picks - wrong picks) / right, floored at 0. */
export function gradeVaPoints(
  q: VaKeyQuestion,
  answer: string,
  partialCredit: boolean
): { isCorrect: boolean; fraction: number } {
  const isCorrect = gradeVaAnswer(q, answer);
  if (isCorrect || q.type !== 'MA' || !partialCredit) {
    return { isCorrect, fraction: isCorrect ? 1 : 0 };
  }
  const key = new Set(splitKey(q.correctAnswer ?? ''));
  if (key.size === 0) return { isCorrect, fraction: 0 };
  const given = new Set(splitKey(answer));
  const right = [...given].filter((g) => key.has(g)).length;
  const raw = (right - (given.size - right)) / key.size;
  return { isCorrect, fraction: Math.max(0, Math.min(1, raw)) };
}

function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** A Drive file id as Drive issues them; anything else is never shown to students. */
export const isDriveFileId = (v: unknown): v is string =>
  typeof v === 'string' && /^[\w-]{10,200}$/.test(v);

// Mirror of utils/videoActivityPublicQuestions.ts toVideoActivityPublicQuestion.
export function toVaPublicQuestion(q: VaKeyQuestion): VaPublicQuestion {
  const type = q.type ?? 'MC';
  const base: VaPublicQuestion = {
    id: q.id,
    timestamp: typeof q.timestamp === 'number' ? q.timestamp : 0,
    text: q.text ?? '',
    type,
    ...(isDriveFileId(q.imageDriveFileId)
      ? { imageDriveFileId: q.imageDriveFileId }
      : {}),
  };
  const incorrect = (q.incorrectAnswers ?? []).filter(
    (s) => typeof s === 'string' && s.length > 0
  );
  if (type === 'MC') {
    base.options = shuffled([
      ...(q.correctAnswer ? [q.correctAnswer] : []),
      ...incorrect,
    ]);
  } else if (type === 'MA') {
    const correct = (q.correctAnswer ?? '')
      .split('|')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    base.options = shuffled(Array.from(new Set([...correct, ...incorrect])));
  }
  return base;
}

/** True when stored questions still carry their key. */
export const hasEmbeddedKey = (questions: unknown): boolean =>
  Array.isArray(questions) &&
  questions.some(
    (q) =>
      typeof q === 'object' &&
      q !== null &&
      typeof (q as VaKeyQuestion).correctAnswer === 'string'
  );

export function dedupeById<T extends { id: string }>(questions: T[]): T[] {
  const seen = new Set<string>();
  return questions.filter((q) => {
    if (seen.has(q.id)) return false;
    seen.add(q.id);
    return true;
  });
}

export interface VaAnswerRules {
  showResult: boolean;
  revealAnswer: boolean;
  requireCorrectAnswer: boolean;
}

const asRecord = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};

/** Port of videoActivityAnswerRules (utils/videoActivityAnswerRules.ts); videoActivityAnswerRules.cases.json pins both. */
export function vaAnswerRules(
  settings: unknown,
  sessionOptions: unknown
): VaAnswerRules {
  const requireCorrect = asRecord(settings).requireCorrectAnswer !== false;
  const o = asRecord(sessionOptions);
  if (o.answerRulesSet !== true)
    return {
      showResult: true,
      revealAnswer: true,
      requireCorrectAnswer: requireCorrect,
    };
  const showResult = o.showResultToStudent !== false;
  return {
    showResult,
    revealAnswer: showResult && o.showCorrectAnswerToStudent !== false,
    requireCorrectAnswer:
      requireCorrect && showResult && o.showCorrectAnswerToStudent !== false,
  };
}
