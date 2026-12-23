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
import { isVaResponseCompleted } from '@/utils/videoActivityState';

async function writeShortAnswerMark(
  sessionId: string,
  responseKey: string,
  questionId: string,
  grade: WrittenAnswerGrade | null,
  response: VideoActivityResponse | undefined,
  scoreVisibility: QuizScoreVisibility | undefined
): Promise<void> {
  const now = Date.now();
  const value = grade ?? deleteField();
  const responseRef = doc(
    db,
    VA_SESSIONS_COLLECTION,
    sessionId,
    'responses',
    responseKey
  );
  const gradeRef = vaGradeRef(sessionId, responseKey);
  const gradingPath = new FieldPath('grading', questionId);
  if (!response || !vaGradeShowsResponses(response, scoreVisibility, now)) {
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
        status: isVaResponseCompleted(current) ? 'completed' : 'in-progress',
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
  response: VideoActivityResponse | undefined,
  scoreVisibility: QuizScoreVisibility | undefined
): Promise<void> =>
  writeShortAnswerMark(
    sessionId,
    responseKey,
    questionId,
    grade,
    response,
    scoreVisibility
  );

export const clearShortAnswerMark = (
  sessionId: string,
  responseKey: string,
  questionId: string,
  response: VideoActivityResponse | undefined,
  scoreVisibility: QuizScoreVisibility | undefined
): Promise<void> =>
  writeShortAnswerMark(
    sessionId,
    responseKey,
    questionId,
    null,
    response,
    scoreVisibility
  );
