// One student's status on Caseload, shared by the All students table and the student rail.
import type { CaseloadNowRow } from '@/utils/supportStaff/caseload';

/** Lower comes first: the work a student most likely needs an adult for. */
export const caseloadNeedRank = (r: CaseloadNowRow): number => {
  if (r.handRaised) return 0;
  if (r.waitingForStart) return 1;
  if (r.paused) return 2;
  if (r.status === 'inProgress') return 3;
  if (r.status === 'notStarted') return 4;
  return 5;
};

export type CaseloadStatusKind =
  'hand' | 'waiting' | 'paused' | 'working' | 'done' | 'notStarted';

export const caseloadStatusKind = (r: CaseloadNowRow): CaseloadStatusKind => {
  if (r.handRaised) return 'hand';
  if (r.waitingForStart) return 'waiting';
  if (r.status === 'inProgress' && r.paused) return 'paused';
  if (r.status === 'inProgress') return 'working';
  if (r.status === 'done') return 'done';
  return 'notStarted';
};

export const CASELOAD_STATUS_LABEL: Record<CaseloadStatusKind, string> = {
  hand: 'Hand raised',
  waiting: 'Waiting to start',
  paused: 'Paused',
  working: 'Working',
  done: 'Submitted',
  notStarted: 'Not started',
};

/** One student's open work, the work that needs an adult most first. */
export const caseloadStudentRows = (
  rows: readonly CaseloadNowRow[],
  studentSourcedId: string
): CaseloadNowRow[] =>
  rows
    .filter((r) => r.studentSourcedId === studentSourcedId)
    .sort((a, b) => caseloadNeedRank(a) - caseloadNeedRank(b));

/** The row that needs an adult most, for one student. */
export const caseloadTopRow = (
  rows: readonly CaseloadNowRow[],
  studentSourcedId: string
): CaseloadNowRow | undefined => caseloadStudentRows(rows, studentSourcedId)[0];

/** Which class a row belongs to; two teachers' classes can share a name. */
export const caseloadClassKey = (
  r: Pick<CaseloadNowRow, 'teacherUid' | 'rosterId'>
): string => `${r.teacherUid}|${r.rosterId}`;

/** One open assignment row, unique across classes. */
export const caseloadRowKey = (r: CaseloadNowRow): string =>
  `${caseloadClassKey(r)}|${r.kind}:${r.sessionId}`;

export interface CaseloadClassChoice {
  key: string;
  className: string;
  rows: CaseloadNowRow[];
}

/** A student's rows grouped by class, classes in the order of their neediest row. */
export const caseloadClassChoices = (
  sorted: readonly CaseloadNowRow[]
): CaseloadClassChoice[] => {
  const byKey = new Map<string, CaseloadClassChoice>();
  for (const r of sorted) {
    const key = caseloadClassKey(r);
    const c = byKey.get(key) ?? { key, className: r.className, rows: [] };
    c.rows.push(r);
    byKey.set(key, c);
  }
  return [...byKey.values()];
};

/** What the rail shows for a student; null when nothing is going on. */
export type CaseloadRailStatus = Extract<
  CaseloadStatusKind,
  'hand' | 'waiting' | 'paused' | 'working'
>;

export const caseloadRailStatus = (
  row: CaseloadNowRow | undefined
): CaseloadRailStatus | null => {
  if (!row) return null;
  const kind = caseloadStatusKind(row);
  return kind === 'done' || kind === 'notStarted' ? null : kind;
};
