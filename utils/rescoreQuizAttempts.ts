import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';

export async function rescoreQuizAttempts(
  sessionId: string,
  questionId: string
): Promise<void> {
  await httpsCallable<
    { sessionId: string; questionId: string },
    { attempts: number }
  >(functions, 'rescoreQuizAttemptsV1', { timeout: 120_000 })({
    sessionId,
    questionId,
  });
}
