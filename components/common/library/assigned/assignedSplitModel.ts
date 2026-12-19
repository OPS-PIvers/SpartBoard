import type { AssignedClass, AssignedStatus } from '@/utils/assignedStatus';
import type { EpochWindow } from '@/utils/periodPlan';
import type { ClassActionKind } from './assignedWording';
import { formatOpensAt } from './assignedWording';

export type SplitView = 'quiz' | 'class';

export type ClassSlotKind = ClassActionKind | 'results' | 'grade';

export interface ClassSlot {
  kind: ClassSlotKind;
  label: string;
}

export type ClassSlots = readonly [
  ClassSlot | null,
  ClassSlot | null,
  ClassSlot | null,
];

const slot = (kind: ClassSlotKind, label: string): ClassSlot => ({
  kind,
  label,
});

export function classSlots(c: AssignedClass, s: AssignedStatus): ClassSlots {
  switch (c.status) {
    case 'open':
      return [
        slot('pause', 'Pause'),
        slot('monitor', 'Monitor'),
        slot('close', 'Close'),
      ];
    case 'paused':
      return [
        slot('resume', 'Resume'),
        slot('monitor', 'Monitor'),
        slot('close', 'Close'),
      ];
    case 'ready':
      return [slot('open', 'Open'), null, null];
    case 'scheduled':
      return [slot('open', 'Open now'), null, null];
    case 'closed':
      return [
        slot('reopen', 'Reopen'),
        s.grading === 'needs-grading'
          ? slot('grade', 'Grade')
          : slot('results', 'Results'),
        null,
      ];
  }
}

export type SplitShow = 'all' | 'open' | 'grade' | 'publish';

export const SHOW_OPTIONS: readonly [SplitShow, string][] = [
  ['all', 'Everything'],
  ['open', 'Open now'],
  ['grade', 'To grade'],
  ['publish', 'To publish'],
];

export function matchesShow(s: AssignedStatus, show: SplitShow): boolean {
  switch (show) {
    case 'all':
      return true;
    case 'open':
      return s.classes.some(
        (c) => c.status === 'open' || c.status === 'paused'
      );
    case 'grade':
      return s.grading === 'needs-grading';
    case 'publish':
      return s.grading === 'scores-unpublished';
  }
}

export interface SplitClass {
  id: string;
  label: string;
  bell: EpochWindow | null;
  students?: number;
}

export type ClassTiming =
  | { kind: 'now'; text: string }
  | { kind: 'ended'; text: string }
  | { kind: 'later'; text: string }
  | { kind: 'none'; text: '' };

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

export function classHeaderLine(c: SplitClass): string {
  const parts: string[] = [];
  if (c.bell) parts.push(`${clock(c.bell.openAt)} to ${clock(c.bell.closeAt)}`);
  if (c.students)
    parts.push(`${c.students} student${c.students === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

export function classTiming(c: SplitClass, nowMs: number): ClassTiming {
  if (!c.bell) return { kind: 'none', text: '' };
  const range = `${clock(c.bell.openAt)} to ${clock(c.bell.closeAt)}`;
  if (nowMs >= c.bell.closeAt) return { kind: 'ended', text: 'Ended' };
  if (nowMs >= c.bell.openAt) return { kind: 'now', text: `${range} · now` };
  return { kind: 'later', text: range };
}

export function orderClasses(classes: readonly SplitClass[]): SplitClass[] {
  return [...classes].sort((a, b) => {
    if (a.bell && b.bell) return a.bell.openAt - b.bell.openAt;
    if (a.bell) return -1;
    if (b.bell) return 1;
    return a.label.localeCompare(b.label, undefined, { numeric: true });
  });
}

export function defaultClass(
  ordered: readonly SplitClass[],
  nowMs: number
): string | null {
  const now = ordered.find((c) => classTiming(c, nowMs).kind === 'now');
  if (now) return now.id;
  const next = ordered.find((c) => classTiming(c, nowMs).kind === 'later');
  return (next ?? ordered[0])?.id ?? null;
}

export type ClassProgress =
  | {
      kind: 'bar';
      submitted: number;
      working: number;
      notStarted: number | null;
      total: number | null;
      toGrade: number | null;
      avgPct: number | null;
      closed: boolean;
    }
  | { kind: 'text'; text: string }
  | { kind: 'none' };

export function classProgress(
  c: AssignedClass,
  nowMs: number,
  counts = true
): ClassProgress {
  if (c.status === 'scheduled' && c.opensAt != null)
    return { kind: 'text', text: `Opens ${formatOpensAt(c.opensAt, nowMs)}` };
  if (c.status === 'ready' || c.status === 'scheduled')
    return c.inSession
      ? { kind: 'text', text: 'In class now' }
      : { kind: 'none' };
  if (!counts) return { kind: 'none' };
  const total = c.total != null && c.total > 0 ? c.total : null;
  const working = Math.max(c.started - c.submitted, 0);
  return {
    kind: 'bar',
    submitted: c.submitted,
    working,
    notStarted:
      total != null ? Math.max(total - c.submitted - working, 0) : null,
    total,
    toGrade: c.toGrade,
    avgPct: c.avgPct,
    closed: c.status === 'closed',
  };
}

export function stillOpen(c: AssignedClass): boolean {
  return (
    (c.status === 'open' || c.status === 'paused') &&
    (c.openPastBell || c.leftOpenSince != null)
  );
}
