import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { QuizData } from '@/types';
import {
  assignmentFrozenFileId,
  hasEveryCurrentAnswerKey,
} from '@/utils/quizAssignBankDraw';
import {
  mergeScoreOnSubmitKey,
  SCORE_ON_SUBMIT_KEY_DOC,
} from '@/utils/quizScoreOnSubmit';
import { stableStringify } from '@/utils/stableStringify';
import { QUIZ_ASSIGNMENTS_COLLECTION } from './writers';

/** Lays today's answer keys over the server's instant-score key, as Publish does; true when it changed. */
export async function refreshScoreOnSubmitKey(
  userId: string,
  assignmentId: string,
  quizData: QuizData
): Promise<boolean> {
  // Same guard as Publish: only a frozen copy under fully loaded current keys may replace the server's key.
  if (!hasEveryCurrentAnswerKey(quizData)) return false;
  const assignmentRef = doc(
    db,
    'users',
    userId,
    QUIZ_ASSIGNMENTS_COLLECTION,
    assignmentId
  );
  const assignment = await getDoc(assignmentRef);
  if (typeof assignmentFrozenFileId(assignment.data()) !== 'string')
    return false;
  const keyRef = doc(assignmentRef, 'key', SCORE_ON_SUBMIT_KEY_DOC);
  const key = await getDoc(keyRef);
  if (!key.exists()) return false;
  const before: unknown = key.data()?.questions;
  const next = mergeScoreOnSubmitKey(before, quizData.questions);
  if (stableStringify(next) === stableStringify(before)) return false;
  await setDoc(keyRef, { questions: next });
  return true;
}
