import type * as admin from '../firebaseAdmin';
import { quizGradeRef } from '../quizGradeDocs';
import { readGuidedLearningGrade } from '../shared/readGuidedLearningGrade';
import { readQuizGrade } from '../shared/readQuizGrade';
import { readVideoActivityGrade } from '../shared/readVideoActivityGrade';
import type { GradeKind } from './types';

type Doc = Record<string, unknown>;

export const GRADE_READERS: Partial<
  Record<GradeKind, (response: Doc, grade: Doc | undefined) => Doc>
> = {
  quiz: readQuizGrade,
  'video-activity': readVideoActivityGrade,
  'guided-learning': readGuidedLearningGrade,
};

export interface ResponseDoc {
  id: string;
  data: Doc;
}

export async function withGradeDocs(
  db: admin.firestore.Firestore,
  kind: GradeKind,
  sessionRef: admin.firestore.DocumentReference,
  responses: (ResponseDoc | null)[]
): Promise<(ResponseDoc | null)[]> {
  const read = GRADE_READERS[kind];
  const found = responses.filter((r): r is ResponseDoc => r !== null);
  if (!read || found.length === 0) return responses;
  const grades = await db.getAll(
    ...found.map((r) => quizGradeRef(sessionRef, r.id))
  );
  const merged = new Map(
    found.map((r, i) => [r, read(r.data, grades[i]?.data())])
  );
  return responses.map((r) =>
    r === null ? null : { id: r.id, data: merged.get(r) ?? r.data }
  );
}
