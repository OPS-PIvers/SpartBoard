import { combineDateAndTime, getLocalIsoDate } from '@/utils/localDate';
import type { PeriodAccess } from '@/types';
import {
  BELL_CLOSE_CUSHION_MS,
  type EpochWindow,
  type PeriodPlan,
  type PeriodPlanRow,
  type PeriodRoster,
} from '@/utils/periodPlan';
import type { AssignTargetingValue } from '@/utils/studentTargetRef';
import type { StudentOverride } from '@/types';
import type { WorkKind } from '@/utils/gradebook/gradebookCore';

/** 'bell' follows the class period's bell; otherwise a local 'HH:MM'. */
export type AvailabilityTime = string;

export interface AvailabilityPoint {
  /** Local 'YYYY-MM-DD'. */
  day: string;
  time: AvailabilityTime;
}

export interface AvailabilitySpec {
  opens: AvailabilityPoint;
  closes: AvailabilityPoint;
}

/** The Availability & Due Date section's state; `byRoster` present means "Each class". */
export interface AssignAvailability {
  all: AvailabilitySpec;
  byRoster?: Record<string, AvailabilitySpec>;
  allowLate: boolean;
  /** Study Resource only: no close date, the resource stays available. */
  noEnd?: boolean;
  /** Study Resource only: no open date, students see it as soon as it's assigned. */
  opensNow?: boolean;
  /** Submit work only: opens when assigned; ignored with a window per class. */
  opensOnAssign?: boolean;
  /** Submit work only: no close or due date, open until the teacher ends it; ignored with a window per class or student. */
  closesManually?: boolean;
  /** Manual only: due when the teacher ends it, or at a set time that closes it; absent saves no due date. */
  manualDue?: ManualDue;
  /** "Each student", keyed by student target key; counts only while the host offers the picked students. */
  byStudent?: Record<string, AvailabilitySpec>;
}

/** A picked student the When step can give their own time; the host offers them only when every checked class is narrowed. */
export interface AvailabilityStudent {
  key: string;
  rosterId: string;
  /** "Last, First". */
  name: string;
  /** The roster's standing accommodations, kept under the student's own times. */
  defaultOverride?: StudentOverride;
}

/** True when the value holds a time per student and the host offers students to time. */
export function timesEachStudent(
  availability: Pick<AssignAvailability, 'byStudent'>,
  students: readonly AvailabilityStudent[] | undefined
): boolean {
  return !!availability.byStudent && !!students && students.length > 0;
}

export function specForStudent(
  availability: AssignAvailability,
  key: string
): AvailabilitySpec {
  return availability.byStudent?.[key] ?? availability.all;
}

export type ManualDue =
  /** `time` is the last Date & time pick, so switching back to a date keeps it. */
  | { kind: 'ended'; time?: string }
  | { kind: 'date'; day: string; time: string };

/** A saved Manual due date back as a date and time. */
export function manualDueFromMs(ms: number): ManualDue {
  const d = new Date(ms);
  return { kind: 'date', day: getLocalIsoDate(d), time: localTime(d) };
}

/** A Manual due date as epoch ms; null when it's due whenever the teacher ends it. */
export function manualDueAt(due: ManualDue | undefined): number | null {
  return due?.kind === 'date' ? combineDateAndTime(due.day, due.time) : null;
}

/** True when a Scheduled window for submit work stays open until the teacher ends it. */
export function closesWhenEnded(
  availability: Pick<AssignAvailability, 'closesManually' | 'byRoster'>,
  rosterCount: number,
  workKind?: WorkKind
): boolean {
  return (
    workKind !== 'resource' &&
    !!availability.closesManually &&
    !(rosterCount > 1 && availability.byRoster)
  );
}

/** The kind's default, and whether the teacher may change it. */
export interface WorkKindSetting {
  default: WorkKind;
  locked?: boolean;
}

/** The kind the assignment will save as; undefined when the setting is off. */
export function chosenWorkKind(
  value: Pick<AssignTargetingValue, 'workKind'>,
  setting: WorkKindSetting | undefined
): WorkKind | undefined {
  if (!setting) return undefined;
  return setting.locked ? setting.default : (value.workKind ?? setting.default);
}

