import { doc, type WriteBatch } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { QUIZ_SESSIONS_COLLECTION } from '@/hooks/quizSession/collections';
import { servesModifiedVersion } from '@/functions/src/shared/quizModifiedLevelDocs';
import type { QuizPublicQuestion, QuizSession } from '@/types';
import {
  deleteModifiedLevels,
  NEW_SESSIONS_HIDE_MODIFIED,
  publishedQuestions,
  writeModifiedLevels,
} from '@/utils/quizModifiedLevels';
import { deleteStudentTimes } from '@/utils/studentTimeDocs';

const sessionRefOf = (sessionId: string) =>
  doc(db, QUIZ_SESSIONS_COLLECTION, sessionId);

export const newSessionQuestionFields = (
  questions: QuizPublicQuestion[]
): Pick<QuizSession, 'publicQuestions' | 'modifiedHidden'> => ({
  publicQuestions: publishedQuestions(questions, NEW_SESSIONS_HIDE_MODIFIED),
  ...(NEW_SESSIONS_HIDE_MODIFIED ? { modifiedHidden: true } : {}),
});

export const setNewModifiedLevels = (
  batch: WriteBatch,
  sessionId: string,
  questions: QuizPublicQuestion[]
): void => writeModifiedLevels(batch, sessionRefOf(sessionId), questions);

export function setSyncedModifiedLevels(
  batch: WriteBatch,
  sessionId: string,
  questions: QuizPublicQuestion[],
  previous: QuizSession | undefined
): QuizPublicQuestion[] {
  const hidden = previous?.modifiedHidden === true;
  writeModifiedLevels(
    batch,
    sessionRefOf(sessionId),
    questions,
    hidden || servesModifiedVersion(previous?.publicQuestions ?? [])
  );
  return publishedQuestions(questions, hidden);
}

export const removeSessionParts = async (
  sessionId: string,
  session: unknown
): Promise<void> => {
  if (!session) return;
  await deleteModifiedLevels(sessionRefOf(sessionId)).catch((err: unknown) =>
    console.error('[deleteAssignment] modified wording cleanup failed:', err)
  );
  await deleteStudentTimes(sessionRefOf(sessionId)).catch((err: unknown) =>
    console.error('[deleteAssignment] student times cleanup failed:', err)
  );
};
