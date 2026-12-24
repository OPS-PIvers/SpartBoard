import type { PeriodAccessSessionFields } from '@/types';
import {
  effectivePeriodState,
  nextScheduledOpen,
  studentClassesClosed,
} from '@/utils/periodAccess';
import {
  laterOpen,
  type AssignmentWindowState,
  type WindowFields,
} from '@/utils/assignmentWindow';

export interface PeriodLockState {
  opensAt: number | null;
  paused: boolean;
  ownOpen?: boolean;
  closed?: boolean;
}

export function periodLockState(
  session: PeriodAccessSessionFields,
  periodKeys: readonly string[],
  now: number,
  uid?: string | null,
  ownWindow?: { window: WindowFields; state: AssignmentWindowState } | null
): PeriodLockState {
  const ownOpensAt = ownWindow?.window.openAt;
  const opensAt = laterOpen(
    nextScheduledOpen(session, periodKeys, now, uid),
    ownOpensAt !== undefined && ownOpensAt > now ? ownOpensAt : null
  );
  const paused =
    opensAt == null &&
    periodKeys.some((k) => {
      const access = session.periodAccess?.[k];
      return !!access && effectivePeriodState(access, now) === 'paused';
    });
  return {
    opensAt,
    paused,
    ownOpen: ownWindow?.state === 'upcoming',
    closed:
      ownWindow?.state === 'closed' ||
      (opensAt == null &&
        !paused &&
        studentClassesClosed(session, periodKeys, uid, now)),
  };
}
