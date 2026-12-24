import { roundScore } from '@/utils/formatScore';
import type { Student } from '@/types';
import {
  isCompletionOnly,
  isScoredMiniAppRow,
  isPublishedFor,
  isSessionRow,
  gradebookDocId,
  unopenedRow,
  type FinalScore,
  type GradebookClassStateDoc,
  type GradebookColumnConfig,
  type GradebookKind,
  type GradebookMark,
  type GradebookSettingsBody,
  type GradebookSort,
  type GradeIndexRow,
  type GradingPeriod,
} from './gradebookCore';

export interface GradebookColumn {
  sessionId: string;
  kind: GradebookKind;
  title: string;
  dueAt: number | null;
  closeAt: number | null;
  sortAt: number;
  max: number | null;
  config: GradebookColumnConfig | null;
  categoryId: string;
  completionOnly: boolean;
  hasUnpublished: boolean;
  ungradedCount: number;
  hidden: boolean;
}

export type NameFormat = GradebookClassStateDoc['nameFormat'];
export type CellFormat = 'percent' | 'points';

export const GRADEBOOK_MARK_BATCH = 8;

export const DEFAULT_GRADEBOOK_SORT: GradebookSort = {
  key: 'last',
  dir: 'asc',
  ref: null,
};

function mostCommon(values: number[]): number | null {
  if (values.length === 0) return null;
  const counts = new Map<number, number>();
  let best = values[0];
  for (const v of values) {
    const n = (counts.get(v) ?? 0) + 1;
    counts.set(v, n);
    if (n > (counts.get(best) ?? 0)) best = v;
  }
  return best;
}

export interface RowLookup {
  row: (
    sessionId: string,
    studentUid: string,
    mark: GradebookMark | null
  ) => GradeIndexRow | null;
  sessionIds: string[];
}

export function rowLookup(rows: readonly GradeIndexRow[]): RowLookup {
  const byKey = new Map<string, GradeIndexRow>();
  const sessions = new Map<string, GradeIndexRow>();
  const scoredMax = new Map<string, number>();
  const sessionIds = new Set<string>();
  for (const r of rows) {
    sessionIds.add(r.sessionId);
    if (isSessionRow(r)) sessions.set(r.sessionId, r);
    else byKey.set(gradebookDocId(r.sessionId, r.studentUid), r);
    if (isScoredMiniAppRow(r) && r.max) scoredMax.set(r.sessionId, r.max);
  }
  return {
    sessionIds: [...sessionIds],
    row: (sessionId, studentUid, mark) =>
      byKey.get(gradebookDocId(sessionId, studentUid)) ??
      unopenedRow(sessions.get(sessionId), studentUid, {
        mark,
        scoredMax: scoredMax.get(sessionId) ?? null,
      }),
  };
}

const classDueAt = (session: GradeIndexRow, rosterId: string): number | null =>
  Object.values(session.assignees?.classes ?? {}).find(
    (c) => c.rosterId === rosterId
  )?.dueAt ?? session.dueAt;

export function buildColumns(
  rows: readonly GradeIndexRow[],
  configs: ReadonlyMap<string, GradebookColumnConfig>,
  marks: ReadonlyMap<string, GradebookMark>,
  rosterId: string,
  settings: Pick<GradebookSettingsBody, 'categories'>
): GradebookColumn[] {
  const bySession = new Map<string, GradeIndexRow[]>();
  for (const r of rows) {
    const list = bySession.get(r.sessionId);
    if (list) list.push(r);
    else bySession.set(r.sessionId, [r]);
  }
  const categoryIds = new Set(settings.categories.map((c) => c.id));
  const firstCategory = settings.categories[0]?.id ?? '';
  const out: GradebookColumn[] = [];
  for (const [sessionId, all] of bySession) {
    const session = all.find(isSessionRow);
    const list = all.filter((r) => !isSessionRow(r));
    if (list.length === 0 && session?.missedAt === undefined) continue;
    const head = all.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a));
    const dueAt = session ? classDueAt(session, rosterId) : head.dueAt;
    const config = configs.get(sessionId) ?? null;
    const completionOnly =
      isCompletionOnly(head.kind) && !list.some(isScoredMiniAppRow);
    let hasUnpublished = false;
    let ungradedCount = 0;
    for (const r of list) {
      if (!r.assigned) continue;
      if (r.state === 'awaiting-grade') ungradedCount++;
      const mark = marks.get(`${r.sessionId}__${r.studentUid}`) ?? null;
      if (
        !completionOnly &&
        (r.state === 'scored' || mark?.override) &&
        !isPublishedFor(r, mark)
      ) {
        hasUnpublished = true;
      }
    }
    const opened = new Set(list.map((r) => r.studentUid));
    hasUnpublished ||=
      !completionOnly &&
      [...marks.values()].some((mark) => {
        if (mark.sessionId !== sessionId || !mark.override) return false;
        if (opened.has(mark.studentUid)) return false;
        const derived = unopenedRow(session, mark.studentUid, { mark });
        return !!derived?.assigned && !isPublishedFor(derived, mark);
      });
    const rowMaxes = list
      .map((r) => r.max)
      .filter((m): m is number => typeof m === 'number' && m > 0);
    out.push({
      sessionId,
      kind: head.kind,
      title: head.title,
      dueAt,
      closeAt: (session ?? head).closeAt,
      sortAt: dueAt ?? head.openAt ?? head.createdAt,
      max:
        config?.maxPointsOverride ??
        mostCommon(rowMaxes) ??
        session?.max ??
        null,
      config,
      categoryId:
        config?.category && categoryIds.has(config.category)
          ? config.category
          : firstCategory,
      completionOnly,
      hasUnpublished,
      ungradedCount,
      hidden: config?.hiddenInRosterIds.includes(rosterId) ?? false,
    });
  }
  return out.sort(
    (a, b) => a.sortAt - b.sortAt || a.title.localeCompare(b.title)
  );
}

