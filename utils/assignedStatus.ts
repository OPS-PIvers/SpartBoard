import type {
  AssignmentAudience,
  AssignmentKind,
  HeldPass,
  PassHold,
  PeriodAccess,
  QuizAssignment,
  QuizAssignmentStatus,
  QuizResponse,
} from '@/types';
import { effectivePeriodState } from '@/utils/periodAccess';
import type { EpochWindow } from '@/utils/periodPlan';

export interface HeldStudent extends HeldPass {
  uid: string;
}

export type SubmittedTimes = ReadonlyMap<string, number | null>;

export const submittedTimes = (
  responses: readonly Pick<
    AssignedResponse,
    'uid' | 'submitted' | 'submittedAt'
  >[]
): SubmittedTimes =>
  new Map(
    responses.flatMap((r) =>
      r.uid && r.submitted ? [[r.uid, r.submittedAt ?? null] as const] : []
    )
  );

export function heldStudents(
  hold: PassHold | null | undefined,
  nowMs: number,
  submitted?: SubmittedTimes
): HeldStudent[] {
  const finished = (uid: string, from: number | null) =>
    !!submitted?.has(uid) &&
    (from == null || (submitted.get(uid) ?? 0) >= from);
  return Object.entries(hold?.students ?? {})
    .filter(([uid, p]) => p.until > nowMs && !finished(uid, p.from))
    .map(([uid, p]) => ({ uid, ...p }))
    .sort((a, b) => (a.from ?? 0) - (b.from ?? 0));
}

export const heldOf = (s: { line: AssignedStatusLine }): HeldStudent[] =>
  s.line.kind === 'students-scheduled' ? s.line.students : [];

export type ClassStatus = 'ready' | 'scheduled' | 'open' | 'paused' | 'closed';

export type AssignedBucket = 'active' | 'done';

export type GradingTrack =
  | 'needs-grading'
  | 'scores-unpublished'
  | 'scores-published'
  | 'no-scores'
  /** Responses not loaded yet: never read as nothing to grade, so the row stays Active. */
  | 'unknown';

type GateFields = Pick<PeriodAccess, 'state' | 'openAt' | 'closeAt'> & {
  closedAt?: number | null;
  openedAt?: number | null;
};

export interface AssignedClassInput {
  key: string;
  label: string;
  access: GateFields | null;
  started: number;
  submitted: number;
  toGrade?: number | null;
  avgPct?: number | null;
  total: number | null;
  bell: EpochWindow | null;
}

export interface AssignedInput {
  id: string;
  kind: AssignmentKind;
  title: string;
  status: QuizAssignmentStatus;
  createdAt: number;
  perClass: boolean;
  classes: readonly AssignedClassInput[];
  closedAt: number | null;
  doneAt: number | null;
  openAt: number | null;
  openedAt?: number | null;
  closeAt: number | null;
  viewOnly: boolean;
  needsGrading: number | null;
  passHold?: PassHold | null;
  submittedAt?: SubmittedTimes;
  publishesScores: boolean;
  scoresPublished: boolean;
  countsKnown?: boolean;
  onPaper?: boolean;
}

export interface AssignedClass {
  key: string;
  label: string;
  status: ClassStatus;
  closedBy: 'teacher' | 'clock' | 'ended' | null;
  closedAt: number | null;
  closesAt: number | null;
  opensAt: number | null;
  inSession: boolean;
  leftOpenSince: number | null;
  openPastBell: boolean;
  bellRangAt: number | null;
  started: number;
  submitted: number;
  total: number | null;
  toGrade: number | null;
  avgPct: number | null;
}

export type AssignedStatusLine =
  | {
      kind: 'open';
      classLabel: string | null;
      submitted: number;
      total: number | null;
      classesToGo: number;
      otherOpen: number;
    }
  | {
      kind: 'paused';
      classLabel: string | null;
      submitted: number;
      total: number | null;
      classesToGo: number;
    }
  | {
      kind: 'scheduled';
      classLabel: string | null;
      opensAt: number;
      classCount: number;
    }
  | {
      kind: 'ready';
      readyCount: number;
      scheduledCount: number;
      closedCount: number;
    }
  | { kind: 'students-scheduled'; students: HeldStudent[] }
  | { kind: 'needs-grading'; count: number }
  | { kind: 'grading-unknown' }
  | { kind: 'scores-unpublished'; submitted: number }
  | { kind: 'view-only'; closed: boolean }
  | { kind: 'done'; scoresPublished: boolean; legacy: boolean };

