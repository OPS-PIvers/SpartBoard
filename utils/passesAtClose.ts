import type { PassHold } from '@/types';
import {
  type ClosingSession,
  opensWithClass,
  outlastsClassClose,
  ownOpenAhead,
  pendingPasses,
} from '@/utils/periodAccess';
import { classNeverOpened } from '@/functions/src/shared/laterCloses';

const DAY_MS = 24 * 60 * 60 * 1000;

export type OwnTimesByStudentUid = Record<
  string,
  {
    openAt?: number;
    closeAt?: number;
    classId: string;
    from?: number;
    until?: number;
  }
>;

export function passesAtClose(
  session: ClosingSession | undefined,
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
      const closeAt = own.closeAt ?? 0;
      if (
        closeAt > now &&
        outlastsClassClose(session, row, closeAt) &&
        !classNeverOpened(row, session.accessMode, now) &&
        !removed &&
        !students[uid]
      )
        students[uid] = { from: null, until: closeAt };
    } else if (own.openAt === undefined) {
      continue;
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
