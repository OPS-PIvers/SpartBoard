import type {
  AssignedClass,
  AssignedMainAction,
  AssignedStatus,
  ClassStatus,
} from '@/utils/assignedStatus';
import type { PeriodAccess, PeriodAccessSessionFields } from '@/types';
import { dueLockAt } from '@/utils/periodAccess';
import { BELL_CLOSE_CUSHION_MS, type EpochWindow } from '@/utils/periodPlan';

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export function formatOpensAt(ms: number, nowMs: number): string {
  const at = new Date(ms);
  const time = at.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (at.toDateString() === new Date(nowMs).toDateString()) return time;
  return `${at.toLocaleDateString(undefined, { weekday: 'short' })} ${time}`;
}

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

export function classBellText(
  run: Pick<PeriodAccessSessionFields, 'accessMode'>,
  bell: EpochWindow | null | undefined
): string | null {
  if (!bell || run.accessMode === 'assessment') return null;
  return `${clock(bell.openAt)} to ${clock(bell.closeAt - BELL_CLOSE_CUSHION_MS)}`;
}

export function closeText(
  run: Pick<
    PeriodAccessSessionFields,
    'accessMode' | 'periodAccess' | 'dueLocks'
  > & { dueAt?: number | null },
  nowMs: number,
  bellCloseOn: (row: PeriodAccess, atMs: number) => number | null
): string | null {
  const rows = Object.values(run.periodAccess ?? {});
  if (run.accessMode === 'assessment' || rows.length === 0) {
    const due = dueLockAt(run);
    return due != null
      ? `Closes ${formatOpensAt(due, nowMs)}`
      : 'Closes manually';
  }
  const closes = rows.filter(
    (r): r is PeriodAccess & { closeAt: number } => r.closeAt != null
  );
  if (closes.length === 0) return 'Closes manually';
  if (
    closes.some(
      (r) => bellCloseOn(r, r.closeAt - BELL_CLOSE_CUSHION_MS - 1) === r.closeAt
    )
  )
    return 'Closes at the end of each class';
  const times = new Set(closes.map((r) => r.closeAt));
  return times.size === 1
    ? `Closes ${formatOpensAt(closes[0].closeAt, nowMs)}`
    : null;
}

const turnedIn = (submitted: number, total: number | null) =>
  total != null && total > 0
    ? `${submitted} of ${total} submitted`
    : `${submitted} submitted`;

export interface AccessBadge {
  label: string;
  tone: 'success' | 'warn' | 'info' | 'scheduled' | 'neutral';
  dot?: boolean;
}

const BADGE_TONE: Record<ClassStatus, AccessBadge['tone']> = {
  open: 'success',
  paused: 'warn',
  ready: 'info',
  scheduled: 'scheduled',
  closed: 'neutral',
};

export function classBadge(c: AssignedClass): AccessBadge {
  return {
    label: CLASS_STATUS_WORD[c.status],
    tone: BADGE_TONE[c.status],
    dot: c.status === 'open',
  };
}

const named = (word: string, of: AssignedClass[], single: boolean) =>
  single || of.length === 0
    ? word
    : of.length === 1
      ? `${word} · ${of[0].label}`
      : `${word} · ${of.length} classes`;

export function accessBadge(s: AssignedStatus): AccessBadge {
  const by = (st: ClassStatus) => s.classes.filter((c) => c.status === st);
  const open = by('open');
  if (open.length > 0)
    return {
      label: named('Open', open, s.singleLine),
      tone: 'success',
      dot: true,
    };
  const paused = by('paused');
  if (paused.length > 0)
    return { label: named('Paused', paused, s.singleLine), tone: 'warn' };
  if (by('ready').length > 0) return { label: 'Ready', tone: 'info' };
  if (by('scheduled').length > 0)
    return { label: 'Scheduled', tone: 'scheduled' };
  return { label: 'Closed', tone: 'neutral' };
}

