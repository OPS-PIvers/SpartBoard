export interface StudentWindowsMarker {
  classCloseAt: number | null;
  closeAt: number | null;
}

const num = (raw: unknown): number | null =>
  typeof raw === 'number' && Number.isFinite(raw) ? raw : null;

export function hasStudentWindows(session: {
  studentWindows?: unknown;
}): boolean {
  const marker = session.studentWindows;
  return typeof marker === 'object' && marker !== null;
}

export function classCloseAt(session: {
  closeAt?: unknown;
  studentWindows?: unknown;
}): number | null {
  const bound = num(session.closeAt);
  if (!hasStudentWindows(session)) return bound;
  const marker = session.studentWindows as Record<string, unknown>;
  if (num(marker.closeAt) !== bound) return bound;
  return num(marker.classCloseAt);
}

export function studentCloseAt(
  session: { closeAt?: unknown; studentWindows?: unknown },
  pointerCloseAt?: unknown
): number | null {
  const own = num(pointerCloseAt);
  if (own === null) return classCloseAt(session);
  const bound = num(session.closeAt);
  if (bound === null || !hasStudentWindows(session)) return own;
  return Math.min(own, bound);
}

export function studentDueAt(
  session: { dueAt?: unknown; dueAtByClassId?: unknown },
  classIds: readonly string[] | string | null,
  pointerDueAt?: unknown
): number | null {
  const own = num(pointerDueAt);
  if (own !== null) return own;
  const byClass = session.dueAtByClassId;
  if (typeof byClass === 'object' && byClass !== null) {
    const ids = typeof classIds === 'string' ? [classIds] : (classIds ?? []);
    for (const id of ids) {
      const due = num((byClass as Record<string, unknown>)[id]);
      if (due !== null) return due;
    }
  }
  return num(session.dueAt);
}

export const OPENS_WITH_CLASS = 0;

interface OwnTimesSignals {
  ownTimesTaken?: unknown;
  studentOwnTimes?: unknown;
}

const entryOf = (map: unknown, uid: string): unknown =>
  typeof map === 'object' && map !== null
    ? (map as Record<string, unknown>)[uid]
    : undefined;

export function ownTimesTakenAway(
  session: OwnTimesSignals | null | undefined,
  uid: string | null | undefined,
  ownOpenAt: unknown
): boolean {
  if (!uid) return false;
  const taken = num(entryOf(session?.ownTimesTaken, uid));
  return (
    taken !== null &&
    (taken === OPENS_WITH_CLASS || taken === num(ownOpenAt)) &&
    entryOf(session?.studentOwnTimes, uid) === undefined
  );
}

export function ownWindowInForce<T extends { openAt?: unknown }>(
  session: OwnTimesSignals | null | undefined,
  uid: string | null | undefined,
  own: T | null | undefined
): T | null | undefined {
  return ownTimesTakenAway(session, uid, own?.openAt) ? null : own;
}
