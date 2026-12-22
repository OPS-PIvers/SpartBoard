import { deleteField, doc, FieldPath, writeBatch } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type {
  QuizResponse,
  QuizResponseAnswer,
  QuizScorePoints,
  QuizScoreVisibility,
  WrittenAnswerGrade,
} from '@/types';
import {
  QUIZ_SESSIONS_COLLECTION,
  RESPONSES_COLLECTION,
} from '@/hooks/quizSession/collections';
import {
  activeResultsOverride,
  visibilityShowsResponses,
} from '@/utils/quizResultsVisibility';
import { wellFormedAnswers } from '@/utils/quizResponseShape';
import type { PublishGrade } from './publishGrading';

export const QUIZ_GRADES_COLLECTION = 'grades';

export interface QuizGradeDoc {
  score?: number;
  scorePoints?: QuizScorePoints;
  isCorrect?: Record<string, boolean>;
  grading?: Record<string, WrittenAnswerGrade>;
  attempt: number;
  updatedAt: number;
}

export type GradeWrite =
  | { ref: ReturnType<typeof doc>; data: QuizGradeDoc | null }
  | { ref: ReturnType<typeof doc>; clearPublished: true };

export const clearPublishedGrade = () => ({
  isCorrect: deleteField(),
  grading: deleteField(),
});

export const gradeStampFor = (
  next: { submittedAt?: number | null },
  now: number
): number =>
  typeof next.submittedAt === 'number' && Number.isFinite(next.submittedAt)
    ? Math.max(now, next.submittedAt)
    : now;

export const quizGradeRef = (sessionId: string, responseKey: string) =>
  doc(
    db,
    QUIZ_SESSIONS_COLLECTION,
    sessionId,
    QUIZ_GRADES_COLLECTION,
    responseKey
  );

export function gradeShowsResponses(
  next: Pick<QuizResponse, 'status' | 'resultsOverride'>,
  classVisibility: QuizScoreVisibility | null | undefined,
  now: number
): boolean {
  if (next.status !== 'completed') return false;
  const override = activeResultsOverride(next.resultsOverride, now);
  if (override?.mode === 'hidden') return false;
  return (
    visibilityShowsResponses(classVisibility) ||
    (override?.mode === 'shown' &&
      visibilityShowsResponses(override.visibility))
  );
}

function verdictMap(
  answers: readonly QuizResponseAnswer[] | undefined
): Record<string, boolean> | null {
  const out: Record<string, boolean> = {};
  for (const a of wellFormedAnswers(answers))
    if (typeof a.isCorrect === 'boolean') out[a.questionId] = a.isCorrect;
  return Object.keys(out).length > 0 ? out : null;
}

export function quizGradeDoc(
  next: Pick<
    QuizResponse,
    | 'status'
    | 'resultsOverride'
    | 'score'
    | 'scorePoints'
    | 'answers'
    | 'grading'
    | 'completedAttempts'
  > &
    Partial<Pick<QuizResponse, 'submittedAt'>>,
  graded: Pick<PublishGrade, 'score' | 'points'> | null,
  classVisibility: QuizScoreVisibility | null | undefined,
  now: number
): QuizGradeDoc {
  const score = graded ? graded.score : next.score;
  const points = graded ? graded.points : next.scorePoints;
  const shows = gradeShowsResponses(next, classVisibility, now);
  const isCorrect = shows ? verdictMap(next.answers) : null;
  const grading =
    shows && next.grading && Object.keys(next.grading).length > 0
      ? next.grading
      : null;
  return {
    ...(typeof score === 'number' ? { score } : {}),
    ...(points ? { scorePoints: points } : {}),
    ...(isCorrect ? { isCorrect } : {}),
    ...(grading ? { grading } : {}),
    attempt: next.completedAttempts ?? 0,
    updatedAt: gradeStampFor(next, now),
  };
}

export async function writeQuizGrading(opts: {
  sessionId: string;
  responseKey: string;
  gradingKey: string;
  grade: WrittenAnswerGrade | null;
  response:
    | (Pick<QuizResponse, 'status' | 'resultsOverride' | 'completedAttempts'> &
        Partial<Pick<QuizResponse, 'submittedAt'>>)
    | undefined;
  classVisibility: QuizScoreVisibility | null | undefined;
}): Promise<void> {
  const now = Date.now();
  const value = opts.grade ?? deleteField();
  const batch = writeBatch(db);
  batch.update(
    doc(
      db,
      QUIZ_SESSIONS_COLLECTION,
      opts.sessionId,
      RESPONSES_COLLECTION,
      opts.responseKey
    ),
    new FieldPath('grading', opts.gradingKey),
    value
  );
  if (
    opts.response &&
    gradeShowsResponses(opts.response, opts.classVisibility, now)
  )
    batch.set(
      quizGradeRef(opts.sessionId, opts.responseKey),
      {
        grading: { [opts.gradingKey]: value },
        attempt: opts.response.completedAttempts ?? 0,
        updatedAt: gradeStampFor(opts.response, now),
      },
      { merge: true }
    );
  await batch.commit();
}
