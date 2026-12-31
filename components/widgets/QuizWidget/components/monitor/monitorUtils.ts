import { QuizConfig, QuizResponse, QuizSession } from '@/types';
import { compareNameText } from '@/functions/src/shared/studentName';
import type { MonitorStudent } from './useMonitorData';
import type { BucketKey } from './StatusBuckets';

export const STUCK_THRESHOLD_MS = 120_000;

export type MonitorSortBy = 'first' | 'last' | 'status' | 'score';
export type MonitorFilterBy = 'all' | 'hi' | 'mid' | 'low' | 'tabs';
export type ProficiencyBand = 'hi' | 'mid' | 'low' | 'crit';

export interface StudentFlags {
  handMinutes: number | null;
  idleMinutes: number | null;
}

export const NO_FLAGS: StudentFlags = { handMinutes: null, idleMinutes: null };

export function monitorAttemptCount(
  r: Pick<QuizResponse, 'status' | 'completedAttempts'>
): number {
  const done = r.completedAttempts ?? 0;
  return r.status === 'completed' ? Math.max(done, 1) : done + 1;
}

export function proficiencyBand(score: number): ProficiencyBand {
  if (score >= 80) return 'hi';
  if (score >= 60) return 'mid';
  if (score >= 40) return 'low';
  return 'crit';
}

export function isStuck(r: QuizResponse, now: number): boolean {
  if (r.status !== 'in-progress') return false;
  const last = r.lastWriteAt?.toMillis?.();
  if (!last) return false;
  return now - last > STUCK_THRESHOLD_MS;
}

export function studentFlags(r: QuizResponse, now: number): StudentFlags {
  const raisedAt = r.handRaisedAt?.toMillis?.();
  const handMinutes = raisedAt ? Math.floor((now - raisedAt) / 60_000) : null;
  let idleMinutes: number | null = null;
  if (isStuck(r, now)) {
    const last = r.lastWriteAt?.toMillis?.() ?? now;
    idleMinutes = Math.max(2, Math.floor((now - last) / 60_000));
  }
  return { handMinutes, idleMinutes };
}

export interface SortableStudent {
  name: string;
  sortName?: string;
  status: QuizResponse['status'];
  score: number | null;
  tabWarnings: number;
}

const STATUS_ORDER: Record<QuizResponse['status'], number> = {
  'in-progress': 0,
  joined: 1,
  completed: 2,
};

function lastNameKey(s: SortableStudent): string {
  if (s.sortName) return s.sortName;
  const parts = s.name.trim().split(/\s+/);
  const last = parts.pop() ?? '';
  return parts.length > 0 ? `${last}, ${parts.join(' ')}` : last;
}

export function compareStudents(
  a: SortableStudent,
  b: SortableStudent,
  sortBy: MonitorSortBy
): number {
  switch (sortBy) {
    case 'last': {
      const cmp = compareNameText(lastNameKey(a), lastNameKey(b));
      return cmp !== 0 ? cmp : a.name.localeCompare(b.name);
    }
    case 'status': {
      const cmp = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
      return cmp !== 0 ? cmp : a.name.localeCompare(b.name);
    }
    case 'score': {
      const cmp = (b.score ?? -1) - (a.score ?? -1);
      return cmp !== 0 ? cmp : a.name.localeCompare(b.name);
    }
    default:
      return a.name.localeCompare(b.name);
  }
}

export function matchesFilter(
  s: SortableStudent,
  filterBy: MonitorFilterBy
): boolean {
  switch (filterBy) {
    case 'hi':
      return s.score != null && s.score >= 80;
    case 'mid':
      return s.score != null && s.score >= 60 && s.score < 80;
    case 'low':
      return s.score != null && s.score < 60;
    case 'tabs':
      return s.tabWarnings > 0;
    default:
      return true;
  }
}

export { joinCodesAllowedForBuildings } from '@/utils/anonymousJoin';

export function orderRoster<T>(
  items: readonly T[],
  sortable: (item: T) => SortableStudent,
  sortBy: MonitorSortBy,
  filterBy: MonitorFilterBy,
  applyToolbar: boolean
): T[] {
  return items
    .filter((item) =>
      applyToolbar ? matchesFilter(sortable(item), filterBy) : true
    )
    .sort((a, b) =>
      compareStudents(sortable(a), sortable(b), applyToolbar ? sortBy : 'first')
    );
}

export function rosterListOrder(
  students: readonly MonitorStudent[],
  bucket: BucketKey,
  config: Pick<
    QuizConfig,
    'monitorSortBy' | 'monitorFilterBy' | 'monitorBoardView'
  >,
  session: Pick<QuizSession, 'handRaiseEnabled'>,
  keepKey?: string | null
): { hands: MonitorStudent[]; rest: MonitorStudent[] } {
  const handsFirst =
    bucket === 'inProgress' &&
    !(config.monitorBoardView ?? true) &&
    session.handRaiseEnabled === true;
  const hands = handsFirst ? students.filter((s) => s.hand != null) : [];
  const handKeys = new Set(hands.map((s) => s.key));
  const applyToolbar = bucket !== 'notStarted';
  const sortable = (s: MonitorStudent): SortableStudent => ({
    name: s.name,
    sortName: s.sortName,
    status: s.response.status,
    score: s.bandScore,
    tabWarnings: s.tabWarnings,
  });
  const filterBy = config.monitorFilterBy ?? 'all';
  const sorted = orderRoster(
    students.filter((s) => !handKeys.has(s.key)),
    sortable,
    config.monitorSortBy ?? 'first',
    'all',
    applyToolbar
  );
  const rest = applyToolbar
    ? sorted.filter(
        (s) => s.key === keepKey || matchesFilter(sortable(s), filterBy)
      )
    : sorted;
  return { hands, rest };
}

export const isClaimedPaperRow = (
  key: string,
  r: { paperWrittenBatchId?: string; studentUid?: string }
): boolean =>
  key.startsWith('pin-') && !!r.paperWrittenBatchId && r.studentUid !== key;
