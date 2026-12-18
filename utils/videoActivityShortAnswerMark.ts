import { deleteField, doc, FieldPath, updateDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { WrittenAnswerGrade } from '@/types';
import { VA_SESSIONS_COLLECTION } from '@/utils/studentResultsPublish';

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
