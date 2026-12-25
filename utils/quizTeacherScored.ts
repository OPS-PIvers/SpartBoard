import {
  NOT_CHOSEN,
  type QuizQuestion,
  type QuizResponseAnswer,
  type QuizSessionSection,
} from '@/types';
import { selectRepresentativeAnswers } from '@/utils/answerTakeOrdering';
import {
  countAnsweredQuestions,
  countStudentAnswered,
  type CompletenessAnswer,
} from '@/utils/quizCompleteness';
import {
  chosenQuestionIds,
  servedSectionQuestionIds,
} from '@/utils/quizSections';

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

export function studentAnsweredCount(
  session:
    | (NonNullable<Parameters<typeof answeredElsewhereIds>[0]> & {
        sections?: readonly QuizSessionSection[];
      })
    | null
    | undefined,
  answers: (CompletenessAnswer & Pick<QuizResponseAnswer, 'answer'>)[],
  servedIds: readonly string[],
  servedTotal = servedIds.length
): { answered: number; total: number } {
  if (servedIds.length === 0)
    return {
      answered: countStudentAnswered(
        answers,
        [],
        session?.paperWrittenQuestionIds
      ),
      total: servedTotal,
    };
  const teacherScored = new Set(
    (session?.publicQuestions ?? []).filter(isTeacherScored).map((q) => q.id)
  );
  const beyondChoice = new Set(
    (session?.sections ?? []).flatMap((section) => {
      const required = new Set(chosenQuestionIds(section, answers, servedIds));
      return servedSectionQuestionIds(section, servedIds).filter(
        (id) => !required.has(id)
      );
    })
  );
  const own = servedIds.filter(
    (id) => !teacherScored.has(id) && !beyondChoice.has(id)
  );
  return {
    answered: countAnsweredQuestions(
      answers,
      own,
      session?.paperWrittenQuestionIds
    ),
    total: servedTotal - (servedIds.length - own.length),
  };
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