export type BellWindowFn = (
  roster: PeriodRoster,
  date: Date
) => EpochWindow | null;

const pad = (n: number): string => String(n).padStart(2, '0');

const localTime = (d: Date): string =>
  `${pad(d.getHours())}:${pad(d.getMinutes())}`;

const dayDate = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
};

/** Today, start to end of class when bells are known and no checked class has ended, else now to 11:59 PM. */
export function defaultAvailability(
  now: Date,
  bellAvailable: boolean,
  workKind?: WorkKind,
  bells?: { rosters: readonly PeriodRoster[]; bellWindow?: BellWindowFn }
): AssignAvailability {
  const day = getLocalIsoDate(now);
  const rounded = new Date(now);
  rounded.setMinutes(Math.floor(now.getMinutes() / 5) * 5, 0, 0);
  const bellOver = (bells?.rosters ?? []).some((roster) => {
    const bell = bells?.bellWindow?.(roster, dayDate(day));
    return !!bell && bell.closeAt <= now.getTime();
  });
  return {
    ...(workKind === 'resource' ? { noEnd: true } : {}),
    all:
      bellAvailable && !bellOver
        ? { opens: { day, time: 'bell' }, closes: { day, time: 'bell' } }
        : {
            opens: { day, time: localTime(rounded) },
            closes: { day, time: '23:59' },
          },
    allowLate: false,
  };
}

/** One point as epoch ms; a bell the roster can't resolve that day falls back to the whole day. */
export function resolvePoint(
  point: AvailabilityPoint,
  side: 'opens' | 'closes',
  roster: PeriodRoster | null,
  bellWindow: BellWindowFn | undefined
): number | null {
  if (point.time !== 'bell') return combineDateAndTime(point.day, point.time);
  const bell =
    roster && bellWindow ? bellWindow(roster, dayDate(point.day)) : null;
  if (bell) return side === 'opens' ? bell.openAt : bell.closeAt;
  return combineDateAndTime(point.day, side === 'opens' ? '00:00' : '23:59');
}

export interface ResolvedAvailability {
  openAt?: number;
  /** Absent when late work is allowed: the window never shuts. */
  closeAt?: number;
  /** Latest close across the classes. */
  dueAt?: number;
  /** Each class's close, when there is more than one class. */
  dueAtByRosterId?: Record<string, number>;
  periodPlan?: PeriodPlan;
  /** "Each student": every picked student's own window, by target key. */
  studentWindows?: Record<string, { openAt: number; closeAt: number }>;
}

export function specForRoster(
  availability: AssignAvailability,
  rosterId: string
): AvailabilitySpec {
  return availability.byRoster?.[rosterId] ?? availability.all;
}

/** True when the spec closes at or before it opens for any of the classes (or with none checked). */
export function closesBeforeOpens(
  spec: AvailabilitySpec,
  rosters: readonly PeriodRoster[],
  bellWindow: BellWindowFn | undefined
): boolean {
  return (rosters.length > 0 ? rosters : [null]).some((roster) => {
    const open = resolvePoint(spec.opens, 'opens', roster, bellWindow);
    const close = resolvePoint(spec.closes, 'closes', roster, bellWindow);
    return open != null && close != null && close <= open;
  });
}

/** The spec with its open moved to this minute, for a window that opens now. */
export function opensFromNow(
  spec: AvailabilitySpec,
  now: Date = new Date()
): AvailabilitySpec {
  return {
    ...spec,
    opens: { day: getLocalIsoDate(now), time: localTime(now) },
  };
}