export function detailText(
  s: AssignedStatus,
  nowMs: number,
  counts = true
): string {
  const line = s.line;
  const parts: string[] = [];
  const toGo = (shown: number) => {
    const left = s.classes.filter((c) => c.status !== 'closed').length - shown;
    if (left > 0) parts.push(`${plural(left, 'class', 'classes')} to go`);
  };
  switch (line.kind) {
    case 'open': {
      const open = s.classes.filter((c) => c.status === 'open');
      if (counts) {
        const n = open.reduce((t, c) => t + c.submitted, 0);
        const totals = open.map((c) => c.total);
        const total = totals.every((t) => t != null)
          ? totals.reduce<number>((t, x) => t + (x ?? 0), 0)
          : null;
        parts.push(
          open.length > 0
            ? turnedIn(n, total)
            : turnedIn(line.submitted, line.total)
        );
      }
      toGo(
        Math.max(open.length, 1) +
          s.classes.filter((c) => c.status === 'paused').length
      );
      break;
    }
    case 'paused':
      toGo(Math.max(s.classes.filter((c) => c.status === 'paused').length, 1));
      break;
    case 'scheduled':
      parts.push(`Opens ${formatOpensAt(line.opensAt, nowMs)}`);
      break;
    case 'ready': {
      const total = line.readyCount + line.scheduledCount + line.closedCount;
      if (s.singleLine) break;
      parts.push(
        line.closedCount > 0
          ? `${line.closedCount} of ${plural(total, 'class', 'classes')} closed`
          : plural(total, 'class', 'classes')
      );
      break;
    }
    case 'students-scheduled':
      break;
    case 'needs-grading':
      parts.push(line.count > 0 ? `${line.count} to grade` : 'Needs grading');
      break;
    case 'grading-unknown':
      break;
    case 'scores-unpublished':
      if (counts) parts.push(`${line.submitted} submitted`);
      break;
    case 'view-only':
      parts.push('View only');
      break;
    case 'done':
      if (line.scoresPublished) parts.push('Scores published');
      break;
  }
  if (
    line.kind !== 'needs-grading' &&
    s.grading === 'needs-grading' &&
    s.action.kind !== 'grade'
  )
    parts.push('Needs grading');
  return parts.join(' · ');
}

export function classDetailText(
  c: AssignedClass,
  nowMs: number,
  bellLabel: string | null,
  counts = true
): string {
  if (c.status === 'scheduled' && c.opensAt != null)
    return `Opens ${formatOpensAt(c.opensAt, nowMs)}`;
  if (c.status === 'ready') return bellLabel ?? '';
  return counts ? turnedIn(c.submitted, c.total) : '';
}

export function mainActionLabel(
  action: AssignedMainAction,
  needsGrading: number | null
): string {
  switch (action.kind) {
    case 'open':
      return action.classLabel ? `Open for ${action.classLabel}` : 'Open';
    case 'resume':
      return action.classLabel ? `Resume ${action.classLabel}` : 'Resume';
    case 'monitor':
      return 'Monitor';
    case 'grade':
      return needsGrading ? `Grade (${needsGrading})` : 'Grade';
    case 'publish':
      return 'Publish scores';
    case 'results':
      return 'Results';
    case 'choose-class':
      return 'Choose class';
  }
}

export const CLASS_STATUS_WORD: Record<ClassStatus, string> = {
  open: 'Open',
  paused: 'Paused',
  ready: 'Ready',
  scheduled: 'Scheduled',
  closed: 'Closed',
};

export type ClassActionKind =
  'open' | 'pause' | 'resume' | 'close' | 'reopen' | 'monitor';

export function classActions(status: ClassStatus): ClassActionKind[] {
  switch (status) {
    case 'open':
      return ['pause', 'close'];
    case 'paused':
      return ['resume', 'close'];
    case 'closed':
      return ['reopen'];
    default:
      return ['open'];
  }
}

export const CLASS_ACTION_LABEL: Record<ClassActionKind, string> = {
  open: 'Open',
  pause: 'Pause',
  resume: 'Resume',
  close: 'Close',
  reopen: 'Reopen',
  monitor: 'Monitor',
};
