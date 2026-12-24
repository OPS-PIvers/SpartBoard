import type { QuizResponse } from '@/types';
import {
  attemptClockRanOut,
  classPauses,
  timestampMillis,
} from '@/utils/quizTimeLimit';

type ReopenSession = Parameters<typeof classPauses>[0] & {
  timeLimitMinutes?: number | null;
};

export function supportRunHeldTime(run: QuizResponse['supportRun']): boolean {
  return (
    (typeof run?.extraMs === 'number' && run.extraMs > 0) ||
    typeof run?.pausedAt === 'number'
  );
}

export function reopenRestartsClock(
  target: QuizResponse,
  session: ReopenSession,
  serverNow: number
): boolean {
  if (supportRunHeldTime(target.supportRun)) return true;
  return attemptClockRanOut(
    target.timeUp,
    timestampMillis(target.attemptStartedAt),
    session.timeLimitMinutes,
    Date.now(),
    classPauses(session, target.classId, {
      uid: target.studentUid,
      now: serverNow,
    }).pauseSpans
  );
}