/** True when the targeting's window closes at or before it opens for any checked class; Assign stays off until it's fixed. */
export function availabilityBackwards(
  value: Pick<AssignTargetingValue, 'availability' | 'workKind'>,
  rosters: readonly PeriodRoster[],
  bellWindow: BellWindowFn | undefined,
  students?: readonly AvailabilityStudent[]
): boolean {
  const availability = value.availability;
  if (!availability) return false;
  const resource = value.workKind === 'resource';
  if (!resource && timesEachStudent(availability, students))
    return (students ?? []).some((s) => {
      const roster = rosters.find((r) => r.id === s.rosterId);
      const spec = specForStudent(availability, s.key);
      // A student with no time that resolves would never get in, so Assign waits.
      if (!roster) return true;
      const open = resolvePoint(spec.opens, 'opens', roster, bellWindow);
      const close = resolvePoint(spec.closes, 'closes', roster, bellWindow);
      return (
        open == null ||
        close == null ||
        !Number.isFinite(open) ||
        !Number.isFinite(close) ||
        close <= open
      );
    });
  if (resource && availability.noEnd) return false;
  if (closesWhenEnded(availability, rosters.length, value.workKind))
    return false;
  const perClass = rosters.length > 1 && !!availability.byRoster;
  const opensNow = resource
    ? availability.opensNow
    : availability.opensOnAssign && !perClass;
  const spec = (s: AvailabilitySpec): AvailabilitySpec =>
    opensNow ? opensFromNow(s) : s;
  return perClass
    ? rosters.some((r) =>
        closesBeforeOpens(
          spec(specForRoster(availability, r.id)),
          [r],
          bellWindow
        )
      )
    : closesBeforeOpens(spec(availability.all), rosters, bellWindow);
}

/** True when the spec has already closed for any of the classes. */
export function closesInPast(
  spec: AvailabilitySpec,
  rosters: readonly PeriodRoster[],
  bellWindow: BellWindowFn | undefined,
  now: number
): boolean {
  return (rosters.length > 0 ? rosters : [null]).some((roster) => {
    const close = resolvePoint(spec.closes, 'closes', roster, bellWindow);
    return close != null && close <= now;
  });
}

/** Epoch windows for the selected classes; with none selected, bells fall back to the whole day. */
export function resolveAvailability(
  availability: AssignAvailability,
  rosters: readonly PeriodRoster[],
  bellWindow: BellWindowFn | undefined,
  workKind?: WorkKind,
  /** When a window that opens now opens. */
  now: Date = new Date(),
  students?: readonly AvailabilityStudent[]
): ResolvedAvailability {
  if (workKind !== 'resource' && timesEachStudent(availability, students))
    return resolveStudentTimes(
      availability,
      rosters,
      bellWindow,
      students ?? [],
      workKind
    );
  const resource = workKind === 'resource';
  const noEnd = resource && !!availability.noEnd;
  // "Each class" only applies while two or more classes are checked, as the section shows it.
  const eachClass = rosters.length > 1;
  const opensNow = resource
    ? !!availability.opensNow
    : !!availability.opensOnAssign && !(eachClass && availability.byRoster);
  // Open until the teacher ends it: no close and no due date.
  const endedByTeacher = closesWhenEnded(
    availability,
    rosters.length,
    workKind
  );
  // A resource has no due date and no late work; its close is where it leaves the student view.
  const keepsOpen = resource ? noEnd : endedByTeacher || availability.allowLate;
  // A resource keeps no due date to mark the cushion by, so it closes on the bell.
  const cushioned: BellWindowFn | undefined =
    bellWindow && !resource
      ? (roster, date) => {
          const bell = bellWindow(roster, date);
          return (
            bell && { ...bell, closeAt: bell.closeAt + BELL_CLOSE_CUSHION_MS }
          );
        }
      : bellWindow;
  const windows = (rosters.length > 0 ? rosters : [null]).map((roster) => {
    const spec =
      roster && eachClass
        ? specForRoster(availability, roster.id)
        : availability.all;
    return {
      roster,
      openAt: opensNow
        ? now.getTime()
        : resolvePoint(spec.opens, 'opens', roster, bellWindow),
      dueAt: resolvePoint(spec.closes, 'closes', roster, bellWindow),
      closeAt: resolvePoint(spec.closes, 'closes', roster, cushioned),
    };
  });
  const opens = windows.flatMap((w) => (w.openAt == null ? [] : [w.openAt]));
  const closes = windows.flatMap((w) => (w.closeAt == null ? [] : [w.closeAt]));
  const latestClose = closes.length > 0 ? Math.max(...closes) : undefined;
  const dues = windows.flatMap((w) => (w.dueAt == null ? [] : [w.dueAt]));
  const latestDue = dues.length > 0 ? Math.max(...dues) : undefined;
  const noDue = resource || endedByTeacher;
  const out: ResolvedAvailability = {
    openAt: opens.length > 0 ? Math.min(...opens) : undefined,
    closeAt: keepsOpen ? undefined : latestClose,
    dueAt: noDue ? undefined : latestDue,
  };
  if (rosters.length > 1) {
    const rows: Record<string, PeriodPlanRow> = {};
    const dueAtByRosterId: Record<string, number> = {};
    for (const w of windows) {
      if (!w.roster) continue;
      rows[w.roster.id] = {
        source: 'custom',
        openAt: w.openAt ?? undefined,
        closeAt: keepsOpen ? undefined : (w.closeAt ?? undefined),
      };
      if (!noDue && w.dueAt != null) dueAtByRosterId[w.roster.id] = w.dueAt;
    }
    out.periodPlan = {
      mode: 'assignment',
      rows,
      ...(availability.byRoster ? { eachClass: true } : {}),
    };
    if (!noDue) out.dueAtByRosterId = dueAtByRosterId;
  }
  return out;
}

