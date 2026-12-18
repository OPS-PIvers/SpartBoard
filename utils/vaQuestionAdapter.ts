import type {
  QuizQuestion,
  QuizQuestionType,
  VideoActivityQuestion,
  VideoActivityQuestionType,
} from '@/types';
import { FIB_BLANK_SEP } from '@/utils/quizFibBlanks';

export const VA_EDITOR_TYPES: readonly QuizQuestionType[] = [
  'MC',
  'FIB',
  'MA',
  'free-response',
];

const toVaType = (t: QuizQuestionType): VideoActivityQuestionType | null =>
  t === 'MC' || t === 'FIB' || t === 'MA'
    ? t
    : t === 'free-response'
      ? 'SA'
      : null;

export function vaToQuizQuestion(q: VideoActivityQuestion): QuizQuestion {
  const { acceptableVariants, timestamp: _timestamp, type, ...rest } = q;
  return {
    ...rest,
    type: type === 'SA' ? 'free-response' : type,
    ...(acceptableVariants && acceptableVariants.length > 0
      ? { alternateAnswers: acceptableVariants }
      : {}),
  };
}

export function quizUpdatesToVa(
  updates: Partial<QuizQuestion>
): Partial<VideoActivityQuestion> | null {
  const type = updates.type === undefined ? undefined : toVaType(updates.type);
  if (type === null) return null;
  const out: Partial<VideoActivityQuestion> = {};
  if (type !== undefined) out.type = type;
  if ('text' in updates && updates.text !== undefined) out.text = updates.text;
  if ('correctAnswer' in updates && updates.correctAnswer !== undefined)
    out.correctAnswer = updates.correctAnswer.includes(FIB_BLANK_SEP)
      ? ''
      : updates.correctAnswer;
  if ('incorrectAnswers' in updates && updates.incorrectAnswers !== undefined)
    out.incorrectAnswers = updates.incorrectAnswers;
  if ('alternateAnswers' in updates)
    out.acceptableVariants = updates.alternateAnswers;
  if ('optionOrder' in updates) out.optionOrder = updates.optionOrder;
  if ('allowPartialCredit' in updates)
    out.allowPartialCredit = updates.allowPartialCredit;
  if ('points' in updates) out.points = updates.points;
  if ('timeLimit' in updates && updates.timeLimit !== undefined)
    out.timeLimit = updates.timeLimit;
  if ('targets' in updates) out.targets = updates.targets;
  if ('needsKey' in updates) out.needsKey = updates.needsKey;
  return out;
}
