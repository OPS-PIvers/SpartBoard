import {
  NOT_CHOSEN,
  type QuizQuestion,
  type QuizResponseAnswer,
} from '@/types';
import { selectRepresentativeAnswers } from '@/utils/answerTakeOrdering';

interface ScorableQuestion {
  type?: string;
  teacherScored?: boolean;
}

export function isTeacherScored(question: ScorableQuestion): boolean {
  return question.type === 'free-response' && question.teacherScored === true;
}

export function answeredElsewhereIds(
  session:
    | {
        paperWrittenQuestionIds?: readonly string[];
        publicQuestions?: readonly (ScorableQuestion & { id: string })[];
      }
    | null
    | undefined
): string[] {
  return [
    ...(session?.paperWrittenQuestionIds ?? []),
    ...(session?.publicQuestions ?? [])
      .filter(isTeacherScored)
      .map((q) => q.id),
  ];
}

interface ScoredResponse {
  grading?: Record<string, unknown>;
  status?: string;
  servedQuestionIds?: string[];
  [NOT_CHOSEN]?: string[];
}

export function hasTeacherScoredEntry(
  question: ScorableQuestion & { id: string },
  response: ScoredResponse
): boolean {
  if (!isTeacherScored(question)) return false;
  const served = response.servedQuestionIds;
  if (served?.length && !served.includes(question.id)) return false;
  if (response[NOT_CHOSEN]?.includes(question.id)) return false;
  return response.status === 'completed' || !!response.grading?.[question.id];
}

export function gradableAnswers(
  response: ScoredResponse & { answers?: readonly QuizResponseAnswer[] },
  questions: Iterable<QuizQuestion>
): Map<string, QuizResponseAnswer> {
  const out = selectRepresentativeAnswers([...(response.answers ?? [])]);
  for (const question of questions) {
    const own = out.get(question.id);
    if ((!own || own.unresponded) && hasTeacherScoredEntry(question, response))
      out.set(question.id, {
        questionId: question.id,
        answer: '',
        answeredAt: 0,
      });
  }
  return out;
}
