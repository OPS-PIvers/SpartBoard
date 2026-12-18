// Who a class Close or a run End leaves open; mirrored by functions/src/staysOpenAtClose.ts and checked against staysOpenAtClose.cases.json.
import type { PeriodAccessSessionFields } from '@/types';
import { isLetIn, studentSetTime } from '@/utils/periodAccess';
import { handedBack } from '@/utils/studentAccess';

export interface StaysOpenResponse {
  studentUid?: string | null;
  unlocked?: boolean | null;
  unlockKind?: string | null;
  unlockedAt?: number | null;
}

/** Let in, reopened for, handed back, scheduled for later, or nothing to turn in: left open by a class Close. */
export function staysOpenAtClose(
  session: Pick<
    PeriodAccessSessionFields,
    'studentAccess' | 'studentAccessFrom' | 'reopenedFor'
  >,
  response: StaysOpenResponse,
  now: number,
  opts: { blank: boolean; closeAt?: number | null }
): boolean {
  if (opts.blank) return true;
  const uid = response.studentUid ?? '';
  if (
    handedBack({ ...session }, { ...response }, uid || null, now, opts.closeAt)
  )
    return true;
  if (!uid) return false;
  if ((session.reopenedFor ?? []).includes(uid)) return true;
  if (isLetIn(session, uid, now)) return true;
  // A student scheduled for later keeps their attempt for that time.
  return (studentSetTime(session, uid)?.until ?? 0) > now;
}
