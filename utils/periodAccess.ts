import type {
  PassHold,
  PeriodAccess,
  PeriodAccessSessionFields,
} from '@/types';
import { hasOpenPause } from '@/utils/quizTimeLimit';

type PauseRow = Pick<PeriodAccess, 'state' | 'pausedAt' | 'pauseSpans'>;

import {
  classNeverOpened,
  outlastsScheduledClose,
} from '@/functions/src/shared/laterCloses';
import { classCloseAt } from '@/functions/src/shared/studentWindow';

export type ClosingSession = PeriodAccessSessionFields & {
  closeAt?: number | null;
  studentWindows?: unknown;
  dueAt?: number | null;
};

export type EffectivePeriodState =
  'open' | 'paused' | 'closed' | 'scheduled' | 'ended';

export function effectivePeriodState(
  access: Pick<PeriodAccess, 'state' | 'openAt' | 'closeAt'>,
  nowMs: number
): EffectivePeriodState {
  if (access.state === 'paused') return 'paused';
  if (access.state === 'closed') return 'closed';
  if (access.openAt != null && nowMs < access.openAt) return 'scheduled';
  if (access.closeAt != null && nowMs >= access.closeAt) return 'ended';
  return 'open';
}

export function isClassClosed(
  access: Pick<PeriodAccess, 'state' | 'openAt' | 'closeAt'> & {
    closedAt?: number | null;
  },
  nowMs: number
): boolean {
  return (
    effectivePeriodState(access, nowMs) === 'ended' ||
    (access.state === 'closed' && access.closedAt != null)
  );
}

const pauseStart = (row: PauseRow | undefined, now: number): number =>
  row?.pausedAt != null &&
  row.state !== 'open' &&
  hasOpenPause(row.pauseSpans, row.pausedAt)
    ? row.pausedAt
    : now;

export const pausedRow = (
  row: PauseRow | undefined,
  now: number
): Pick<PeriodAccess, 'state' | 'pausedAt'> => ({
  state: 'paused',
  pausedAt: pauseStart(row, now),
});

export const closedRow = (
  row: PauseRow | undefined,
  now: number
): Pick<PeriodAccess, 'state' | 'closedAt' | 'pausedAt'> => ({
  state: 'closed',
  closedAt: now,
  pausedAt: pauseStart(row, now),
});

export function hasPeriodAccess(
  session: PeriodAccessSessionFields | null | undefined
): session is PeriodAccessSessionFields & {
  periodAccess: Record<string, PeriodAccess>;
} {
  return !!session?.periodAccess && typeof session.periodAccess === 'object';
}

export function isLetIn(
  session: PeriodAccessSessionFields | null | undefined,
  uid: string | null | undefined,
  nowMs: number
): boolean {
  if (!uid) return false;
  const until = session?.studentAccess?.[uid];
  if (typeof until !== 'number' || until <= nowMs) return false;
  const from = session?.studentAccessFrom?.[uid];
  return typeof from !== 'number' || from <= nowMs;
}

export const isLetInPass = (
  until: number | null | undefined,
  from: number | null | undefined
): boolean => typeof until === 'number' && typeof from !== 'number';

export function pendingPasses(
  session: PeriodAccessSessionFields | null | undefined,
  nowMs: number
): PassHold | null {
  const students: PassHold['students'] = {};
  let until = 0;
  for (const [uid, v] of Object.entries(session?.studentAccess ?? {})) {
    if (typeof v !== 'number' || v <= nowMs) continue;
    const from = session?.studentAccessFrom?.[uid];
    students[uid] = {
      from: typeof from === 'number' && from > nowMs ? from : null,
      until: v,
    };
    until = Math.max(until, v);
  }
  return until > 0 ? { until, students } : null;
}

export function ownOpenAhead(
  session: PeriodAccessSessionFields | null | undefined,
  uid: string | null | undefined,
  nowMs: number
): number | null {
  const at = uid ? session?.studentOwnTimes?.[uid]?.openAt : undefined;
  return typeof at === 'number' && at > nowMs ? at : null;
}

