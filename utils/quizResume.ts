import type { QuizResponseAnswer } from '@/types';

export function resumeQuestionIndex(
  questionIds: readonly string[],
  storedId: string | null,
  answers: readonly Pick<QuizResponseAnswer, 'questionId' | 'status'>[],
  noAnswerIds: readonly string[] = []
): number {
  if (questionIds.length === 0) return 0;
  const stored = storedId ? questionIds.indexOf(storedId) : -1;
  if (stored >= 0) return stored;
  const answered = new Set(
    answers.filter((a) => a.status !== 'draft').map((a) => a.questionId)
  );
  const lastAnswered = questionIds.reduce(
    (last, id, i) => (answered.has(id) ? i : last),
    -1
  );
  const passed = (id: string, i: number) =>
    answered.has(id) || (i < lastAnswered && noAnswerIds.includes(id));
  const firstOpen = questionIds.findIndex((id, i) => !passed(id, i));
  return firstOpen >= 0 ? firstOpen : questionIds.length - 1;
}