/** "Each student": the session spans every student's window and each student keeps their own. */
function resolveStudentTimes(
  availability: AssignAvailability,
  rosters: readonly PeriodRoster[],
  bellWindow: BellWindowFn | undefined,
  students: readonly AvailabilityStudent[],
  workKind?: WorkKind
): ResolvedAvailability {
  const resource = workKind === 'resource';
  const cushioned: BellWindowFn | undefined =
    bellWindow && !resource
      ? (roster, date) => {
          const bell = bellWindow(roster, date);
          return (
            bell && { ...bell, closeAt: bell.closeAt + BELL_CLOSE_CUSHION_MS }
          );
        }
      : bellWindow;
  const studentWindows: NonNullable<ResolvedAvailability['studentWindows']> =
    {};
  const dueAtByRosterId: Record<string, number> = {};
  const rows: Record<string, PeriodPlanRow> = {};
  for (const student of students) {
    const roster = rosters.find((r) => r.id === student.rosterId) ?? null;
    if (!roster) continue;
    const spec = specForStudent(availability, student.key);
    const openAt = resolvePoint(spec.opens, 'opens', roster, bellWindow);
    const closeAt = resolvePoint(spec.closes, 'closes', roster, cushioned);
    const dueAt = resolvePoint(spec.closes, 'closes', roster, bellWindow);
    if (openAt == null || closeAt == null) continue;
    studentWindows[student.key] = { openAt, closeAt };
    const row = rows[roster.id];
    rows[roster.id] = {
      source: 'custom',
      openAt: Math.min(row?.openAt ?? openAt, openAt),
      closeAt: Math.max(row?.closeAt ?? closeAt, closeAt),
    };
    if (dueAt != null && !resource)
      dueAtByRosterId[roster.id] = Math.max(
        dueAtByRosterId[roster.id] ?? dueAt,
        dueAt
      );
  }
  const windows = Object.values(studentWindows);
  const dues = Object.values(dueAtByRosterId);
  return {
    openAt:
      windows.length > 0
        ? Math.min(...windows.map((w) => w.openAt))
        : undefined,
    closeAt:
      windows.length > 0
        ? Math.max(...windows.map((w) => w.closeAt))
        : undefined,
    dueAt: resource || dues.length === 0 ? undefined : Math.max(...dues),
    ...(rosters.length > 1 && !resource ? { dueAtByRosterId } : {}),
    periodPlan: { mode: 'assignment', rows, studentTimes: true },
    studentWindows,
  };
}

/** Each student's own window on their override, the same Opens and Closes Modifications sets; standing accommodations stay. */
function withStudentWindows(
  overridesByKey: AssignTargetingValue['overridesByKey'],
  windows: ResolvedAvailability['studentWindows'],
  students: readonly AvailabilityStudent[] | undefined
): AssignTargetingValue['overridesByKey'] {
  if (!windows) return overridesByKey;
  const out = { ...overridesByKey };
  for (const [key, window] of Object.entries(windows)) {
    const standing = students?.find((s) => s.key === key)?.defaultOverride;
    out[key] = { ...(out[key] ?? standing ?? {}), ...window };
  }
  return out;
}

