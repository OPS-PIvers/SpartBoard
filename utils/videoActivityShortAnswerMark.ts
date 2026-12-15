// Saving and clearing a teacher's grade on a Video Activity short answer.
import { deleteField, doc, FieldPath, updateDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { WrittenAnswerGrade } from '@/types';
import { VA_SESSIONS_COLLECTION } from '@/utils/studentResultsPublish';

/** Writes one mark without touching the response's other marks. */
export async function saveShortAnswerMark(
  sessionId: string,
  responseKey: string,
  questionId: string,
  grade: WrittenAnswerGrade
): Promise<void> {
  await updateDoc(
    doc(db, VA_SESSIONS_COLLECTION, sessionId, 'responses', responseKey),
    new FieldPath('grading', questionId),
    grade
  );
}

/** Removes one mark, e.g. Undo excuse in the grader. */
export async function clearShortAnswerMark(
  sessionId: string,
  responseKey: string,
  questionId: string
): Promise<void> {
  await updateDoc(
    doc(db, VA_SESSIONS_COLLECTION, sessionId, 'responses', responseKey),
    new FieldPath('grading', questionId),
    deleteField()
  );
}
