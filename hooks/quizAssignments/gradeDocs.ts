import {
  deleteField,
  doc,
  FieldPath,
  getDoc,
  runTransaction,
  writeBatch,
} from 'firebase/firestore';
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
import { quizGradeApplies, quizGradeStamp } from '@/utils/readQuizGrade';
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
    Partial<Pick<QuizResponse, 'submittedAt' | 'turnIn'>>,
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
    updatedAt: quizGradeStamp(next, now),
  };
}

export async function writeQuizGrading(opts: {
  sessionId: string;
  responseKey: string;
  gradingKey: string;
  grade: WrittenAnswerGrade | null;
  response:
    | (Pick<QuizResponse, 'status' | 'resultsOverride' | 'completedAttempts'> &
        Partial<Pick<QuizResponse, 'submittedAt' | 'turnIn'>>)
    | undefined;
  classVisibility: QuizScoreVisibility | null | undefined;
}): Promise<void> {
  const now = Date.now();
  const value = opts.grade ?? deleteField();
  const responseRef = doc(
    db,
    QUIZ_SESSIONS_COLLECTION,
    opts.sessionId,
    RESPONSES_COLLECTION,
    opts.responseKey
  );
  const gradeRef = quizGradeRef(opts.sessionId, opts.responseKey);
  const gradingPath = new FieldPath('grading', opts.gradingKey);
  const response = opts.response;
  if (!response || !gradeShowsResponses(response, opts.classVisibility, now)) {
    const published = opts.grade
      ? null
      : await getDoc(gradeRef).catch(() => null);
    const publishedGrading = published?.data()
      ?.grading as QuizGradeDoc['grading'];
    const batch = writeBatch(db);
    batch.update(responseRef, gradingPath, value);
    if (publishedGrading?.[opts.gradingKey])
      batch.update(gradeRef, gradingPath, deleteField());
    await batch.commit();
    return;
  }
  const callerCopy = {
    status: response.status,
    completedAttempts: response.completedAttempts,
    submittedAt: response.submittedAt,
    turnIn: response.turnIn,
  };
  await runTransaction(db, async (tx) => {
    const fresh = await tx.get(responseRef).catch(() => null);
    const current = fresh?.exists() ? fresh.data() : callerCopy;
    const attempt: unknown = current.completedAttempts;
    const stamp = {
      attempt: typeof attempt === 'number' ? attempt : 0,
      updatedAt: quizGradeStamp(current, now),
    };
    const existing = await tx.get(gradeRef);
    const prior = existing.exists() ? existing.data() : undefined;
    tx.update(responseRef, gradingPath, value);
    if (prior && !quizGradeApplies(current, prior))
      tx.set(gradeRef, {
        ...(opts.grade ? { grading: { [opts.gradingKey]: opts.grade } } : {}),
        ...stamp,
      });
    else
      tx.set(
        gradeRef,
        { grading: { [opts.gradingKey]: value }, ...stamp },
        { merge: true }
      );
  });
}
