import { useCallback, useState } from 'react';
import type { PeriodAccessSessionFields } from '@/types';
import { useServerNow } from '@/hooks/useServerNow';
import { hasPeriodAccess } from '@/utils/periodAccess';
import {
  studentAccess,
  type AccessReason,
} from '@/functions/src/shared/studentAccess';

interface PeriodGateOptions {
  session: PeriodAccessSessionFields | null | undefined;
  periodKeys: readonly string[];
  uid: string | null | undefined;
  active?: boolean;
  readyToEnter?: boolean;
  ownWindow?: { enforced: boolean; open: boolean };
}

export interface PeriodGate {
  perPeriod: boolean;
  gated: boolean;
  now: number;
  canEnter: boolean;
  reason: AccessReason;
  paused: boolean;
  entered: boolean;
  hold: boolean;
  freeze: () => void;
}

export function usePeriodGate({
  session,
  periodKeys,
  uid,
  active = true,
  readyToEnter = true,
  ownWindow,
}: PeriodGateOptions): PeriodGate {
  const perPeriod = active && hasPeriodAccess(session);
  const windowGated = active && !!ownWindow?.enforced;
  const pausedAlone =
    active && !!uid && typeof session?.pausedStudents?.[uid] === 'number';
  const gated = perPeriod || windowGated || pausedAlone;
  const now = useServerNow(perPeriod ? 5000 : null);
  const { door, reason } =
    hasPeriodAccess(session) || pausedAlone
      ? studentAccess({
          session: {
            periodAccess: session?.periodAccess,
            studentAccess: session?.studentAccess,
            studentAccessFrom: session?.studentAccessFrom,
            studentOwnTimes: session?.studentOwnTimes,
            pausedStudents: session?.pausedStudents,
          },
          uid: uid ?? null,
          classKeys: periodKeys,
          now,
        })
      : { door: 'open' as const, reason: 'open' as const };
  const canEnter = door === 'open' && (!windowGated || !!ownWindow?.open);
  const gateKey = perPeriod
    ? JSON.stringify([
        periodKeys.map((k) => session?.periodAccess?.[k] ?? null),
        uid ? (session?.studentAccess?.[uid] ?? null) : null,
        uid ? (session?.pausedStudents?.[uid] ?? null) : null,
      ])
    : '';
  const [frozenGate, setFrozenGate] = useState<string | null>(null);
  if (frozenGate !== null && frozenGate !== gateKey) setFrozenGate(null);
  const paused = (perPeriod && frozenGate === gateKey) || (gated && !canEnter);
  const [entered, setEntered] = useState(false);
  if (!entered && gated && canEnter && readyToEnter) setEntered(true);
  const freeze = useCallback(() => setFrozenGate(gateKey), [gateKey]);
  return {
    perPeriod,
    gated,
    now,
    canEnter,
    reason,
    paused,
    entered,
    hold: gated && (paused || !entered),
    freeze,
  };
}