export type AssignedActionKind =
  | 'open'
  | 'resume'
  | 'monitor'
  | 'grade'
  | 'publish'
  | 'results'
  | 'choose-class';

export interface AssignedMainAction {
  kind: AssignedActionKind;
  classKey: string | null;
  classLabel: string | null;
}

export interface AssignedStatus {
  id: string;
  createdAt: number;
  bucket: AssignedBucket;
  legacyDone: boolean;
  movedToDone: boolean;
  singleLine: boolean;
  classes: AssignedClass[];
  grading: GradingTrack;
  line: AssignedStatusLine;
  action: AssignedMainAction;
  sortKey: { group: number; at: number };
  countsKnown: boolean;
  onPaper?: boolean;
}

function classOf(
  item: AssignedInput,
  cls: AssignedClassInput,
  nowMs: number
): AssignedClass {
  const inSession =
    !!cls.bell && cls.bell.openAt <= nowMs && nowMs < cls.bell.closeAt;
  const base = {
    key: cls.key,
    label: cls.label,
    inSession,
    leftOpenSince: null,
    openPastBell: false,
    bellRangAt: null,
    started: cls.started,
    submitted: cls.submitted,
    total: cls.total,
    toGrade: cls.toGrade ?? null,
    avgPct: cls.avgPct ?? null,
  };
  const gate: GateFields = cls.access ?? {
    state: item.status === 'paused' ? 'paused' : 'open',
    openAt: item.openAt,
    closeAt: item.closeAt,
    openedAt: item.openedAt,
  };
  const closesAt = gate.closeAt ?? null;
  const opensAt = gate.openAt ?? null;
  const markedAt = cls.access
    ? (cls.access.closedAt ??
      (item.status === 'inactive' ? item.closedAt : null))
    : item.closedAt;
  if (item.status === 'inactive')
    return {
      ...base,
      status: 'closed',
      closedBy: markedAt != null ? 'teacher' : 'ended',
      closedAt: markedAt,
      closesAt: null,
      opensAt: null,
    };
  const eff = effectivePeriodState(gate, nowMs);
  const out = (
    status: ClassStatus,
    closedBy: AssignedClass['closedBy'] = null,
    closedAt: number | null = null
  ): AssignedClass => ({
    ...base,
    status,
    closedBy,
    closedAt,
    closesAt: status === 'closed' ? null : closesAt,
    opensAt,
  });
  switch (eff) {
    case 'open':
      if (item.status === 'paused') return out('paused');
      return {
        ...out('open'),
        leftOpenSince: leftOpenSince(item, cls, gate, nowMs),
        openPastBell: openPastBell(item, cls, gate, nowMs),
        bellRangAt: bellRangAt(item, cls, gate, nowMs),
      };
    case 'scheduled':
      return out('scheduled');
    case 'paused':
      return out('paused');
    case 'ended':
      return out('closed', 'clock', closesAt);
    case 'closed':
      if (markedAt != null) return out('closed', 'teacher', markedAt);
      return cls.started > 0 ? out('closed', 'teacher') : out('ready');
  }
}

function leftOpenSince(
  item: AssignedInput,
  cls: AssignedClassInput,
  gate: GateFields,
  nowMs: number
): number | null {
  if (item.viewOnly || gate.closeAt != null) return null;
  const starts = [gate.openedAt, gate.openAt].filter(
    (t): t is number => t != null && t <= nowMs
  );
  const stamped = starts.length > 0;
  const since = stamped ? Math.max(...starts) : item.createdAt;
  const today = new Date(nowMs).setHours(0, 0, 0, 0);
  const bellRang =
    !!cls.bell && cls.bell.closeAt <= nowMs && since < cls.bell.closeAt;
  return (stamped && since < today) || bellRang ? since : null;
}

