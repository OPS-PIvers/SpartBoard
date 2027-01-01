import { collection, getDocs } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import { timestampMillis } from '@/utils/quizTimeLimit';

export interface ExpectedQuizAttempt {
  latest: number;
  submittedAt: number | null;
  backTo: number | null;
}

export interface SavedQuizAttempt {
  n: number;
  submittedAt: number | null;
}

export async function loadSavedQuizAttempts(
  sessionId: string,
  responseKey: string
): Promise<SavedQuizAttempt[]> {
  const snap = await getDocs(
    collection(
      db,
      'quiz_sessions',
      sessionId,
      'responses',
      responseKey,
      'attempts'
    )
  );
  return snap.docs.map((d) => {
    const copy = d.data();
    return {
      n: Number(copy.n) || Number(d.id),
      submittedAt: timestampMillis(copy.submittedAt),
    };
  });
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
