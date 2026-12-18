import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';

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