function openPastBell(
  item: AssignedInput,
  cls: AssignedClassInput,
  gate: GateFields,
  nowMs: number
): boolean {
  if (item.viewOnly || gate.closeAt != null || !cls.bell) return false;
  if (bellRangAt(item, cls, gate, nowMs) != null) return true;
  const starts = [gate.openedAt, gate.openAt].filter(
    (t): t is number => t != null && t <= nowMs
  );
  return (
    starts.length > 0 &&
    Math.max(...starts) < new Date(nowMs).setHours(0, 0, 0, 0)
  );
}

function bellRangAt(
  item: AssignedInput,
  cls: AssignedClassInput,
  gate: GateFields,
  nowMs: number
): number | null {
  if (item.viewOnly || gate.closeAt != null || !cls.bell) return null;
  if (cls.bell.closeAt > nowMs) return null;
  const starts = [gate.openedAt, gate.openAt].filter(
    (t): t is number => t != null && t <= nowMs
  );
  const since = starts.length > 0 ? Math.max(...starts) : item.createdAt;
  return since < cls.bell.closeAt ? cls.bell.closeAt : null;
}

const RANK: Record<ClassStatus, number> = {
  open: 0,
  paused: 1,
  ready: 2,
  scheduled: 2,
  closed: 3,
};
const DONE_GROUP = 4;

const pick = <T extends AssignedClass>(
  classes: readonly T[],
  test: (c: T) => boolean
): T | undefined =>
  classes.find((c) => test(c) && c.inSession) ?? classes.find(test);

export function deriveAssignedStatus(
  item: AssignedInput,
  nowMs: number
): AssignedStatus {
  const classes = item.classes.map((c) => classOf(item, c, nowMs));
  const singleLine = !item.perClass || classes.length <= 1;
  const named = (c: AssignedClass | undefined) =>
    c && !singleLine ? c.label : null;
  const count = (s: ClassStatus) =>
    classes.filter((c) => c.status === s).length;
  const allClosed = classes.every((c) => c.status === 'closed');
  const submitted = classes.reduce((n, c) => n + c.submitted, 0);
  const marked =
    item.closedAt != null ||
    item.classes.some((c) => c.access?.closedAt != null);
  const legacyDone = item.status === 'inactive' && !marked;
  const movedToDone = item.status === 'inactive' && item.doneAt != null;

  const grading: GradingTrack = item.viewOnly
    ? 'no-scores'
    : item.needsGrading == null
      ? 'unknown'
      : item.needsGrading > 0
        ? 'needs-grading'
        : !item.publishesScores || submitted === 0
          ? 'no-scores'
          : item.scoresPublished
            ? 'scores-published'
            : 'scores-unpublished';
  const gradingDone = grading === 'no-scores' || grading === 'scores-published';
  const held: HeldStudent[] =
    allClosed && item.status !== 'inactive'
      ? heldStudents(item.passHold, nowMs, item.submittedAt)
      : [];
  const bucket: AssignedBucket =
    legacyDone || movedToDone || (allClosed && gradingDone && held.length === 0)
      ? 'done'
      : 'active';

  const open = pick(classes, (c) => c.status === 'open');
  const paused = pick(classes, (c) => c.status === 'paused');
  const notClosedBesides = (c: AssignedClass) =>
    classes.filter((o) => o !== c && o.status !== 'closed').length;

  let line: AssignedStatusLine;
  if (item.viewOnly) line = { kind: 'view-only', closed: allClosed };
  else if (open)
    line = {
      kind: 'open',
      classLabel: named(open),
      submitted: open.submitted,
      total: open.total,
      classesToGo: notClosedBesides(open),
      otherOpen: count('open') - 1,
    };
  else if (paused)
    line = {
      kind: 'paused',
      classLabel: named(paused),
      submitted: paused.submitted,
      total: paused.total,
      classesToGo: notClosedBesides(paused),
    };
  else if (!allClosed) {
    const scheduled = classes
      .filter((c) => c.status === 'scheduled')
      .sort((a, b) => (a.opensAt ?? 0) - (b.opensAt ?? 0));
    line =
      count('ready') === 0 && scheduled.length > 0
        ? {
            kind: 'scheduled',
            classLabel: scheduled.length === 1 ? named(scheduled[0]) : null,
            opensAt: scheduled[0].opensAt ?? 0,
            classCount: scheduled.length,
          }
        : {
            kind: 'ready',
            readyCount: count('ready'),
            scheduledCount: scheduled.length,
            closedCount: count('closed'),
          };
  } else if (held.length > 0)
    line = { kind: 'students-scheduled', students: held };
  else if (bucket === 'done')
    line = {
      kind: 'done',
      scoresPublished: grading === 'scores-published',
      legacy: legacyDone,
    };
  else if (grading === 'unknown') line = { kind: 'grading-unknown' };
  else if (grading === 'needs-grading')
    line = { kind: 'needs-grading', count: item.needsGrading ?? 0 };
  else line = { kind: 'scores-unpublished', submitted };

  const act = (
    kind: AssignedActionKind,
    c?: AssignedClass
  ): AssignedMainAction => ({
    kind,
    classKey: c ? c.key : null,
    classLabel: named(c),
  });
  const current = classes.find((c) => c.inSession && c.status !== 'closed');
  let action: AssignedMainAction;
  if (legacyDone || movedToDone) action = act('results');
  else if (current)
    action =
      current.status === 'open'
        ? act('monitor', current)
        : current.status === 'paused'
          ? act('resume', current)
          : act('open', current);
  else if (open) action = act('monitor', open);
  else if (paused)
    action = singleLine ? act('resume', paused) : act('monitor', paused);
  else if (grading === 'needs-grading') action = act('grade');
  else if (allClosed)
    action = act(grading === 'scores-unpublished' ? 'publish' : 'results');
  else {
    const waiting = classes.filter((c) => c.status !== 'closed');
    action =
      waiting.length === 1 ? act('open', waiting[0]) : act('choose-class');
  }

  const lastClosed = Math.max(
    item.createdAt,
    ...classes.map((c) => c.closedAt ?? 0),
    item.closedAt ?? 0,
    item.doneAt ?? 0
  );
  const sortKey =
    bucket === 'done'
      ? { group: DONE_GROUP, at: lastClosed }
      : {
          group: Math.min(
            DONE_GROUP - 1,
            ...classes.map((c) => RANK[c.status])
          ),
          at: item.createdAt,
        };

  return {
    id: item.id,
    createdAt: item.createdAt,
    bucket,
    legacyDone,
    movedToDone,
    singleLine,
    classes,
    grading,
    line,
    action,
    sortKey,
    countsKnown: item.countsKnown ?? true,
    onPaper: !!item.onPaper && !allClosed,
  };
}