export const opensWithClass = (
  session: PeriodAccessSessionFields | null | undefined,
  uid: string | null | undefined
): boolean => !!uid && session?.studentOwnTimes?.[uid]?.withClass === true;

export function studentSetTime(
  session: PeriodAccessSessionFields | null | undefined,
  uid: string | null | undefined
): { from: number; until: number } | null {
  if (!uid) return null;
  const from = session?.studentAccessFrom?.[uid];
  const until = session?.studentAccess?.[uid];
  return typeof from === 'number' && typeof until === 'number' && until > from
    ? { from, until }
    : null;
}

const classCloseTime = (row: PeriodAccess): number | null | undefined =>
  row.closedAt != null && row.closeAt != null
    ? Math.min(row.closedAt, row.closeAt)
    : (row.closedAt ?? row.closeAt);

export function timeSetInMonitor(
  session: PeriodAccessSessionFields | null | undefined,
  uid: string | null | undefined,
  classKey: string | null | undefined,
  savedCloseAt: number | null | undefined
): { from: number; until: number } | null {
  const time = studentSetTime(session, uid);
  if (!time || !opensWithClass(session, uid)) return time;
  if (time.until !== savedCloseAt) return time;
  const rows = session?.periodAccess ?? {};
  const own = classKey ? rows[classKey] : undefined;
  const startsAfterClass = (own ? [own] : Object.values(rows)).some(
    (row) => (classCloseTime(row) ?? Infinity) <= time.from
  );
  return startsAfterClass ? null : time;
}

export function timeUnderWay(
  session: PeriodAccessSessionFields | null | undefined,
  uid: string,
  nowMs: number
): { from: number; until: number } | null {
  const time = studentSetTime(session, uid);
  return time && time.from <= nowMs && nowMs < time.until ? time : null;
}

export function outlastsClassClose(
  session: ClosingSession,
  row: PeriodAccess | undefined,
  closeAt: number
): boolean {
  return outlastsScheduledClose(closeAt, [
    row?.closeAt,
    classCloseAt(session),
    dueLockAt(session),
  ]);
}

function classStart(
  row: PeriodAccess | undefined,
  accessMode: unknown,
  nowMs: number
): number | null {
  if (!row) return nowMs;
  if (row.state !== 'closed' && row.openAt != null && row.openAt > nowMs)
    return row.openAt;
  if (classNeverOpened(row, accessMode, nowMs)) return null;
  return row.openAt ?? row.openedAt ?? nowMs;
}

export function laterClosesOf(
  session: ClosingSession | null | undefined,
  uid: string,
  classKey: string | null | undefined,
  savedCloseAt: number | null | undefined,
  nowMs: number
): { from: number | null; until: number } | null {
  if (!session || !opensWithClass(session, uid)) return null;
  const until = studentSetTime(session, uid)?.until ?? savedCloseAt;
  if (until == null || until <= nowMs) return null;
  const row = classKey ? session.periodAccess?.[classKey] : undefined;
  if (!outlastsClassClose(session, row, until)) return null;
  return { from: classStart(row, session.accessMode, nowMs), until };
}

export function studentClassesClosed(
  session: PeriodAccessSessionFields | null | undefined,
  periodKeys: readonly string[],
  uid: string | null | undefined,
  nowMs: number
): boolean {
  if (!hasPeriodAccess(session)) return false;
  if (isLetIn(session, uid, nowMs)) return false;
  if (ownOpenAhead(session, uid, nowMs) !== null) return false;
  const own = studentSetTime(session, uid);
  if (own && own.from > nowMs) return false;
  const rows = periodKeys.flatMap((k) => session.periodAccess[k] ?? []);
  return rows.length > 0 && rows.every((r) => isClassClosed(r, nowMs));
}

export function studentPeriodKeys(
  session: PeriodAccessSessionFields,
  claimClassIds: readonly string[],
  classPeriod?: string | null
): string[] {
  const pa = session.periodAccess ?? {};
  const keys = Object.keys(pa);
  const byClaim = keys.filter((k) => claimClassIds.includes(k));
  if (byClaim.length > 0) return byClaim;
  if (classPeriod) return keys.filter((k) => pa[k].label === classPeriod);
  return [];
}

