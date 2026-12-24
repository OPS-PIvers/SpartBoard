import { questionForResponse } from '@/utils/quizCalcResponse';
import {
  isFreeResponseType,
  type ArtifactSlot,
  type GradeResult,
  type QuizQuestion,
  type QuizResponse,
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
  readSlotGrade,
  scoringGradeFor,
} from '@/utils/mediaGrading';

export interface QuestionStat {
  answered: number;
  autoTotal: number;
  correct: number;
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
    manualTotal: 0,
    graded: 0,
    scoredCount: 0,
    ratioSum: 0,
    averagePct: null,
  };
}

export function computeQuestionStats(
  questions: QuizQuestion[],
  responses: QuizResponse[],
  gradeFn: QuestionGradeFn = gradeQuestionForResponse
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
    representative.forEach((entry, questionId) => {
      const qStats = stats.get(questionId);
      const q = questionsById.get(questionId);
      if (!qStats || !q) return;
      if (entry.unresponded || r[NOT_CHOSEN]?.includes(questionId)) return;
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
