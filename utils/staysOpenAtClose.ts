import type { PeriodAccessSessionFields } from '@/types';
import { isLetIn, studentSetTime } from '@/utils/periodAccess';
import { handedBack } from '@/utils/studentAccess';

export interface StaysOpenResponse {
  studentUid?: string | null;
  unlocked?: boolean | null;
  unlockKind?: string | null;
  unlockedAt?: number | null;
}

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
  return (studentSetTime(session, uid)?.until ?? 0) > now;
}