const ASSIGNED_AT_SUFFIX =
  /\s-\s(?:\p{L}{3,9}\.?\s\d{1,2}|\d{1,2}\s\p{L}{3,9}\.?),?\s\d{1,2}:\d{2}(?:\s?[ap]\.?\s?m\.?)?$/iu;

export function columnHeaderTitles(
  columns: readonly Pick<
    GradebookColumn,
    'sessionId' | 'kind' | 'title' | 'dueAt'
  >[]
): Map<string, string> {
  const fullTitle = (c: (typeof columns)[number]) =>
    typeof c.title === 'string' ? c.title : '';
  const shortTitle = (c: (typeof columns)[number]) =>
    c.kind === 'video-activity'
      ? fullTitle(c).replace(ASSIGNED_AT_SUFFIX, '')
      : fullTitle(c);
  const headerKey = (c: (typeof columns)[number]) =>
    `${shortTitle(c)}\n${c.dueAt === null ? '' : localDateKey(c.dueAt).slice(5)}`;
  const uses = new Map<string, number>();
  for (const c of columns)
    uses.set(headerKey(c), (uses.get(headerKey(c)) ?? 0) + 1);
  return new Map(
    columns.map((c) => [
      c.sessionId,
      uses.get(headerKey(c)) === 1 ? shortTitle(c) : fullTitle(c),
    ])
  );
}

export const videoAssignmentTitles = (
  assignments: readonly {
    id: string;
    className?: string;
    activityTitle?: string;
  }[]
): Map<string, string> =>
  columnHeaderTitles(
    assignments.map((a) => ({
      sessionId: a.id,
      kind: 'video-activity',
      title: a.className ?? a.activityTitle ?? '',
      dueAt: null,
    }))
  );

export const videoClassLine = (
  assignment: { id: string; className?: string; activityTitle?: string },
  titles: ReadonlyMap<string, string>
): string | undefined => {
  const short = assignment.className && titles.get(assignment.id);
  return short === assignment.activityTitle ? undefined : short;
};

