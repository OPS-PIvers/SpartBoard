import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';

/** Deletes one of a student's quiz attempts on the server; deleting the latest brings back the one before it. */
export async function deleteQuizAttempt(
  sessionId: string,
  responseKey: string,
  attempt: number
): Promise<void> {
  await httpsCallable<
    { sessionId: string; responseKey: string; attempt: number },
    { current: number }
  >(
    functions,
    'deleteQuizAttemptV1'
  )({ sessionId, responseKey, attempt });
}