export function isMarkedAbsent(
  session: PeriodAccessSessionFields | null | undefined,
  uid: string | null | undefined,
  nowMs: number
): boolean {
  if (!uid) return false;
  const until = session?.absentUntil?.[uid];
  return (
    typeof until === 'number' && until > nowMs && !isLetIn(session, uid, nowMs)
  );
}

export function studentCanEnter(
  session: PeriodAccessSessionFields | null | undefined,
  periodKeys: readonly string[],
  uid: string | null | undefined,
  nowMs: number
): boolean {
  if (!hasPeriodAccess(session)) return true;
  if (isLetIn(session, uid, nowMs)) return true;
  if (ownOpenAhead(session, uid, nowMs) !== null) return false;
  return periodKeys.some((k) => {
    const access = session.periodAccess[k];
    return !!access && effectivePeriodState(access, nowMs) === 'open';
  });
}

export function pickPeriodKey(
  session: PeriodAccessSessionFields,
  periodKeys: readonly string[],
  nowMs: number
): string | null {
  const pa = session.periodAccess ?? {};
  const open = periodKeys.find(
    (k) => pa[k] && effectivePeriodState(pa[k], nowMs) === 'open'
  );
  return open ?? periodKeys[0] ?? null;
}

export function nextScheduledOpen(
  session: PeriodAccessSessionFields,
  periodKeys: readonly string[],
  nowMs: number,
  uid?: string | null
): number | null {
  const pa = session.periodAccess ?? {};
  const own = studentSetTime(session, uid);
  let next: number | null =
    own && own.from > nowMs && own.until > own.from ? own.from : null;
  const ownOpen = ownOpenAhead(session, uid, nowMs);
  if (ownOpen !== null) return Math.min(next ?? ownOpen, ownOpen);
  for (const k of periodKeys) {
    const access = pa[k];
    if (!access || effectivePeriodState(access, nowMs) !== 'scheduled')
      continue;
    if (access.openAt != null && (next == null || access.openAt < next)) {
      next = access.openAt;
    }
  }
  return next;
}

export function summarizePeriods(
  session: PeriodAccessSessionFields | null | undefined,
  nowMs: number
): { live: number; total: number } | null {
  if (!hasPeriodAccess(session)) return null;
  const all = Object.values(session.periodAccess);
  return {
    live: all.filter((a) => effectivePeriodState(a, nowMs) === 'open').length,
    total: all.length,
  };
}

export function dueLockAt(session: {
  dueLocks?: boolean;
  dueAt?: number | null;
}): number | null {
  return session.dueLocks === true && typeof session.dueAt === 'number'
    ? session.dueAt
    : null;
}

export function rowsKeepingRunWindow(
  periodAccess: Record<string, PeriodAccess> | null | undefined,
  lifted: { openAt?: number | null; closeAt?: number | null },
  except?: string | null
): Record<string, Partial<PeriodAccess>> {
  const rows: Record<string, Partial<PeriodAccess>> = {};
  for (const [key, row] of Object.entries(periodAccess ?? {})) {
    if (key === except || row?.state !== 'open') continue;
    const patch: Partial<PeriodAccess> = {};
    if (typeof lifted.openAt === 'number' && row.openAt == null)
      patch.openAt = lifted.openAt;
    if (typeof lifted.closeAt === 'number' && row.closeAt == null)
      patch.closeAt = lifted.closeAt;
    if (Object.keys(patch).length > 0) rows[key] = patch;
  }
  return rows;
}

export function closeWithPass(
  session:
    (PeriodAccessSessionFields & { studentTimes?: boolean }) | null | undefined,
  uid: string | null | undefined,
  closeAt: number | undefined
): number | undefined {
  const until = uid ? session?.studentAccess?.[uid] : undefined;
  if (typeof until !== 'number') return closeAt;
  if (session?.studentTimes === true) return until;
  return typeof closeAt === 'number' && until > closeAt ? until : closeAt;
}