export function localDateKey(ms: number): string {
  const d = new Date(ms);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function periodForDate(
  periods: readonly GradingPeriod[],
  ms: number
): GradingPeriod | null {
  const key = localDateKey(ms);
  return periods.find((p) => p.start <= key && key <= p.end) ?? null;
}

export function columnInPeriod(
  column: Pick<GradebookColumn, 'sortAt'>,
  period: GradingPeriod | null
): boolean {
  if (!period) return true;
  const key = localDateKey(column.sortAt);
  return period.start <= key && key <= period.end;
}

export function studentName(
  s: Pick<Student, 'firstName' | 'lastName'>,
  format: NameFormat
): string {
  const first = s.firstName.trim();
  const last = s.lastName.trim();
  if (!last) return first;
  if (!first) return last;
  if (format === 'last-only') return last;
  if (format === 'first-only') return first;
  return format === 'last-first' ? `${last}, ${first}` : `${first} ${last}`;
}

export interface SortableStudent {
  uid: string;
  firstName: string;
  lastName: string;
}

export interface SortLookups {
  overall: (uid: string) => number | null;
  column: (sessionId: string, uid: string) => number | null;
  missing: (uid: string) => number;
  hasFlag: (flagId: string, uid: string) => number;
  inGroup: (groupId: string, uid: string) => boolean;
}

const cmpName = (a: string, b: string): number =>
  a.localeCompare(b, undefined, { sensitivity: 'base' });

export function sortStudents<T extends SortableStudent>(
  list: readonly T[],
  sort: GradebookSort,
  lookups: SortLookups
): T[] {
  const dir = sort.dir === 'desc' ? -1 : 1;
  const byLast = (a: T, b: T): number =>
    cmpName(a.lastName, b.lastName) || cmpName(a.firstName, b.firstName);
  const byFirst = (a: T, b: T): number =>
    cmpName(a.firstName, b.firstName) || cmpName(a.lastName, b.lastName);
  const numeric = (get: (uid: string) => number | null) => (a: T, b: T) => {
    const x = get(a.uid);
    const y = get(b.uid);
    if (x === null && y === null) return byLast(a, b);
    if (x === null) return 1;
    if (y === null) return -1;
    return dir * (x - y) || byLast(a, b);
  };
  let cmp: (a: T, b: T) => number;
  switch (sort.key) {
    case 'first':
      cmp = (a, b) => dir * byFirst(a, b);
      break;
    case 'overall':
      cmp = numeric(lookups.overall);
      break;
    case 'column':
      cmp = numeric((uid) => (sort.ref ? lookups.column(sort.ref, uid) : null));
      break;
    case 'missing':
      cmp = (a, b) =>
        dir * (lookups.missing(a.uid) - lookups.missing(b.uid)) || byLast(a, b);
      break;
    case 'flag':
      cmp = (a, b) =>
        sort.ref
          ? dir *
              (lookups.hasFlag(sort.ref, a.uid) -
                lookups.hasFlag(sort.ref, b.uid)) || byLast(a, b)
          : byLast(a, b);
      break;
    case 'group':
      cmp = (a, b) => {
        if (!sort.ref) return byLast(a, b);
        const x = lookups.inGroup(sort.ref, a.uid) ? 0 : 1;
        const y = lookups.inGroup(sort.ref, b.uid) ? 0 : 1;
        return dir * (x - y) || byLast(a, b);
      };
      break;
    default:
      cmp = (a, b) => dir * byLast(a, b);
  }
  return [...list].sort(cmp);
}

const trim = (n: number): string => String(roundScore(n));

export function formatScore(final: FinalScore, format: CellFormat): string {
  if (final.pct === null) return '';
  if (format === 'points' && final.points !== null && final.max !== null) {
    return `${trim(final.points)}/${trim(final.max)}`;
  }
  return `${Math.round(final.pct)}%`;
}

export const GRADEBOOK_FLAG_COLORS = [
  'rose',
  'amber',
  'orange',
  'emerald',
  'teal',
  'sky',
  'blue',
  'slate',
] as const;

export type GradebookFlagColor = (typeof GRADEBOOK_FLAG_COLORS)[number];

const FLAG_CHIP: Record<GradebookFlagColor, { solid: string; auto: string }> = {
  rose: {
    solid: 'bg-brand-red-primary text-white',
    auto: 'bg-white text-brand-red-primary ring-brand-red-primary',
  },
  amber: {
    solid: 'bg-amber-600 text-white',
    auto: 'bg-white text-amber-700 ring-amber-600',
  },
  orange: {
    solid: 'bg-orange-600 text-white',
    auto: 'bg-white text-orange-700 ring-orange-600',
  },
  emerald: {
    solid: 'bg-emerald-600 text-white',
    auto: 'bg-white text-emerald-700 ring-emerald-600',
  },
  teal: {
    solid: 'bg-teal-600 text-white',
    auto: 'bg-white text-teal-700 ring-teal-600',
  },
  sky: {
    solid: 'bg-sky-600 text-white',
    auto: 'bg-white text-sky-700 ring-sky-600',
  },
  blue: {
    solid: 'bg-brand-blue-primary text-white',
    auto: 'bg-white text-brand-blue-primary ring-brand-blue-primary',
  },
  slate: {
    solid: 'bg-slate-500 text-white',
    auto: 'bg-white text-slate-600 ring-slate-500',
  },
};

export function flagChipClasses(color: string, auto: boolean): string {
  const c = FLAG_CHIP[color as GradebookFlagColor] ?? FLAG_CHIP.slate;
  return auto ? `ring-[1.5px] ring-inset ${c.auto}` : c.solid;
}

export function average(values: readonly (number | null)[]): number | null {
  const v = values.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
