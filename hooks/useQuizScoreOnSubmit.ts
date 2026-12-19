import { useEffect, useRef } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type { QuizResponse, QuizSession } from '@/types';
import { studentPreviewBlocksWrite } from '@/utils/viewAsTab';
import { timestampMillis } from '@/utils/quizTimeLimit';

export function useQuizScoreOnSubmit(
  session: Pick<QuizSession, 'id' | 'showScoreOnSubmit'> | null | undefined,
  response:
    | Pick<
        QuizResponse,
        'status' | 'score' | 'completedAttempts' | 'submittedAt'
      >
    | null
    | undefined
): void {
  const sessionId = session?.id;
  const requestKey =
    sessionId &&
    session?.showScoreOnSubmit === true &&
    response?.status === 'completed' &&
    typeof response.score !== 'number'
      ? `${sessionId}:${response.completedAttempts ?? 0}:${timestampMillis(response.submittedAt) ?? ''}`
      : null;
  const requested = useRef<string | null>(null);
  useEffect(() => {
    if (!requestKey || !sessionId || requested.current === requestKey) return;
    if (studentPreviewBlocksWrite()) return;
    requested.current = requestKey;
    const score = httpsCallable<
      { sessionId: string },
      { score: number | null }
    >(functions, 'scoreQuizOnSubmitV1');
    score({ sessionId }).catch((err: unknown) => {
      console.warn('[useQuizScoreOnSubmit] scoring failed:', err);
    });
  }, [requestKey, sessionId]);
}
