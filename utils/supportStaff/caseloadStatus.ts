import type {
  CaseloadKind,
  CaseloadNowRow,
  CaseloadProgress,
} from '@/utils/supportStaff/caseload';

export const CASELOAD_WORKING_MS = 5 * 60_000;

const HEARTBEAT_KINDS: ReadonlySet<CaseloadKind> = new Set([
  'quiz',
  'writing',
  'flashcards',
  'guided-learning',
]);

export type CaseloadStatusInput = Pick<
  CaseloadNowRow,
  'kind' | 'status' | 'activeAt'
> &
  Partial<Pick<CaseloadNowRow, 'handRaised' | 'waitingForStart' | 'paused'>>;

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

export const caseloadAgo = (at: number, now: number): string => {
  const minutes = Math.max(1, Math.floor((now - at) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 day' : `${days} days`;
};

export const caseloadStatusLabel = (
  r: CaseloadStatusInput,
  now: number
): string => {
  const kind = caseloadStatusKind(r, now);
  if (kind !== 'idle') return CASELOAD_STATUS_LABEL[kind];
  return r.activeAt ? `Idle ${caseloadAgo(r.activeAt, now)}` : 'Idle';
};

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

export const caseloadStudentRows = (
  rows: readonly CaseloadNowRow[],
  studentSourcedId: string,
  now: number
): CaseloadNowRow[] =>
  rows
    .filter((r) => r.studentSourcedId === studentSourcedId)
    .sort((a, b) => caseloadNeedRank(a, now) - caseloadNeedRank(b, now));

export const caseloadTopRow = (
  rows: readonly CaseloadNowRow[],
  studentSourcedId: string,
  now: number
): CaseloadNowRow | undefined =>
  caseloadStudentRows(rows, studentSourcedId, now)[0];

export const caseloadClassKey = (
  r: Pick<CaseloadNowRow, 'teacherUid' | 'rosterId'>
): string => `${r.teacherUid}|${r.rosterId}`;

export const caseloadRowKey = (r: CaseloadNowRow): string =>
  `${caseloadClassKey(r)}|${r.kind}:${r.sessionId}`;

export interface CaseloadClassChoice {
  key: string;
  className: string;
  rows: CaseloadNowRow[];
}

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
