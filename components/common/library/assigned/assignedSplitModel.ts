import type { AssignedClass, AssignedStatus } from '@/utils/assignedStatus';
import type { EpochWindow } from '@/utils/periodPlan';
import type { ClassActionKind } from './assignedWording';
import { formatOpensAt } from './assignedWording';

// The Assigned tab's Quiz | Class layout: every class row shows the same three action slots.

export type SplitView = 'quiz' | 'class';

export type ClassSlotKind = ClassActionKind | 'results' | 'grade';

export interface ClassSlot {
  kind: ClassSlotKind;
  label: string;
}

/** A class row's three fixed slots: start or pause, monitor or results, and close. */
export type ClassSlots = readonly [
  ClassSlot | null,
  ClassSlot | null,
  ClassSlot | null,
];

const slot = (kind: ClassSlotKind, label: string): ClassSlot => ({
  kind,
  label,
});

/** Every action a class can take now, in the same place on every row. */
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

/** The rail's Show filter (ADR 0018): it narrows the list and keeps its date order. */
export type SplitShow = 'all' | 'open' | 'grade' | 'publish';

export const SHOW_OPTIONS: readonly [SplitShow, string][] = [
  ['all', 'Everything'],
  ['open', 'Open now'],
  ['grade', 'To grade'],
  ['publish', 'To publish'],
];

/** True when an assignment belongs under the picked Show option. */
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
  /** Today's bell window; null without a bell schedule or when the class doesn't meet today. */
  bell: EpochWindow | null;
  /** Roster size, when the class has a roster with students. */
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

/** The Class view header's line: today's bell and the roster size. */
export function classHeaderLine(c: SplitClass): string {
  const parts: string[] = [];
  if (c.bell) parts.push(`${clock(c.bell.openAt)} to ${clock(c.bell.closeAt)}`);
  if (c.students)
    parts.push(`${c.students} student${c.students === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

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

/** What a class row's fixed progress column shows. */
export type ClassProgress =
  | {
      kind: 'bar';
      submitted: number;
      working: number;
      /** Null when the roster size is unknown. */
      notStarted: number | null;
      total: number | null;
      /** Closed: what is left to grade and the average, when the kind knows them. */
      toGrade: number | null;
      avgPct: number | null;
      closed: boolean;
    }
  | { kind: 'text'; text: string }
  | { kind: 'none' };

/** A class row's progress column: a bar once it has opened, its timing before. */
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

/** Open past its period with nobody closing it: the Class list marks it Still open. */
export function stillOpen(c: AssignedClass): boolean {
  return (
    (c.status === 'open' || c.status === 'paused') &&
    (c.openPastBell || c.leftOpenSince != null)
  );
}
