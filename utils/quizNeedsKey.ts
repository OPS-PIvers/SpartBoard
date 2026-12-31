import { isFreeResponseType, type QuizData, type QuizQuestion } from '@/types';
import { multiAnswerCorrectOptions } from './quizMultiAnswer';
import { notScoredQuestionIds } from './quizSectionScoring';
import { parseCategorizeAnswer } from '@/functions/src/shared/quizCategorize';
import { isMultiBlank, splitBlanks } from './quizFibBlanks';

export function questionNeedsKey(q: QuizQuestion): boolean {
  return !!q.needsKey && isMissingKey(q);
}

function isMissingKey(q: QuizQuestion): boolean {
  if (isFreeResponseType(q.type)) return false;
  if (q.type === 'MA')
    return multiAnswerCorrectOptions(q.correctAnswer).length === 0;
  if (q.type === 'Categorize')
    return parseCategorizeAnswer(q.correctAnswer).every((p) => !p.category);
  if (isMultiBlank(q))
    return splitBlanks(q.correctAnswer).some((a) => !a.trim());
  return !q.correctAnswer?.trim();
}

export function flagMissingKeys(quiz: QuizData): QuizData {
  let changed = false;
  const unscored = notScoredQuestionIds(quiz);
  const questions = quiz.questions.map((q) => {
    if (q.needsKey || unscored.has(q.id) || !isMissingKey(q)) return q;
    changed = true;
    return { ...q, needsKey: true };
  });
  return changed ? { ...quiz, questions } : quiz;
}

export function missingKeyNumbers(
  questions: readonly QuizQuestion[],
  unscored: ReadonlySet<string> = new Set()
): number[] {
  return questions.flatMap((q, i) =>
    isMissingKey(q) && !unscored.has(q.id) ? [i + 1] : []
  );
}

export function countQuestionsNeedingKey(
  questions: readonly QuizQuestion[],
  unscored: ReadonlySet<string> = new Set()
): number {
  return questions.reduce(
    (n, q) => (questionNeedsKey(q) && !unscored.has(q.id) ? n + 1 : n),
    0
  );
}

export const quizNeedsKeyTotal = (
  quiz: Pick<QuizData, 'questions'> &
    Partial<Pick<QuizData, 'order' | 'sections'>>
): number =>
  countQuestionsNeedingKey(quiz.questions, notScoredQuestionIds(quiz));

export function clearSatisfiedNeedsKey(quiz: QuizData): QuizData {
  let changed = false;
  const questions = quiz.questions.map((q) => {
    if (!q.needsKey || questionNeedsKey(q)) return q;
    changed = true;
    const { needsKey: _needsKey, ...rest } = q;
    return rest;
  });
  return changed ? { ...quiz, questions } : quiz;
}

export const needsKeyMessage = (count: number): string =>
  count === 1
    ? '1 question still needs an answer. Open the quiz and fill it in before you assign.'
    : `${count} questions still need an answer. Open the quiz and fill them in before you assign.`;
