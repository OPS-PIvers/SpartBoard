import type { QuizPublicQuestion } from '@/types';
import { partMembers } from '@/utils/quizPartGroups';

export function partAOf<Q extends { id: string; partGroup?: string }>(
  question: { id: string; partGroup?: string } | undefined,
  served: readonly Q[]
): Q | undefined {
  const first = partMembers(served, question?.partGroup)[0];
  return first && first.id !== question?.id ? first : undefined;
}

export function answerForReference(
  question: Pick<QuizPublicQuestion, 'id'>,
  pending: Readonly<Record<string, string>>,
  answers: readonly { questionId: string; answer?: string }[]
): string {
  if (question.id in pending) return pending[question.id];
  const saved = answers.filter((a) => a.questionId === question.id);
  return saved[saved.length - 1]?.answer ?? '';
}