/** The targeting value a host saves: windows, due date and period plan resolved, the section state dropped. */
export function applyAvailability(
  value: AssignTargetingValue,
  {
    enabled,
    rosters,
    bellWindow,
    workKind: workKindSetting,
    now = new Date(),
    students,
  }: {
    /** False leaves the value untouched, e.g. a view-only link. */
    enabled: boolean;
    /** The checked classes. */
    rosters: readonly PeriodRoster[];
    bellWindow: BellWindowFn | undefined;
    /** The host's work kind setting; absent saves no work kind. */
    workKind?: WorkKindSetting;
    now?: Date;
    /** The picked students the When step offers a time each. */
    students?: readonly AvailabilityStudent[];
  }
): {
  targeting: AssignTargetingValue;
  dueAtByRosterId?: Record<string, number>;
} {
  const { availability, workKind: _chosen, ...rest } = value;
  if (!enabled) return { targeting: rest };
  const workKind = chosenWorkKind(value, workKindSetting);
  const resolved = resolveAvailability(
    availability ??
      defaultAvailability(now, !!bellWindow, workKind, { rosters, bellWindow }),
    rosters,
    bellWindow,
    workKind,
    now,
    students
  );
  return {
    targeting: {
      ...rest,
      overridesByKey: withStudentWindows(
        rest.overridesByKey,
        resolved.studentWindows,
        students
      ),
      ...(workKind ? { workKind } : {}),
      openAt: resolved.openAt,
      closeAt: resolved.closeAt,
      dueAt: resolved.dueAt,
      periodPlan: resolved.periodPlan,
    },
    dueAtByRosterId: resolved.dueAtByRosterId,
  };
}

const pointAt = (ms: number): AvailabilityPoint => {
  const d = new Date(ms);
  return { day: getLocalIsoDate(d), time: localTime(d) };
};

/** The section's state for a saved assignment, every point a set time; per-class closes come from its per-class due dates. */
export function availabilityFromStored(
  stored: {
    openAt?: number | null;
    closeAt?: number | null;
    dueAt?: number | null;
    dueAtByRosterId?: Record<string, number>;
    createdAt: number;
    /** Per-class windows of an assignment-mode session, by period key. */
    periodAccess?: Record<string, PeriodAccess>;
  },
  rosterIds: readonly string[]
): AssignAvailability {
  const rows = rowsByRosterId(stored.periodAccess);
  const rowOpens = Object.values(rows).flatMap((r) =>
    r.openAt == null ? [] : [r.openAt]
  );
  const opens = pointAt(
    stored.openAt ??
      (rowOpens.length > 0 ? Math.min(...rowOpens) : stored.createdAt)
  );
  // Class rows that all close together stand in for the shared close they replace.
  const rowCloses = new Set(
    Object.values(stored.periodAccess ?? {}).map((r) => r.closeAt ?? null)
  );
  const storedClose =
    stored.closeAt ??
    (rowCloses.size === 1 ? ([...rowCloses][0] ?? null) : null);
  // A close one cushion past the due time is the class bell, so show the bell.
  const cushioned =
    storedClose != null &&
    stored.dueAt != null &&
    storedClose - stored.dueAt === BELL_CLOSE_CUSHION_MS;
  const closeMs = cushioned ? stored.dueAt : (storedClose ?? stored.dueAt);
  const closes =
    closeMs != null ? pointAt(closeMs) : { day: opens.day, time: '23:59' };
  const perClass = stored.dueAtByRosterId ?? {};
  const differs = (id: string) =>
    perClass[id] != null ||
    (rows[id] != null && (rows[id].openAt != null || rows[id].closeAt != null));
  const eachClass = rosterIds.filter(differs).length > 1;
  const specFor = (id: string): AvailabilitySpec => {
    const row = rows[id];
    const close = perClass[id] ?? row?.closeAt;
    return {
      opens: row?.openAt != null ? pointAt(row.openAt) : opens,
      closes: close != null ? pointAt(close) : closes,
    };
  };
  return {
    all: { opens, closes },
    ...(eachClass
      ? {
          byRoster: Object.fromEntries(
            rosterIds.map((id) => [id, specFor(id)])
          ),
        }
      : {}),
    // A class row that closes means late work is off, even when the classes close at different times.
    allowLate:
      storedClose == null &&
      stored.dueAt != null &&
      Object.values(stored.periodAccess ?? {}).every((r) => r.closeAt == null),
  };
}

