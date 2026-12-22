import type * as admin from './firebaseAdmin';
import { readQuizGrade } from './readQuizGrade';

type Doc = Record<string, unknown>;
type DocRef = admin.firestore.DocumentReference;

export const QUIZ_GRADES_COLLECTION = 'grades';

export interface QuizGradeDoc {
  score?: number;
  scorePoints?: unknown;
  isCorrect?: Record<string, boolean>;
  grading?: Doc;
  attempt: number;
  updatedAt: number;
}

const isRecord = (v: unknown): v is Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const showsResponses = (visibility: unknown): boolean =>
  visibility === 'score-and-responses' ||
  visibility === 'score-responses-and-answers';

export const quizGradeRef = (sessionRef: DocRef, responseKey: string): DocRef =>
  sessionRef.collection(QUIZ_GRADES_COLLECTION).doc(responseKey);

export function quizGradeShowsResponses(
  response: Doc,
  classVisibility: unknown,
  now: number
): boolean {
  if (response.status !== 'completed') return false;
  const raw = response.resultsOverride;
  const override =
    isRecord(raw) &&
    !(typeof raw.expiresAt === 'number' && raw.expiresAt <= now)
      ? raw
      : null;
  if (override?.mode === 'hidden') return false;
  return (
    showsResponses(classVisibility) ||
    (override?.mode === 'shown' && showsResponses(override.visibility))
  );
}

function verdictMap(answers: unknown): Record<string, boolean> | null {
  if (!Array.isArray(answers)) return null;
  const out: Record<string, boolean> = {};
  for (const a of answers as unknown[])
    if (
      isRecord(a) &&
      typeof a.questionId === 'string' &&
      typeof a.answer === 'string' &&
      typeof a.isCorrect === 'boolean'
    )
      out[a.questionId] = a.isCorrect;
  return Object.keys(out).length > 0 ? out : null;
}

export const gradeStampFor = (response: Doc, now: number): number =>
  typeof response.submittedAt === 'number' &&
  Number.isFinite(response.submittedAt)
    ? Math.max(now, response.submittedAt)
    : now;

export function quizGradeDoc(
  response: Doc,
  classVisibility: unknown,
  now: number
): QuizGradeDoc {
  const shows = quizGradeShowsResponses(response, classVisibility, now);
  const isCorrect = shows ? verdictMap(response.answers) : null;
  const grading =
    shows &&
    isRecord(response.grading) &&
    Object.keys(response.grading).length > 0
      ? response.grading
      : null;
  const attempt = response.completedAttempts;
  return {
    ...(typeof response.score === 'number' ? { score: response.score } : {}),
    ...(response.scorePoints ? { scorePoints: response.scorePoints } : {}),
    ...(isCorrect ? { isCorrect } : {}),
    ...(grading ? { grading } : {}),
    attempt: typeof attempt === 'number' ? attempt : 0,
    updatedAt: gradeStampFor(response, now),
  };
}

export function movedQuizGrade(
  grade: Doc,
  response: Doc,
  classVisibility: unknown,
  now: number
): Doc {
  const { isCorrect, grading, ...rest } = grade;
  const shows = quizGradeShowsResponses(response, classVisibility, now);
  return {
    ...rest,
    ...(shows && isCorrect !== undefined ? { isCorrect } : {}),
    ...(shows && grading !== undefined ? { grading } : {}),
    updatedAt: gradeStampFor(response, now),
  };
}

export interface QuizDocSnap {
  id: string;
  data: () => Doc | undefined;
}

export function readQuizGradeSnaps(
  response: QuizDocSnap,
  grade: QuizDocSnap | undefined
): Doc {
  return readQuizGrade(response.data() ?? {}, grade?.data());
}

export async function quizGradesOf(
  sessionRef: DocRef
): Promise<Map<string, QuizDocSnap>> {
  const snap = await sessionRef.collection(QUIZ_GRADES_COLLECTION).get();
  return new Map(snap.docs.map((d): [string, QuizDocSnap] => [d.id, d]));
}
