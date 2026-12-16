// One student's status on Caseload, shared by the All students table and the student rail.
import type {
  CaseloadKind,
  CaseloadNowRow,
  CaseloadProgress,
} from '@/utils/supportStaff/caseload';

/** A student counts as working only with activity this recent, on every kind of work. */
export const CASELOAD_WORKING_MS = 5 * 60_000;

/** Kinds that save as the student works; the others write only on answers or submits, so never read as Idle. */
const HEARTBEAT_KINDS: ReadonlySet<CaseloadKind> = new Set([
  'quiz',
  'writing',
  'flashcards',
  'guided-learning',
]);

/** What the status reads from a row; work view rows carry no clock or hand. */
export type CaseloadStatusInput = Pick<
  CaseloadNowRow,
  'kind' | 'status' | 'activeAt'
> &
  Partial<Pick<CaseloadNowRow, 'handRaised' | 'waitingForStart' | 'paused'>>;

/** In progress with recent activity; rows from older servers carry no activity time. */
const activeNow = (r: CaseloadStatusInput, now: number): boolean =>
  r.activeAt === undefined ||
  (r.activeAt !== null && now - r.activeAt <= CASELOAD_WORKING_MS);

export type CaseloadStatusKind =
  | 'hand'
  | 'waiting'
  | 'paused'
  | 'working'
  | 'idle'
  | 'inProgress'
  | 'done'
  | 'notStarted';

export const caseloadStatusKind = (
  r: CaseloadStatusInput,
  now: number
): CaseloadStatusKind => {
  if (r.handRaised) return 'hand';
  if (r.waitingForStart) return 'waiting';
  if (r.status === 'inProgress' && r.paused) return 'paused';
  if (r.status === 'inProgress' && !HEARTBEAT_KINDS.has(r.kind))
    return 'inProgress';
  if (r.status === 'inProgress') return activeNow(r, now) ? 'working' : 'idle';
  if (r.status === 'done') return 'done';
  return 'notStarted';
};

const NEED_RANK: Record<CaseloadStatusKind, number> = {
  hand: 0,
  waiting: 1,
  paused: 2,
  working: 3,
  inProgress: 4,
  idle: 5,
  notStarted: 6,
  done: 7,
};

/** Lower comes first: the work a student most likely needs an adult for. */
export const caseloadNeedRank = (r: CaseloadNowRow, now: number): number =>
  NEED_RANK[caseloadStatusKind(r, now)];

export const CASELOAD_STATUS_LABEL: Record<
  Exclude<CaseloadStatusKind, 'idle'>,
  string
> = {
  hand: 'Hand raised',
  waiting: 'Waiting to start',
  paused: 'Paused',
  working: 'Working',
  inProgress: 'In progress',
  done: 'Submitted',
  notStarted: 'Not started',
};

/** "6 min", "2 hr", "3 days": how long ago, in the monitor's short words. */
export const caseloadAgo = (at: number, now: number): string => {
  const minutes = Math.max(1, Math.floor((now - at) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 day' : `${days} days`;
};

/** The status words for one row: "Working", "Idle 2 hr", "Submitted". */
export const caseloadStatusLabel = (
  r: CaseloadStatusInput,
  now: number
): string => {
  const kind = caseloadStatusKind(r, now);
  if (kind !== 'idle') return CASELOAD_STATUS_LABEL[kind];
  return r.activeAt ? `Idle ${caseloadAgo(r.activeAt, now)}` : 'Idle';
};

/** "6 of 10 answered", "12 of 30 mastered", "Slide 7 of 12", "212 words"; null with nothing to count. */
export const caseloadProgressText = (
  p: CaseloadProgress | null | undefined
): string | null => {
  if (!p) return null;
  switch (p.unit) {
    case 'words':
      return p.done === 1 ? '1 word' : `${p.done} words`;
    case 'slides':
      return p.total !== null
        ? `Slide ${p.done} of ${p.total}`
        : `Slide ${p.done}`;
    default:
      return p.total !== null
        ? `${p.done} of ${p.total} ${p.unit}`
        : `${p.done} ${p.unit}`;
  }
};

/** One student's open work, the work that needs an adult most first. */
export const caseloadStudentRows = (
  rows: readonly CaseloadNowRow[],
  studentSourcedId: string,
  now: number
): CaseloadNowRow[] =>
  rows
    .filter((r) => r.studentSourcedId === studentSourcedId)
    .sort((a, b) => caseloadNeedRank(a, now) - caseloadNeedRank(b, now));

/** The row that needs an adult most, for one student. */
export const caseloadTopRow = (
  rows: readonly CaseloadNowRow[],
  studentSourcedId: string,
  now: number
): CaseloadNowRow | undefined =>
  caseloadStudentRows(rows, studentSourcedId, now)[0];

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
  row: CaseloadNowRow | undefined,
  now: number
): CaseloadRailStatus | null => {
  if (!row) return null;
  const kind = caseloadStatusKind(row, now);
  return kind === 'done' ||
    kind === 'notStarted' ||
    kind === 'idle' ||
    kind === 'inProgress'
    ? null
    : kind;
};