/** Like availabilityFromStored, but a study resource that nothing closes reads as Manually ended instead of a made-up 11:59 PM. */
export function storedResourceAvailability(
  stored: Parameters<typeof availabilityFromStored>[0],
  rosterIds: readonly string[],
  workKind: WorkKind | undefined
): AssignAvailability {
  const value = availabilityFromStored(stored, rosterIds);
  const rows = Object.values(stored.periodAccess ?? {});
  const openEnded =
    workKind === 'resource' &&
    stored.closeAt == null &&
    stored.dueAt == null &&
    rows.every((row) => row.closeAt == null);
  if (!openEnded) return value;
  const rowOpens = new Set(rows.map((row) => row.openAt ?? null));
  const { byRoster, ...rest } = value;
  // Classes that only differ by a close the resource never had share one Opens.
  return rowOpens.size <= 1 || !byRoster
    ? { ...rest, noEnd: true }
    : { ...rest, byRoster, noEnd: true };
}

/** Like storedResourceAvailability, but submit work that nothing closes or makes due reads as closing when ended. */
export function storedWhenAvailability(
  stored: Parameters<typeof availabilityFromStored>[0],
  rosterIds: readonly string[],
  workKind: WorkKind | undefined
): AssignAvailability {
  const value = storedResourceAvailability(stored, rosterIds, workKind);
  if (workKind === 'resource') return value;
  const rows = Object.values(stored.periodAccess ?? {});
  const openEnded =
    stored.closeAt == null &&
    stored.dueAt == null &&
    Object.keys(stored.dueAtByRosterId ?? {}).length === 0 &&
    rows.every((row) => row.closeAt == null);
  if (!openEnded) return value;
  const rowOpens = new Set(rows.map((row) => row.openAt ?? null));
  const { byRoster, ...rest } = value;
  // Classes that only differ by a close the work never had share one Opens.
  return rowOpens.size <= 1 || !byRoster
    ? { ...rest, closesManually: true }
    : { ...rest, byRoster, closesManually: true };
}

const rowsByRosterId = (
  periodAccess: Record<string, PeriodAccess> | undefined
): Record<string, PeriodAccess> =>
  Object.fromEntries(
    Object.values(periodAccess ?? {}).flatMap((row) =>
      row.rosterId ? [[row.rosterId, row]] : []
    )
  );

/** Changed window fields per `periodAccess` row key. */
export type PeriodAccessWindowEdits = Record<
  string,
  { openAt?: number | null; closeAt?: number | null }
>;

/** A new close one cushion past its class bell when the stored close was one cushion past the one it replaces. */
export function keepCushion(
  next: number,
  stored: number | null | undefined,
  was: number | null | undefined
): number {
  return stored != null && was != null && stored - was === BELL_CLOSE_CUSHION_MS
    ? next + BELL_CLOSE_CUSHION_MS
    : next;
}

/** Window edits for each class row whose window the edit changed. */
export function periodAccessWindowEdits(
  periodAccess: Record<string, PeriodAccess>,
  before: ResolvedAvailability,
  after: ResolvedAvailability
): PeriodAccessWindowEdits {
  const out: PeriodAccessWindowEdits = {};
  for (const [key, row] of Object.entries(periodAccess)) {
    if (!row.rosterId) continue;
    const prev = before.periodPlan?.rows?.[row.rosterId];
    const next = after.periodPlan?.rows?.[row.rosterId];
    if (!next) continue;
    const edit: PeriodAccessWindowEdits[string] = {};
    if (prev?.openAt !== next.openAt) edit.openAt = next.openAt ?? null;
    if (prev?.closeAt !== next.closeAt)
      edit.closeAt =
        next.closeAt == null
          ? null
          : keepCushion(next.closeAt, row.closeAt, prev?.closeAt);
    if (Object.keys(edit).length > 0) out[key] = edit;
  }
  return out;
}

