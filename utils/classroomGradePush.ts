import { roundScore } from '@/utils/formatScore';
import { httpsCallable, type Functions } from 'firebase/functions';
import type { FibGradingContext } from '@/utils/quizFibAnswers';
import {
  getEarnedPoints,
  canScoreResponse,
  hasNothingScored,
  isResponseAwaitingGrade,
} from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import { questionPointsFor } from '@/utils/mediaGrading';
import { awaitingSkippedNote } from '@/utils/ltiGradePush';
import { awardFor } from '@/utils/quizSectionScoring';
import { dedupeQuestionsById } from '@/utils/quizMaxPoints';
import type { QuizQuestion, QuizResponse } from '@/types';

export interface ClassroomGradeEntry {
  pseudonymUid: string;
  pointsEarned: number;
}

export function buildQuizClassroomGradeEntries(
  responses: QuizResponse[],
  questions: QuizQuestion[],
  maxPoints: number,
  fibGrading?: FibGradingContext | null,
  paperWrittenQuestionIds?: readonly string[]
): ClassroomGradeEntry[] {
  const dedupedQuestions = dedupeQuestionsById(questions);
  const denominatorFor = (r: QuizResponse): number =>
    dedupedQuestions.reduce((s, q) => s + questionPointsFor(q, r), awardFor(r));
  return responses
    .filter(
      (r) =>
        r.status === 'completed' &&
        !!r.studentUid &&
        canScoreResponse(r, dedupedQuestions) &&
        !hasNothingScored(r, dedupedQuestions) &&
        !isResponseAwaitingGrade(r, dedupedQuestions, paperWrittenQuestionIds)
    )
    .map((r) => {
      const rawPoints = getEarnedPoints(
        r,
        dedupedQuestions,
        undefined,
        fibGrading
      );
      const earned = Number.isFinite(rawPoints) ? rawPoints : 0;
      const currentTotal = denominatorFor(r);
      const scaled = currentTotal > 0 ? (earned / currentTotal) * maxPoints : 0;
      return {
        pseudonymUid: r.studentUid,
        pointsEarned: Math.max(0, Math.min(maxPoints, roundScore(scaled))),
      };
    });
}

export interface PushClassroomGradesArgs {
  courseId: string;
  itemId: string;
  attachmentId: string;
  accessToken: string;
  grades?: ClassroomGradeEntry[];
  source?: 'final-scores';
  sessionId?: string;
  kind?: 'quiz' | 'va';
  scopeUids?: string[];
  maxPoints?: number;
}

export interface ClassroomGradeResult {
  pseudonymUid: string;
  ok: boolean;
  status?: number;
  reason?: string;
}

export interface PushClassroomGradesData {
  results: ClassroomGradeResult[];
  pushed: number;
  skipped: number;
  failed: number;
  awaiting?: number;
}

export async function pushClassroomGradesForAssignment(
  functions: Functions,
  args: PushClassroomGradesArgs
): Promise<PushClassroomGradesData> {
  const callable = httpsCallable<
    PushClassroomGradesArgs,
    PushClassroomGradesData
  >(functions, 'pushClassroomGradesForAssignment');
  const { data } = await callable(args);
  return data;
}

export async function pushClassroomFinalGradesForAssignment(
  functions: Functions,
  args: PushClassroomGradesArgs
): Promise<PushClassroomGradesData> {
  const callable = httpsCallable<
    PushClassroomGradesArgs,
    PushClassroomGradesData
  >(functions, 'pushClassroomFinalGradesForAssignment');
  const { data } = await callable(args);
  return data;
}

export function formatGradePushToast(data: PushClassroomGradesData): string {
  const parts = [
    `Pushed ${data.pushed} grade${data.pushed === 1 ? '' : 's'} to Google Classroom.`,
  ];
  if (data.skipped > 0) {
    parts.push(`${data.skipped} skipped — not opened in Classroom yet.`);
  }
  if (data.failed > 0) {
    parts.push(
      `${data.failed} failed to push — check your connection and try again.`
    );
  }
  return parts.join(' ') + awaitingSkippedNote(data.awaiting);
}
