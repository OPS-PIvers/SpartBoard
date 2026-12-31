import { doc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type {
  QuizScoreVisibility,
  VideoActivityResponse,
  WrittenAnswerGrade,
} from '@/types';
import { gradeShowsResponses } from '@/hooks/quizAssignments/gradeDocs';
import { quizGradeStamp } from '@/functions/src/shared/readQuizGrade';
import {
  currentShortAnswerGrading,
  firstVaAnswers,
} from '@/utils/videoActivityGrading';
import { isVaResponseCompleted } from '@/utils/videoActivityState';

export const VA_GRADES_COLLECTION = 'grades';

export interface VaGradeDoc {
  score?: number;
  isCorrect?: Record<string, boolean>;
  grading?: Record<string, WrittenAnswerGrade>;
  verdictsWithheld?: true;
  attempt: number;
  updatedAt: number;
}

export const vaGradeRef = (sessionId: string, responseKey: string) =>
  doc(
    db,
    'video_activity_sessions',
    sessionId,
    VA_GRADES_COLLECTION,
    responseKey
  );

export const vaGradeStamp = (
  response: Pick<VideoActivityResponse, 'completedAt' | 'completedAttempts'>,
  now: number
): Pick<VaGradeDoc, 'attempt' | 'updatedAt'> => ({
  attempt: response.completedAttempts ?? 0,
  updatedAt: quizGradeStamp({ submittedAt: response.completedAt }, now),
});

export const vaGradeShowsResponses = (
  response: Pick<VideoActivityResponse, 'completedAt' | 'resultsOverride'>,
  classVisibility: QuizScoreVisibility | null | undefined,
  now: number
): boolean =>
  gradeShowsResponses(
    {
      status: isVaResponseCompleted(response) ? 'completed' : 'in-progress',
      resultsOverride: response.resultsOverride,
    },
    classVisibility,
    now
  );

export function vaGradeDoc(
  response: VideoActivityResponse,
  patch: Record<string, unknown>,
  classVisibility: QuizScoreVisibility,
  now: number
): VaGradeDoc {
  const next: VideoActivityResponse = { ...response, ...patch };
  const shows = vaGradeShowsResponses(next, classVisibility, now);
  const verdicts: Record<string, boolean> = {};
  if (shows)
    for (const [id, a] of firstVaAnswers(next.answers ?? []))
      if (typeof a.isCorrect === 'boolean') verdicts[id] = a.isCorrect;
  const grading = shows ? currentShortAnswerGrading(response) : undefined;
  return {
    ...(typeof next.score === 'number' ? { score: next.score } : {}),
    ...(Object.keys(verdicts).length > 0 ? { isCorrect: verdicts } : {}),
    ...(grading && Object.keys(grading).length > 0 ? { grading } : {}),
    ...(patch.verdictsWithheld === true
      ? { verdictsWithheld: true as const }
      : {}),
    ...vaGradeStamp(next, now),
  };
}
