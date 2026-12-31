import type { PassHold, PeriodAccessSessionFields } from '@/types';
import {
  opensWithClass,
  ownOpenAhead,
  pendingPasses,
} from '@/utils/periodAccess';

const DAY_MS = 24 * 60 * 60 * 1000;

export type OwnTimesByStudentUid = Record<
  string,
  {
    openAt: number;
    closeAt?: number;
    classId: string;
    from?: number;
    until?: number;
  }
>;

export function passesAtClose(
  session: PeriodAccessSessionFields | undefined,
  ownTimes: OwnTimesByStudentUid | undefined,
  now: number
): PassHold | null {
  const pending = pendingPasses(session, now);
  const students = { ...pending?.students };
  for (const [uid, own] of Object.entries(ownTimes ?? {})) {
    const row = session?.periodAccess?.[own.classId];
    if (!row || !session?.studentOwnTimes?.[uid]) continue;
    const slot = session.studentAccess?.[uid];
    const ours =
      slot === own.until && session.studentAccessFrom?.[uid] === own.from;
    const removed = own.until !== undefined && slot === undefined;
    if (opensWithClass(session, uid)) {
      const classOpened = (row.openAt ?? 0) <= now;
      if (classOpened && !removed && !students[uid] && (own.closeAt ?? 0) > now)
        students[uid] = { from: null, until: own.closeAt ?? now };
    } else if (ownOpenAhead(session, uid, now) !== null) {
      if (!students[uid] && !removed)
        students[uid] = {
          from: own.openAt,
          until: own.closeAt ?? own.openAt + DAY_MS,
        };
    } else if (
      ours &&
      own.closeAt === undefined &&
      row.state === 'closed' &&
      (row.closedAt ?? 0) > own.openAt
    ) {
      delete students[uid];
    }
  }
  const untils = Object.values(students).map((s) => s.until);
  return untils.length > 0 ? { until: Math.max(...untils), students } : null;
}
