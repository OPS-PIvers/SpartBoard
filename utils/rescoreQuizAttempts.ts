import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';

export async function rescoreQuizAttempts(
  sessionId: string,
  questionId: string
): Promise<{ failures: number }> {
  const res = await httpsCallable<
    { sessionId: string; questionId: string },
    { attempts: number; failures: number }
  >(functions, 'rescoreQuizAttemptsV1', { timeout: 120_000 })({
    sessionId,
    questionId,
  });
  return res.data;
}
