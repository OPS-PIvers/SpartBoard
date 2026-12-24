import type { QuizResponseAnswer } from '@/types';

export type CompletenessAnswer = Pick<
  QuizResponseAnswer,
  'questionId' | 'unresponded' | 'artifacts'
>;

function isCommittedEntry(answer: CompletenessAnswer): boolean {
  if (answer.unresponded) return false;
  const artifacts = answer.artifacts;
  if (!artifacts) return true;
  return artifacts.some((art) => art?.uploadState !== 'failed');
}

export function isQuestionAnswered(
  answers: CompletenessAnswer[],
  questionId: string
): boolean {
  return answers.some(
    (a) => a.questionId === questionId && isCommittedEntry(a)
  );
}

export function isQuestionOpen(
  answers: CompletenessAnswer[],
  questionId: string
): boolean {
  if (isQuestionAnswered(answers, questionId)) return false;
  return !answers.some((a) => a.questionId === questionId && a.unresponded);
}

export function listOpenQuestions(
  answers: CompletenessAnswer[],
  questionIds: string[]
): string[] {
  return questionIds.filter((id) => isQuestionOpen(answers, id));
}

export function countOpenQuestions(
  answers: CompletenessAnswer[],
  questionIds: string[]
): number {
  return listOpenQuestions(answers, questionIds).length;
}

export function countAnsweredQuestions(
  answers: CompletenessAnswer[],
  questionIds: string[],
  paperWrittenQuestionIds?: readonly string[]
): number {
  return questionIds.filter(
    (id) =>
      paperWrittenQuestionIds?.includes(id) === true ||
      isQuestionAnswered(answers, id)
  ).length;
}

export function countStudentAnswered(
  answers: CompletenessAnswer[],
  loadedQuestionIds: string[],
  paperWrittenQuestionIds?: readonly string[]
): number {
  const ids =
    loadedQuestionIds.length > 0
      ? loadedQuestionIds
      : [
          ...new Set([
            ...answers.map((a) => a.questionId),
            ...(paperWrittenQuestionIds ?? []),
          ]),
        ];
  return countAnsweredQuestions(answers, ids, paperWrittenQuestionIds);
}
