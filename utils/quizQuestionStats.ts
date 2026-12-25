import { questionForResponse } from '@/utils/quizCalcResponse';
import {
  isFreeResponseType,
  type ArtifactSlot,
  type GradeResult,
  type QuizQuestion,
  type QuizResponse,
  type QuizResponseAnswer,
} from '@/types';
import { NOT_CHOSEN } from '@/types';
import {
  gradeAnswer,
  isWrittenAnswerAwaitingGrade,
  paperAnswerFor,
} from '@/hooks/useQuizSession';
import { gradingPaperTranscript } from '@/utils/paperWritten';
import {
  fibAnswersForResponse,
  type FibGradingContext,
} from '@/utils/quizFibAnswers';
import { gradableAnswers } from '@/utils/quizTeacherScored';
import {
  applyMediaSlots,
  collectMediaSlots,
  isQuestionExcused,
  readSlotGrade,
  scoringGradeFor,
} from '@/utils/mediaGrading';
import { isNotScoredFor } from '@/utils/quizSectionScoring';

export interface QuestionStat {
  answered: number;
  autoTotal: number;
  correct: number;
  noAnswer: number;
  manualTotal: number;
  graded: number;
  scoredCount: number;
  ratioSum: number;
  averagePct: number | null;
}

export type QuestionGradeFn = (
  question: QuizQuestion,
  studentAnswer: string,
  response: QuizResponse
) => GradeResult;

export function gradeQuestionForResponse(
  question: QuizQuestion,
  studentAnswer: string,
  response: QuizResponse,
  fibGrading?: FibGradingContext | null
): GradeResult {
  const manualGrade = scoringGradeFor(response.grading, question);
  return applyMediaSlots(
    question,
    response,
    gradeAnswer(
      questionForResponse(question, response, fibGrading),
      studentAnswer,
      manualGrade,
      fibAnswersForResponse(fibGrading, response, question.id),
      gradingPaperTranscript(
        question,
        response,
        paperAnswerFor(response, question.id)
      )
    )
  );
}

export function makeQuestionGradeFn(
  fibGrading?: FibGradingContext | null
): QuestionGradeFn {
  return (question, studentAnswer, response) =>
    gradeQuestionForResponse(question, studentAnswer, response, fibGrading);
}

function isFullyGraded(
  question: QuizQuestion,
  response: QuizResponse,
  slot?: ArtifactSlot
): boolean {
  const grade = readSlotGrade(response.grading, question.id, slot);
  return !!grade && !isWrittenAnswerAwaitingGrade(question, '', grade);
}

function emptyStat(): QuestionStat {
  return {
    answered: 0,
    autoTotal: 0,
    correct: 0,
    noAnswer: 0,
    manualTotal: 0,
    graded: 0,
    scoredCount: 0,
    ratioSum: 0,
    averagePct: null,
  };
}

function openedQuiz(response: QuizResponse): boolean {
  return response.answers.some((a) => a.unresponded !== 'abandoned');
}

const NONE_UNSHOWN: ReadonlySet<string> = new Set();

function servedTo(response: QuizResponse, questionId: string): boolean {
  const served = response.servedQuestionIds;
  return !served?.length || served.includes(questionId);
}

export function blankCountsAsZero(
  question: QuizQuestion,
  response: QuizResponse,
  entry: QuizResponseAnswer | undefined,
  unshown: ReadonlySet<string> = NONE_UNSHOWN
): boolean {
  if (entry && !entry.unresponded) return false;
  if (unshown.has(question.id)) return false;
  if (entry?.unresponded === 'paper-unclear') return false;
  if (response.status !== 'completed' || !openedQuiz(response)) return false;
  if (!servedTo(response, question.id)) return false;
  if (response[NOT_CHOSEN]?.includes(question.id)) return false;
  if (isNotScoredFor(response, question.id)) return false;
  if (isQuestionExcused(question, response)) return false;
  if (isFreeResponseType(question.type))
    return isFullyGraded(question, response);
  return true;
}

export function countBlankZeros(
  question: QuizQuestion,
  responses: readonly QuizResponse[],
  unshown: ReadonlySet<string> = NONE_UNSHOWN
): number {
  return responses.filter((r) =>
    blankCountsAsZero(
      question,
      r,
      gradableAnswers(r, [question]).get(question.id),
      unshown
    )
  ).length;
}

function addBlankZero(
  qStats: QuestionStat,
  question: QuizQuestion,
  response: QuizResponse,
  gradeFn: QuestionGradeFn
): void {
  const grade = gradeFn(question, '', response);
  qStats.noAnswer++;
  if (isFreeResponseType(question.type)) {
    qStats.manualTotal++;
    qStats.graded++;
  } else {
    qStats.autoTotal++;
    if (grade.isCorrect) qStats.correct++;
  }
  if (grade.excused || grade.state === 'awaiting-grade') return;
  if (grade.pointsMax <= 0) return;
  qStats.scoredCount++;
  qStats.ratioSum += grade.pointsEarned / grade.pointsMax;
}

export function computeQuestionStats(
  questions: QuizQuestion[],
  responses: QuizResponse[],
  gradeFn: QuestionGradeFn = gradeQuestionForResponse,
  blanks: 'zero' | 'skip' = 'zero',
  unshown: ReadonlySet<string> = NONE_UNSHOWN
): Map<string, QuestionStat> {
  const stats = new Map<string, QuestionStat>();
  const questionsById = new Map<string, QuizQuestion>();
  for (const q of questions) {
    if (stats.has(q.id)) continue;
    stats.set(q.id, emptyStat());
    questionsById.set(q.id, q);
  }

  for (const r of responses) {
    const representative = gradableAnswers(r, questionsById.values());
    questionsById.forEach((q, questionId) => {
      const qStats = stats.get(questionId);
      if (!qStats || r[NOT_CHOSEN]?.includes(questionId)) return;
      const entry = representative.get(questionId);
      if (!entry || entry.unresponded) {
        if (blanks === 'zero' && blankCountsAsZero(q, r, entry, unshown))
          addBlankZero(qStats, q, r, gradeFn);
        return;
      }
      qStats.answered++;

      const slots = q.recording ? collectMediaSlots(q, r) : [];
      const mediaPrimary = slots.some(
        (s) =>
          s.slot === 'primary' && (s.takes.length > 0 || s.captureUnavailable)
      );
      const manualPrimary = isFreeResponseType(q.type) || mediaPrimary;

      const grade = gradeFn(q, entry.answer, r);

      if (manualPrimary) {
        qStats.manualTotal++;
        if (isFullyGraded(q, r)) qStats.graded++;
      } else {
        qStats.autoTotal++;
        if (grade.isCorrect) qStats.correct++;
      }
      if (slots.some((s) => s.slot === 'addendum')) {
        qStats.manualTotal++;
        if (isFullyGraded(q, r, 'addendum')) qStats.graded++;
      }

      if (grade.excused || grade.state === 'awaiting-grade') return;
      if (grade.pointsMax <= 0) return;
      qStats.scoredCount++;
      qStats.ratioSum += grade.pointsEarned / grade.pointsMax;
    });
  }

  for (const s of stats.values()) {
    s.averagePct =
      s.scoredCount > 0 ? Math.round((s.ratioSum / s.scoredCount) * 100) : null;
  }
  return stats;
}
