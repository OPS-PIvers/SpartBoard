import { studentCloseAt } from '@/functions/src/shared/studentWindow';

export type AssignmentWindowState = 'open' | 'upcoming' | 'closed';

export interface WindowFields {
  openAt?: number;
  closeAt?: number;
}

export interface NullableWindowFields {
  openAt?: number | null;
  closeAt?: number | null;
}

export function getWindowState(
  a: WindowFields,
  nowMs: number
): AssignmentWindowState {
  const openAt = a.openAt ?? -Infinity;
  const closeAt = a.closeAt ?? Infinity;
  if (nowMs < openAt) return 'upcoming';
  if (nowMs >= closeAt) return 'closed';
  return 'open';
}

export function resolveEffectiveWindow(
  session:
    (NullableWindowFields & { studentWindows?: unknown }) | null | undefined,
  pointer: NullableWindowFields | null | undefined
): WindowFields {
  const openAt =
    typeof pointer?.openAt === 'number'
      ? pointer.openAt
      : typeof session?.openAt === 'number'
        ? session.openAt
        : undefined;
  const closeAt = session
    ? studentCloseAt(session, pointer?.closeAt)
    : typeof pointer?.closeAt === 'number'
      ? pointer.closeAt
      : null;
  return { openAt, closeAt: closeAt ?? undefined };
}

export function formatOpensLabel(openAtMs: number): string {
  const d = new Date(openAtMs);
  const day = d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  const time = d.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `Opens ${day} ${time}`;
}

export function formatAvailableUntilLabel(
  closeAtMs: number | undefined
): string {
  if (typeof closeAtMs !== 'number') return 'No end date';
  const d = new Date(closeAtMs);
  const day = d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  const time = d.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `Available until ${day} ${time}`;
}

export function isResourceAvailable(
  a: WindowFields & { endedAt?: number },
  nowMs: number
): boolean {
  return a.endedAt === undefined && getWindowState(a, nowMs) !== 'closed';
}

export function laterOpen(
  classOpensAt: number | null | undefined,
  ownOpensAt: number | null | undefined
): number | null {
  const a = classOpensAt ?? null;
  const b = ownOpensAt ?? null;
  if (a === null) return b;
  if (b === null) return a;
  return Math.max(a, b);
}
