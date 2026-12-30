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

export async function recomputeQuizAttemptScores(
  sessionId: string,
  questionIds: string[]
): Promise<void> {
  if (questionIds.length === 0) return;
  const res = await httpsCallable<
    { sessionId: string; questionIds: string[] },
    { attempts: number; failures: number }
  >(functions, 'rescoreQuizAttemptsV1', { timeout: 120_000 })({
    sessionId,
    questionIds,
  });
  if (res.data.failures > 0) throw new Error('Some attempts were not rescored');
}
