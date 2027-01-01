import { useCallback, useEffect, useState } from 'react';
import { auth } from '@/config/firebase';
import type { QuizResponse, QuizSession } from '@/types';
import { nextScheduledOpen } from '@/utils/periodAccess';
import { contentReviewKey } from '@/utils/quizResultsVisibility';
import { getServerNow } from '@/utils/serverTime';

export function useContentGate(
  session: QuizSession | null,
  periodKeys: readonly string[],
  response: QuizResponse | null
): { key: string; recheck: () => void } {
  const [checks, setChecks] = useState(0);
  const recheck = useCallback(() => setChecks((n) => n + 1), []);
  const gated = session?.questionsInContent === true;
  useEffect(() => {
    if (!gated || !session) return;
    const now = getServerNow();
    const nextOpen = nextScheduledOpen(
      session,
      periodKeys,
      now,
      auth.currentUser?.uid
    );
    if (nextOpen == null) return;
    const id = setTimeout(recheck, Math.max(0, nextOpen - now) + 1000);
    return () => clearTimeout(id);
  }, [gated, session, periodKeys, recheck]);
  if (!gated || !session) return { key: '', recheck };
  const uid = auth.currentUser?.uid;
  const mine = uid
    ? [
        session.studentAccess,
        session.studentAccessFrom,
        session.studentOwnTimes,
        session.pausedStudents,
      ].map((byStudent) => byStudent?.[uid] ?? null)
    : null;
  const key = JSON.stringify([
    checks,
    periodKeys.map((k) => session.periodAccess?.[k] ?? null),
    mine,
    contentReviewKey(session, response),
  ]);
  return { key, recheck };
}
