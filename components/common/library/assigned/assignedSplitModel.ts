import type { AssignedClass, AssignedStatus } from '@/utils/assignedStatus';
import type { EpochWindow } from '@/utils/periodPlan';
import type { ClassActionKind } from './assignedWording';
import { formatOpensAt } from './assignedWording';

// The Assigned tab's Quiz | Class layout: one main button per class row, the rest in its menu.

export type SplitView = 'quiz' | 'class';

export type ClassMainKind = ClassActionKind | 'results' | 'grade';

export interface ClassMain {
  kind: ClassMainKind;
  label: string;
}

/** One class row's main button. */
export function classMain(c: AssignedClass, s: AssignedStatus): ClassMain {
  switch (c.status) {
    case 'open':
      // Still open after its bell: closing it is the next step.
      return stillOpen(c)
        ? { kind: 'close', label: c.label ? `Close ${c.label}` : 'Close' }
        : { kind: 'monitor', label: 'Monitor' };
    case 'paused':
      return { kind: 'resume', label: 'Resume' };
    case 'ready':
      return { kind: 'open', label: 'Open' };
    case 'scheduled':
      return { kind: 'open', label: 'Open now' };
    case 'closed':
      return s.grading === 'needs-grading'
        ? { kind: 'grade', label: 'Grade' }
        : { kind: 'results', label: 'Results' };
  }
}

/** The class actions that go in a class row's menu. */
export function classMenuKinds(c: AssignedClass): ClassActionKind[] {
  switch (c.status) {
    case 'open':
      return stillOpen(c) ? ['monitor', 'pause'] : ['close', 'pause'];
    case 'paused':
      return ['close', 'monitor'];
    case 'closed':
      return ['reopen'];
    default:
      return [];
  }
}

/** Quiz list order: open now, then work to grade, then upcoming, then the rest. */
export function splitRank(s: AssignedStatus): number {
  if (s.classes.some((c) => c.status === 'open' || c.status === 'paused'))
    return 0;
  if (s.grading === 'needs-grading' || s.grading === 'scores-unpublished')
    return 1;
  if (s.classes.some((c) => c.status === 'ready' || c.status === 'scheduled'))
    return 2;
  return 3;
}

export interface SplitClass {
  id: string;
  label: string;
  /** Today's bell window; null without a bell schedule or when the class doesn't meet today. */
  bell: EpochWindow | null;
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

/** Where a class's bell stands today. */
export function classTiming(c: SplitClass, nowMs: number): ClassTiming {
  if (!c.bell) return { kind: 'none', text: '' };
  const range = `${clock(c.bell.openAt)} to ${clock(c.bell.closeAt)}`;
  if (nowMs >= c.bell.closeAt) return { kind: 'ended', text: 'Ended' };
  if (nowMs >= c.bell.openAt) return { kind: 'now', text: `${range} · now` };
  return { kind: 'later', text: range };
}

/** Today's bell order, then classes with no bell today by name. */
export function orderClasses(classes: readonly SplitClass[]): SplitClass[] {
  return [...classes].sort((a, b) => {
    if (a.bell && b.bell) return a.bell.openAt - b.bell.openAt;
    if (a.bell) return -1;
    if (b.bell) return 1;
    return a.label.localeCompare(b.label, undefined, { numeric: true });
  });
}

/** The class to show first: the one in session, else the next to start, else the first. */
export function defaultClass(
  ordered: readonly SplitClass[],
  nowMs: number
): string | null {
  const now = ordered.find((c) => classTiming(c, nowMs).kind === 'now');
  if (now) return now.id;
  const next = ordered.find((c) => classTiming(c, nowMs).kind === 'later');
  return (next ?? ordered[0])?.id ?? null;
}

/** A class row's grey text after its status word. */
export function classRowDetail(
  c: AssignedClass,
  nowMs: number,
  counts = true
): string {
  if (c.status === 'scheduled' && c.opensAt != null)
    return `Opens ${formatOpensAt(c.opensAt, nowMs)}`;
  if (c.status === 'ready') return '';
  if (!counts) return '';
  return c.total != null && c.total > 0
    ? `${c.submitted} of ${c.total} submitted`
    : `${c.submitted} submitted`;
}

/** Open past its period with nobody closing it: the Class list marks it Still open. */
export function stillOpen(c: AssignedClass): boolean {
  return (
    (c.status === 'open' || c.status === 'paused') &&
    (c.openPastBell || c.leftOpenSince != null)
  );
}
