import {
  deleteDoc,
  doc,
  type DocumentReference,
  type DocumentSnapshot,
  type Transaction,
  type WriteBatch,
} from 'firebase/firestore';
import type { QuizPublicQuestion, QuizSession } from '@/types';
import {
  MODIFICATION_LEVELS,
  modifiedLevelDoc,
  modifiedLevelDocId,
  QUIZ_MODIFIED_COLLECTION,
  servesModifiedVersion,
  withModifiedParts,
  withoutModifiedParts,
  type ModifiedLevelDoc,
  type ModifiedLevelDocs,
} from '@/functions/src/shared/quizModifiedLevelDocs';
import type { ModificationLevel } from '@/functions/src/shared/quizModificationLevels';

export const NEW_SESSIONS_HIDE_MODIFIED: boolean = false;

export const modifiedLevelRef = (
  sessionRef: DocumentReference,
  level: ModificationLevel
): DocumentReference =>
  doc(sessionRef, QUIZ_MODIFIED_COLLECTION, modifiedLevelDocId(level));

export const readsModifiedLevels = (
  session: Pick<QuizSession, 'modifiedHidden'> | null | undefined
): boolean => session?.modifiedHidden === true;

export async function readModifiedLevels(
  sessionRef: DocumentReference,
  session: Pick<QuizSession, 'modifiedHidden'>,
  read: (ref: DocumentReference) => Promise<DocumentSnapshot>
): Promise<ModifiedLevelDocs> {
  if (!readsModifiedLevels(session)) return {};
  const [level1, level2] = await Promise.all(
    MODIFICATION_LEVELS.map((level) =>
      read(modifiedLevelRef(sessionRef, level))
    )
  );
  return {
    1: level1.data() as ModifiedLevelDoc | undefined,
    2: level2.data() as ModifiedLevelDoc | undefined,
  };
}

export function writeModifiedLevels(
  writer: Pick<WriteBatch, 'set'> | Pick<Transaction, 'set'>,
  sessionRef: DocumentReference,
  questions: QuizPublicQuestion[],
  force = false
): void {
  if (!force && !servesModifiedVersion(questions)) return;
  for (const level of MODIFICATION_LEVELS)
    (writer as Pick<WriteBatch, 'set'>).set(
      modifiedLevelRef(sessionRef, level),
      modifiedLevelDoc(questions, level)
    );
}

export const deleteModifiedLevels = (
  sessionRef: DocumentReference
): Promise<unknown> =>
  Promise.all(
    MODIFICATION_LEVELS.map((level) =>
      deleteDoc(modifiedLevelRef(sessionRef, level))
    )
  );

export const publishedQuestions = (
  questions: QuizPublicQuestion[],
  hidden: boolean
): QuizPublicQuestion[] =>
  hidden ? withoutModifiedParts(questions) : questions;

export function mergeModifiedLevels<T extends QuizSession | null>(
  session: T,
  docs: ModifiedLevelDocs
): T {
  if (!session || !readsModifiedLevels(session)) return session;
  const publicQuestions = withModifiedParts(
    session.publicQuestions ?? [],
    docs
  );
  return publicQuestions === session.publicQuestions
    ? session
    : { ...session, publicQuestions };
}
