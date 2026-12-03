// Pure pass-hold math shared by the held-run sweep and Writing's server writes; mirrors utils/periodAccess.ts pendingPasses.

export interface HeldPass {
  from: number | null;
  until: number;
}

export interface PassHold {
  until: number;
  students: Record<string, HeldPass>;
}

interface PeriodRow {
  state?: unknown;
  closedAt?: unknown;
  openAt?: unknown;
  closeAt?: unknown;
}

/** Mirrors the client's `isClassClosed`: closed by hand, or its close time passed. */
export function classClosed(row: PeriodRow, now: number): boolean {
  if (row.state === 'closed' && row.closedAt != null) return true;
  if (row.state === 'paused' || row.state === 'closed') return false;
  if (typeof row.openAt === 'number' && now < row.openAt) return false;
  return typeof row.closeAt === 'number' && now >= row.closeAt;
}

/** True when the session has class rows and every one is closed. */
export function allClassesClosed(periodAccess: unknown, now: number): boolean {
  if (typeof periodAccess !== 'object' || periodAccess === null) return false;
  const rows = Object.values(periodAccess as Record<string, unknown>);
  return (
    rows.length > 0 &&
    rows.every((row) =>
      classClosed(
        typeof row === 'object' && row !== null ? (row as PeriodRow) : {},
        now
      )
    )
  );
}

/** The passes with time left, or null when none has. */
export function pendingPasses(
  session: { studentAccess?: unknown; studentAccessFrom?: unknown },
  now: number
): PassHold | null {
  const access = (session.studentAccess ?? {}) as Record<string, unknown>;
  const from = (session.studentAccessFrom ?? {}) as Record<string, unknown>;
  const students: Record<string, HeldPass> = {};
  let until = 0;
  for (const [uid, v] of Object.entries(access)) {
    if (typeof v !== 'number' || v <= now) continue;
    const f = from[uid];
    students[uid] = {
      from: typeof f === 'number' && f > now ? f : null,
      until: v,
    };
    until = Math.max(until, v);
  }
  return until > 0 ? { until, students } : null;
}
