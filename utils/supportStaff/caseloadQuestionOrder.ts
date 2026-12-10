import type { QuizQuestion, QuizResponse } from '@/types';
import { orderServedQuestions } from '@/utils/questionBanks';
import { shuffleForStudent } from '@/utils/quizLiveView';
import type { CaseloadQuestionOrder } from '@/utils/supportStaff/caseload';

/** The questions in the order this student's device shows them, so staff and student count the same way. */
export function inStudentOrder(
  questions: QuizQuestion[],
  response: Pick<
    QuizResponse,
    'studentUid' | 'completedAttempts' | 'servedQuestionIds'
  >,
  order: CaseloadQuestionOrder | null | undefined
): QuizQuestion[] {
  if (!order || order.questions.length === 0) return questions;
  const drawn = response.servedQuestionIds;
  const served = drawn?.length
    ? orderServedQuestions(order.questions, drawn)
    : order.questions;
  const ordered = order.shuffle
    ? shuffleForStudent(served, response, order.sections)
    : served;
  const rank = new Map(ordered.map((q, i) => [q.id, i] as const));
  // A question the order doesn't know keeps its place after the known ones.
  return questions
    .map((q, i) => ({ q, r: rank.get(q.id) ?? ordered.length + i }))
    .sort((a, b) => a.r - b.r)
    .map(({ q }) => q);
}
