import {
  isFreeResponseType,
  NOT_CHOSEN,
  type QuizQuestion,
  type QuizResponse,
} from '@/types';
import { awaitingGradeQuestionIds } from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import { isNotScoredFor } from '@/utils/quizSectionScoring';

export interface GraderAnswer {
  questionId: string;
  responseKey: string;
}

const countsFor = (response: QuizResponse, questionId: string): boolean => {
  const served = response.servedQuestionIds;
  return (
    (!served?.length || served.includes(questionId)) &&
    !response[NOT_CHOSEN]?.includes(questionId) &&
    !isNotScoredFor(response, questionId)
  );
};

export function firstUngradedAnswer(
  quiz: { questions: readonly QuizQuestion[] },
  responses: readonly QuizResponse[],
  studentUid: string,
  paperWrittenQuestionIds?: readonly string[]
): GraderAnswer | undefined {
  const response = responses.find((r) => r.studentUid === studentUid);
  if (!response) return undefined;
  const counted = quiz.questions.filter((q) => countsFor(response, q.id));
  const awaiting = awaitingGradeQuestionIds(
    response,
    counted,
    paperWrittenQuestionIds
  );
  const written = counted.filter((q) => isFreeResponseType(q.type));
  const question =
    counted.find((q) => awaiting.has(q.id)) ??
    written.find((q) => !response.grading?.[q.id]) ??
    written.at(0);
  return question
    ? {
        questionId: question.id,
        responseKey: response._responseKey ?? response.studentUid,
      }
    : undefined;
}
