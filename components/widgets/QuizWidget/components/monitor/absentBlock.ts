import type { NotJoinedStudent } from './rosterNotJoined';

/** Epoch ms of the next local midnight, when today's Absent marks end. */
export function endOfLocalDay(nowMs: number): number {
  const d = new Date(nowMs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
}

/** Per-student changes that make the session's `absentUntil` match the monitor's Absent rows, or null when it already does. */
export function absentUntilChanges(
  current: Readonly<Record<string, number>> | undefined,
  notJoined: readonly NotJoinedStudent[],
  untilMs: number,
  nowMs: number
): { set: Record<string, number>; clear: string[] } | null {
  const set: Record<string, number> = {};
  const clear: string[] = [];
  for (const s of notJoined) {
    if (!s.studentUid) continue;
    const until = current?.[s.studentUid];
    const marked = typeof until === 'number' && until > nowMs;
    if (s.absent && !marked) set[s.studentUid] = untilMs;
    else if (!s.absent && marked) clear.push(s.studentUid);
  }
  return Object.keys(set).length > 0 || clear.length > 0
    ? { set, clear }
    : null;
}