export function compareAssigned(a: AssignedStatus, b: AssignedStatus): number {
  return a.sortKey.group - b.sortKey.group || b.sortKey.at - a.sortKey.at;
}

export function responseInClass(
  r: { classId?: string; classPeriod?: string },
  key: string,
  label: string
): boolean {
  return r.classId ? r.classId === key : r.classPeriod === label;
}

export function runStatus(status: string): QuizAssignmentStatus {
  return status === 'active' || status === 'paused' ? status : 'inactive';
}

export interface AssignedResponse {
  uid?: string;
  submittedAt?: number | null;
  classId?: string;
  classPeriod?: string;
  started: boolean;
  submitted: boolean;
  staff?: boolean;
  needsGrade?: boolean;
  scorePct?: number | null;
}

export interface AssignedExtras {
  responses: readonly AssignedResponse[] | null;
  needsGrading: number | null;
  classSizes?: Readonly<Record<string, number>>;
  bellFor?: (access: Pick<PeriodAccess, 'rosterId'>) => EpochWindow | null;
  countsKnown?: boolean;
}

export const STAFF_LABEL = 'Staff';

export interface AssignedRunFields {
  id: string;
  audience?: AssignmentAudience;
  status: string;
  createdAt: number;
  periodAccess?: Record<string, PeriodAccess>;
  closedAt?: number | null;
  doneAt?: number | null;
  openAt?: number | null;
  closeAt?: number | null;
  openedAt?: number | null;
  passHold?: PassHold | null;
  rosterIds?: string[];
  className?: string;
  periodNames?: string[];
}

export interface AssignedKindFields {
  kind: AssignmentKind;
  title: string;
  viewOnly: boolean;
  publishesScores: boolean;
  scoresPublished: boolean;
  onPaper?: boolean;
}