export interface WindowEdit {
  openAt?: number | null;
  closeAt?: number | null;
  dueAt?: number | null;
  /** Present with undefined to clear the per-class dates. */
  dueAtByRosterId?: Record<string, number>;
}

/** Only the stored fields an edit actually changed, so an untouched section writes nothing. */
export function changedWindow(
  before: ResolvedAvailability,
  after: ResolvedAvailability
): WindowEdit {
  const out: WindowEdit = {};
  if (before.openAt !== after.openAt) out.openAt = after.openAt ?? null;
  if (before.closeAt !== after.closeAt) out.closeAt = after.closeAt ?? null;
  if (before.dueAt !== after.dueAt) out.dueAt = after.dueAt ?? null;
  if (
    JSON.stringify(before.dueAtByRosterId ?? null) !==
    JSON.stringify(after.dueAtByRosterId ?? null)
  )
    out.dueAtByRosterId = after.dueAtByRosterId;
  return out;
}

/** An edit of a saved assignment: only the window fields the section changed, the section state dropped. */
export function applyWindowEdit(
  value: AssignTargetingValue,
  stored: Parameters<typeof availabilityFromStored>[0],
  withDue: boolean,
  /** 'resource' keeps a close the teacher left as Manually ended unwritten. */
  workKind?: WorkKind
): AssignTargetingValue {
  const { availability, ...rest } = value;
  if (!availability) return rest;
  const before = resolveAvailability(
    storedResourceAvailability(stored, [], workKind),
    [],
    undefined,
    workKind
  );
  const edit = changedWindow(
    before,
    resolveAvailability(availability, [], undefined, workKind)
  );
  // Class rows gate a per-class session; a shared close on top would add a second gate.
  const rowGated =
    stored.closeAt == null &&
    Object.values(stored.periodAccess ?? {}).some((r) => r.closeAt != null);
  return {
    ...rest,
    ...('openAt' in edit ? { openAt: edit.openAt ?? undefined } : {}),
    ...('closeAt' in edit && !rowGated
      ? { closeAt: edit.closeAt ?? undefined }
      : {}),
    ...(withDue && 'dueAt' in edit ? { dueAt: edit.dueAt ?? undefined } : {}),
  };
}

/** The assign stepper's When choice: Manual starts paused, Scheduled follows the dates. */
export type AssignWhenMode = 'manual' | 'scheduled';

/** The stepper's saved targeting: Manual closes every class with no window or due date, Scheduled resolves the dates. */
export function applyWhen(
  value: AssignTargetingValue,
  {
    mode,
    manualAvailable,
    rosters,
    bellWindow,
    workKind: workKindSetting,
    now = new Date(),
    students,
  }: {
    mode: AssignWhenMode;
    /** The surface offers Manual; staff and edit flows that can't start a class pass false. */
    manualAvailable: boolean;
    rosters: readonly PeriodRoster[];
    bellWindow: BellWindowFn | undefined;
    workKind?: WorkKindSetting;
    now?: Date;
    /** The picked students the When step offers a time each. */
    students?: readonly AvailabilityStudent[];
  }
): {
  targeting: AssignTargetingValue;
  dueAtByRosterId?: Record<string, number>;
} {
  const workKind = chosenWorkKind(value, workKindSetting);
  const manual =
    mode === 'manual' && workKind !== 'resource' && manualAvailable;
  if (manual) {
    const {
      availability: _availability,
      workKind: _chosen,
      openAt: _openAt,
      closeAt: _closeAt,
      dueAt: _dueAt,
      ...rest
    } = value;
    const dueAt = manualDueAt(value.availability?.manualDue);
    return {
      targeting: {
        ...rest,
        ...(workKind ? { workKind } : {}),
        // Late work allowed keeps the class open past the due, as a Scheduled close does.
        ...(dueAt == null
          ? {}
          : value.availability?.allowLate
            ? { dueAt }
            : { closeAt: dueAt, dueAt }),
        periodPlan: { mode: 'assessment' },
      },
    };
  }
  return applyAvailability(value, {
    enabled: true,
    rosters,
    bellWindow,
    workKind: workKindSetting,
    now,
    students,
  });
}
