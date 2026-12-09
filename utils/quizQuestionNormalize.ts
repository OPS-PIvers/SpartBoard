import type { QuizData, QuizQuestionType, QuizSession } from '@/types';
import { paperRubricOf } from './rubricPoints';

const LEGACY_WRITTEN_TYPES = new Set(['short', 'essay']);

/** Maps the retired 'short'/'essay' values onto 'free-response'. */
export function normalizeLegacyQuestionType(type: string): QuizQuestionType {
  return LEGACY_WRITTEN_TYPES.has(type)
    ? 'free-response'
    : (type as QuizQuestionType);
}

/** Returns the same array reference when no question needed rewriting. */
export function normalizeQuizQuestions<T extends { type: string }>(
  questions: T[]
): T[];
export function normalizeQuizQuestions<T extends { type: string }>(
  questions: T[] | undefined
): T[] | undefined;
export function normalizeQuizQuestions<T extends { type: string }>(
  questions: T[] | null
): T[] | null;
export function normalizeQuizQuestions<T extends { type: string }>(
  questions: T[] | null | undefined
): T[] | null | undefined {
  if (!Array.isArray(questions)) return questions;
  let changed = false;
  const next = questions.map((q) => {
    const type = normalizeLegacyQuestionType(q?.type);
    if (!q || type === q.type) return q;
    changed = true;
    return { ...q, type };
  });
  return changed ? next : questions;
}

const RUBRIC_SNAPSHOT_KEYS = ['rubricSnapshot', 'modifiedRubricSnapshot'];

/** Shared imports: re-reads each rubric snapshot, dropping one that is malformed. */
export function normalizeSharedRubricSnapshots<T extends object>(
  questions: T[]
): T[] {
  return questions.map((q) => {
    if (!q || typeof q !== 'object') return q;
    const next = { ...q } as Record<string, unknown>;
    for (const key of RUBRIC_SNAPSHOT_KEYS) {
      if (!(key in next)) continue;
      const rubric = paperRubricOf(next[key]);
      if (rubric) next[key] = rubric;
      else delete next[key];
    }
    const level2 = next.modifiedLevel2;
    if (level2 && typeof level2 === 'object' && 'rubricSnapshot' in level2) {
      const { rubricSnapshot, ...rest } = level2 as Record<string, unknown>;
      const rubric = paperRubricOf(rubricSnapshot);
      next.modifiedLevel2 = rubric ? { ...rest, rubricSnapshot: rubric } : rest;
    }
    return next as T;
  });
}

/** Returns the same quiz reference when no question needed rewriting. */
export function normalizeQuizData(data: QuizData): QuizData {
  const questions = data?.questions;
  if (!Array.isArray(questions)) return data;
  const next = normalizeQuizQuestions(questions);
  return next === questions ? data : { ...data, questions: next };
}

/** Live session docs carry projected questions; same read-time mapping. */
export function normalizeQuizSession<T extends QuizSession | null | undefined>(
  session: T
): T {
  if (!session) return session;
  const next = normalizeQuizQuestions(session.publicQuestions);
  return next === session.publicQuestions
    ? session
    : { ...session, publicQuestions: next };
}
