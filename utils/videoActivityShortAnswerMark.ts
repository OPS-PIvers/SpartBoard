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
  QuizScoreVisibility,
  VideoActivityResponse,
  WrittenAnswerGrade,
} from '@/types';
import { VA_SESSIONS_COLLECTION } from '@/utils/studentResultsPublish';
import {
  vaGradeRef,
  vaGradeShowsResponses,
  vaGradeStamp,
  type VaGradeDoc,
} from '@/utils/videoActivityGradeDocs';
import { quizGradeApplies } from '@/utils/readQuizGrade';

async function writeShortAnswerMark(
  sessionId: string,
  responseKey: string,
  questionId: string,
  grade: WrittenAnswerGrade | null,
  response: VideoActivityResponse | undefined
): Promise<void> {
  const now = Date.now();
  const value = grade ?? deleteField();
  const sessionRef = doc(db, VA_SESSIONS_COLLECTION, sessionId);
  const responseRef = doc(
    db,
    VA_SESSIONS_COLLECTION,
    sessionId,
    'responses',
    responseKey
  );
  const gradeRef = vaGradeRef(sessionId, responseKey);
  const gradingPath = new FieldPath('grading', questionId);
  const session = await getDoc(sessionRef).catch(() => null);
  const visibility = session?.data()?.scoreVisibility as
    QuizScoreVisibility | undefined;
  if (!response || !vaGradeShowsResponses(response, visibility, now)) {
    const published = grade ? null : await getDoc(gradeRef).catch(() => null);
    const publishedGrading = published?.data()
      ?.grading as VaGradeDoc['grading'];
    const batch = writeBatch(db);
    batch.update(responseRef, gradingPath, value);
    if (publishedGrading?.[questionId])
      batch.update(gradeRef, gradingPath, deleteField());
    await batch.commit();
    return;
  }
  await runTransaction(db, async (tx) => {
    const fresh = await tx.get(responseRef);
    const current = (fresh.data() as VideoActivityResponse) ?? response;
    const stamp = vaGradeStamp(current, now);
    const existing = await tx.get(gradeRef);
    const prior = existing.exists() ? existing.data() : undefined;
    const applies = quizGradeApplies(
      {
        status: 'completed',
        completedAttempts: current.completedAttempts,
        submittedAt: current.completedAt,
      },
      prior
    );
    tx.update(responseRef, gradingPath, value);
    if (prior && !applies)
      tx.set(gradeRef, {
        ...(grade ? { grading: { [questionId]: grade } } : {}),
        ...stamp,
      });
    else
      tx.set(
        gradeRef,
        { grading: { [questionId]: value }, ...stamp },
        { merge: true }
      );
  });
}

export const saveShortAnswerMark = (
  sessionId: string,
  responseKey: string,
  questionId: string,
  grade: WrittenAnswerGrade,
  response: VideoActivityResponse | undefined
): Promise<void> =>
  writeShortAnswerMark(sessionId, responseKey, questionId, grade, response);

export const clearShortAnswerMark = (
  sessionId: string,
  responseKey: string,
  questionId: string,
  response: VideoActivityResponse | undefined
): Promise<void> =>
  writeShortAnswerMark(sessionId, responseKey, questionId, null, response);
