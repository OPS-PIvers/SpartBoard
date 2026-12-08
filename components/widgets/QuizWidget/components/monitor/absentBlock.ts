import type { NotJoinedStudent } from './rosterNotJoined';

/** Epoch ms of the next local midnight, when today's Absent marks end. */
export function endOfLocalDay(nowMs: number): number {
  const d = new Date(nowMs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
}

/** The session's `absentUntil` map matching the monitor's Absent rows, or null when it already does. */
export function nextAbsentUntil(
  current: Readonly<Record<string, number>> | undefined,
  notJoined: readonly NotJoinedStudent[],
  untilMs: number,
  nowMs: number
): Record<string, number> | null {
  const next: Record<string, number> = {};
  for (const [uid, until] of Object.entries(current ?? {}))
    if (typeof until === 'number' && until > nowMs) next[uid] = until;
  let changed = false;
  for (const s of notJoined) {
    if (!s.studentUid) continue;
    const has = s.studentUid in next;
    if (s.absent && !has) {
      next[s.studentUid] = untilMs;
      changed = true;
    } else if (!s.absent && has) {
      delete next[s.studentUid];
      changed = true;
    }
  }
  return changed ? next : null;
}
