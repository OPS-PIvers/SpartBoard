import { doc, getDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import { timestampMillis } from '@/utils/quizTimeLimit';

export interface ExpectedQuizAttempt {
  latest: number;
  submittedAt: number | null;
}

export async function quizAttemptSubmittedAt(
  sessionId: string,
  responseKey: string,
  attempt: number
): Promise<number | null | undefined> {
  const snap = await getDoc(
    doc(
      db,
      'quiz_sessions',
      sessionId,
      'responses',
      responseKey,
      'attempts',
      String(attempt)
    )
  );
  return snap.exists() ? timestampMillis(snap.data().submittedAt) : undefined;
}

export async function deleteQuizAttempt(
  sessionId: string,
  responseKey: string,
  attempt: number,
  expected: ExpectedQuizAttempt
): Promise<void> {
  await httpsCallable<
    {
      sessionId: string;
      responseKey: string;
      attempt: number;
    } & ExpectedQuizAttempt,
    { current: number }
  >(
    functions,
    'deleteQuizAttemptV1'
  )({ sessionId, responseKey, attempt, ...expected });
}