export function buildAssignedInput(
  run: AssignedRunFields,
  fields: AssignedKindFields,
  extras: AssignedExtras
): AssignedInput {
  const responses = extras.responses ?? [];
  const pa = run.periodAccess;
  const perClass = !!pa && Object.keys(pa).length > 0;
  const gradingKnown = responses.some((r) => r.needsGrade !== undefined);
  const tally = (match: (r: AssignedResponse) => boolean) => {
    const mine = responses.filter(match);
    const scored = mine.flatMap((r) =>
      r.submitted && r.scorePct != null ? [r.scorePct] : []
    );
    return {
      started: mine.filter((r) => r.started).length,
      submitted: mine.filter((r) => r.submitted).length,
      toGrade: gradingKnown ? mine.filter((r) => r.needsGrade).length : null,
      avgPct:
        scored.length > 0
          ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length)
          : null,
    };
  };
  const classes: AssignedClassInput[] = perClass
    ? Object.entries(pa)
        .sort(([, a], [, b]) =>
          a.label.localeCompare(b.label, undefined, { numeric: true })
        )
        .map(([key, access]) => ({
          key,
          label: access.label,
          access,
          ...tally((r) => responseInClass(r, key, access.label)),
          total: extras.classSizes?.[key] ?? null,
          bell: extras.bellFor?.({ rosterId: access.rosterId ?? key }) ?? null,
        }))
    : [
        {
          key: '',
          label:
            run.audience === 'staff' || responses.some((r) => r.staff)
              ? STAFF_LABEL
              : run.className?.trim()
                ? run.className
                : (run.periodNames ?? []).join(', '),
          access: null,
          ...tally(() => true),
          total: extras.classSizes?.[''] ?? null,
          bell:
            run.rosterIds?.length === 1
              ? (extras.bellFor?.({ rosterId: run.rosterIds[0] }) ?? null)
              : null,
        },
      ];
  return {
    id: run.id,
    kind: fields.kind,
    title: fields.title,
    status: runStatus(run.status),
    createdAt: run.createdAt,
    perClass,
    classes,
    closedAt: run.closedAt ?? null,
    doneAt: run.doneAt ?? null,
    openAt: run.openAt ?? null,
    closeAt: run.closeAt ?? null,
    openedAt: run.openedAt ?? null,
    passHold: run.passHold ?? null,
    submittedAt: submittedTimes(responses),
    viewOnly: fields.viewOnly,
    needsGrading: extras.responses == null ? null : extras.needsGrading,
    publishesScores: fields.publishesScores,
    scoresPublished: fields.scoresPublished,
    onPaper: fields.onPaper,
    countsKnown: extras.countsKnown ?? extras.responses != null,
  };
}

export const scoresShown = (visibility: string | null | undefined): boolean =>
  !!visibility && visibility !== 'none';

type QuizCounted = Pick<QuizResponse, 'status' | 'classId' | 'classPeriod'> &
  Partial<Pick<QuizResponse, 'studentUid' | 'submittedAt'>>;

export interface QuizAssignedExtras<
  R extends QuizCounted = QuizCounted,
> extends Omit<AssignedExtras, 'responses'> {
  responses: readonly R[] | null;
  gradeOf?: (r: R) => Pick<AssignedResponse, 'needsGrade' | 'scorePct'>;
}

export const quizAssignedResponse = (r: QuizCounted): AssignedResponse => ({
  uid: r.studentUid,
  submittedAt: r.submittedAt,
  classId: r.classId,
  classPeriod: r.classPeriod,
  started: r.status !== 'joined',
  submitted: r.status === 'completed',
});

export function quizAssignedInput<R extends QuizCounted>(
  a: QuizAssignment,
  extras: QuizAssignedExtras<R>
): AssignedInput {
  const viewOnly = a.mode === 'view-only';
  return buildAssignedInput(
    viewOnly && a.status === 'paused' ? { ...a, status: 'active' } : a,
    {
      kind: 'quiz',
      title: a.quizTitle,
      viewOnly,
      publishesScores: !viewOnly,
      scoresPublished: scoresShown(a.scoreVisibility),
      onPaper: !!a.paper,
    },
    {
      ...extras,
      responses:
        extras.responses?.map((r) => {
          const base = quizAssignedResponse(r);
          return base.submitted && extras.gradeOf
            ? { ...base, ...extras.gradeOf(r) }
            : base;
        }) ?? null,
    }
  );
}
