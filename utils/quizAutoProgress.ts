import type { QuizResponse } from '@/types';

export function everyoneAnsweredQuestion(
  responses: readonly Pick<QuizResponse, 'status' | 'answers'>[],
  questionId: string
): boolean {
  const taking = responses.filter((r) => r.status !== 'completed');
  return (
    taking.length > 0 &&
    taking.every((r) =>
      r.answers.some((a) => a.questionId === questionId && a.status !== 'draft')
    )
  );
}
