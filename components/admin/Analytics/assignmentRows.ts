import type { AssignmentCounts, AssignmentTotals } from './analyticsData';

export interface AssignmentTypeRow {
  type: string;
  counts: AssignmentCounts;
  prevCreated: number | null;
  weekly: number[];
}

const EMPTY: AssignmentCounts = { created: 0, started: 0, submitted: 0 };

export function sumCounts(
  types: Record<string, AssignmentCounts> | undefined
): AssignmentCounts {
  return Object.values(types ?? {}).reduce(
    (sum, c) => ({
      created: sum.created + c.created,
      started: sum.started + c.started,
      submitted: sum.submitted + c.submitted,
    }),
    EMPTY
  );
}

export function assignmentRows(
  totals: AssignmentTotals,
  building: string
): AssignmentTypeRow[] {
  const recent = totals.recent[building] ?? {};
  const types = new Set([
    ...Object.keys(recent),
    ...totals.weeks.flatMap((w) => Object.keys(w.buildings[building] ?? {})),
  ]);
  return [...types]
    .map((type) => ({
      type,
      counts: recent[type] ?? EMPTY,
      prevCreated: totals.previous
        ? (totals.previous[building]?.[type]?.created ?? 0)
        : null,
      weekly: totals.weeks.map(
        (w) => w.buildings[building]?.[type]?.created ?? 0
      ),
    }))
    .sort(
      (a, b) =>
        b.counts.created - a.counts.created ||
        b.counts.submitted - a.counts.submitted
    );
}

export function formatHours(hours: number | undefined): string {
  if (hours === undefined) return '—';
  if (hours < 1) return 'Under 1 hour';
  if (hours < 48) {
    const n = Math.round(hours);
    return `${n} ${n === 1 ? 'hour' : 'hours'}`;
  }
  return `${Math.round(hours / 24)} days`;
}
