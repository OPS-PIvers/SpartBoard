import type { PeriodAccessSessionFields } from '@/types';
import { isLetIn, ownOpenAhead, studentSetTime } from '@/utils/periodAccess';
import {
  handedBack,
  UNLOCK_CLOCK_SLACK_MS,
} from '@/functions/src/shared/studentAccess';

export interface StaysOpenResponse {
  studentUid?: string | null;
  unlocked?: boolean | null;
  unlockKind?: string | null;
  unlockedAt?: number | null;
}

type StaysOpenSession = Pick<
  PeriodAccessSessionFields,
  'studentAccess' | 'studentAccessFrom' | 'studentOwnTimes' | 'reopenedFor'
>;

function reopenPassEnded(
  session: StaysOpenSession,
  response: StaysOpenResponse,
  uid: string,
  now: number
): boolean {
  if (!uid || !(session.reopenedFor ?? []).includes(uid)) return false;
  const until = session.studentAccess?.[uid];
  if (typeof until !== 'number' || until > now) return false;
  const unlockedAt = response.unlockedAt;
  return !(
    response.unlocked === true &&
    typeof unlockedAt === 'number' &&
    unlockedAt >= until - UNLOCK_CLOCK_SLACK_MS
  );
}

export function staysOpenAtClose(
  session: StaysOpenSession,
  response: StaysOpenResponse,
  now: number,
  opts: { blank: boolean; closeAt?: number | null }
): boolean {
  if (opts.blank) return true;
  const uid = response.studentUid ?? '';
  if (reopenPassEnded(session, response, uid, now)) return false;
  if (
    handedBack({ ...session }, { ...response }, uid || null, now, opts.closeAt)
  )
    return true;
  if (!uid) return false;
  if (
    (session.reopenedFor ?? []).includes(uid) &&
    typeof session.studentAccess?.[uid] !== 'number'
  )
    return true;
  if (ownOpenAhead(session, uid, now) !== null) return true;
  if (isLetIn(session, uid, now)) return true;
  return (studentSetTime(session, uid)?.until ?? 0) > now;
}
