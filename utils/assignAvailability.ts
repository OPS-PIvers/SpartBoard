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
import type { WorkKind } from '@/functions/src/shared/gradebookCore';

export type AvailabilityTime = string;

export interface AvailabilityPoint {
  day: string;
  time: AvailabilityTime;
}

export interface AvailabilitySpec {
  opens: AvailabilityPoint;
  closes: AvailabilityPoint;
}

export interface AssignAvailability {
  all: AvailabilitySpec;
  byRoster?: Record<string, AvailabilitySpec>;
  allowLate: boolean;
  noEnd?: boolean;
  opensNow?: boolean;
  opensOnAssign?: boolean;
  closesManually?: boolean;
  manualDue?: ManualDue;
  defaultClose?: AvailabilityPoint;
  byStudent?: Record<string, AvailabilitySpec>;
}

export interface AvailabilityStudent {
  key: string;
  rosterId: string;
  name: string;
  defaultOverride?: StudentOverride;
}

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
  | { kind: 'ended'; time?: string }
  | { kind: 'date'; day: string; time: string };

export function manualDueFromMs(ms: number): ManualDue {
  const d = new Date(ms);
  return { kind: 'date', day: getLocalIsoDate(d), time: localTime(d) };
}

export function manualDueAt(due: ManualDue | undefined): number | null {
  return due?.kind === 'date' ? combineDateAndTime(due.day, due.time) : null;
}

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

export interface WorkKindSetting {
  default: WorkKind;
  locked?: boolean;
}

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
    ...(bellAvailable && !bellOver
      ? {}
      : { defaultClose: { day, time: '23:59' } }),
  };
}

export function rollDefaultClose(
  availability: AssignAvailability,
  now: Date
): AssignAvailability {
  const seeded = availability.defaultClose;
  if (!seeded || seeded.time === 'bell') return availability;
  const matches = (spec: AvailabilitySpec): boolean =>
    spec.closes.day === seeded.day && spec.closes.time === seeded.time;
  const closeAt = combineDateAndTime(seeded.day, seeded.time);
  if (closeAt == null || closeAt > now.getTime()) return availability;
  const today = getLocalIsoDate(now);
  const todayAt = combineDateAndTime(today, seeded.time);
  const rolled: AvailabilityPoint = {
    day:
      todayAt != null && todayAt > now.getTime()
        ? today
        : getLocalIsoDate(
            new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
          ),
    time: seeded.time,
  };
  const anyMatch =
    matches(availability.all) ||
    Object.values(availability.byRoster ?? {}).some(matches);
  if (!anyMatch) return availability;
  const move = (spec: AvailabilitySpec): AvailabilitySpec =>
    matches(spec) ? { ...spec, closes: rolled } : spec;
  const byRoster = availability.byRoster
    ? Object.fromEntries(
        Object.entries(availability.byRoster).map(([id, spec]) => [
          id,
          move(spec),
        ])
      )
    : undefined;
  return {
    ...availability,
    defaultClose: rolled,
    all: move(availability.all),
    ...(byRoster ? { byRoster } : {}),
  };
}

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
  closeAt?: number;
  dueAt?: number;
  dueAtByRosterId?: Record<string, number>;
  periodPlan?: PeriodPlan;
  studentWindows?: Record<string, { openAt: number; closeAt: number }>;
}

export function specForRoster(
  availability: AssignAvailability,
  rosterId: string
): AvailabilitySpec {
  return availability.byRoster?.[rosterId] ?? availability.all;
}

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

export function opensFromNow(
  spec: AvailabilitySpec,
  now: Date = new Date()
): AvailabilitySpec {
  return {
    ...spec,
    opens: { day: getLocalIsoDate(now), time: localTime(now) },
  };
}

export function availabilityBackwards(
  value: Pick<AssignTargetingValue, 'availability' | 'workKind'>,
  rosters: readonly PeriodRoster[],
  bellWindow: BellWindowFn | undefined,
  students?: readonly AvailabilityStudent[],
  now: Date = new Date()
): boolean {
  const availability = value.availability
    ? rollDefaultClose(value.availability, now)
    : undefined;
  if (!availability) return false;
  const resource = value.workKind === 'resource';
  if (!resource && timesEachStudent(availability, students))
    return (students ?? []).some((s) => {
      const roster = rosters.find((r) => r.id === s.rosterId);
      const spec = specForStudent(availability, s.key);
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
    opensNow ? opensFromNow(s, now) : s;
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

export function resolveAvailability(
  stored: AssignAvailability,
  rosters: readonly PeriodRoster[],
  bellWindow: BellWindowFn | undefined,
  workKind?: WorkKind,
  now: Date = new Date(),
  students?: readonly AvailabilityStudent[]
): ResolvedAvailability {
  const availability = rollDefaultClose(stored, now);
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
  const eachClass = rosters.length > 1;
  const opensNow = resource
    ? !!availability.opensNow
    : !!availability.opensOnAssign && !(eachClass && availability.byRoster);
  const endedByTeacher = closesWhenEnded(
    availability,
    rosters.length,
    workKind
  );
  const keepsOpen = resource ? noEnd : endedByTeacher || availability.allowLate;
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
    enabled: boolean;
    rosters: readonly PeriodRoster[];
    bellWindow: BellWindowFn | undefined;
    workKind?: WorkKindSetting;
    now?: Date;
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

export function availabilityFromStored(
  stored: {
    openAt?: number | null;
    closeAt?: number | null;
    dueAt?: number | null;
    dueAtByRosterId?: Record<string, number>;
    createdAt: number;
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
  const rowCloses = new Set(
    Object.values(stored.periodAccess ?? {}).map((r) => r.closeAt ?? null)
  );
  const storedClose =
    stored.closeAt ??
    (rowCloses.size === 1 ? ([...rowCloses][0] ?? null) : null);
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
    allowLate:
      storedClose == null &&
      stored.dueAt != null &&
      Object.values(stored.periodAccess ?? {}).every((r) => r.closeAt == null),
  };
}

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
  return rowOpens.size <= 1 || !byRoster
    ? { ...rest, noEnd: true }
    : { ...rest, byRoster, noEnd: true };
}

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

export type PeriodAccessWindowEdits = Record<
  string,
  { openAt?: number | null; closeAt?: number | null }
>;

export function keepCushion(
  next: number,
  stored: number | null | undefined,
  was: number | null | undefined
): number {
  return stored != null && was != null && stored - was === BELL_CLOSE_CUSHION_MS
    ? next + BELL_CLOSE_CUSHION_MS
    : next;
}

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
  dueAtByRosterId?: Record<string, number>;
}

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

type StoredWindow = Parameters<typeof availabilityFromStored>[0];

const minuteOf = (ms: number): number => Math.floor(ms / 60_000);

export function movedTimes(
  times: Readonly<Record<string, number>>,
  was: number | null | undefined,
  next: number | null,
  shown: 'first' | 'last' = 'last'
): Record<string, number | null> {
  const entries = Object.entries(times);
  const shared = entries.filter(
    ([, at]) =>
      was != null &&
      (minuteOf(at) === minuteOf(was) || at - was === BELL_CLOSE_CUSHION_MS)
  );
  const [only] = shared;
  const eachHasItsOwn =
    shared.length === 0 ||
    (shared.length === 1 &&
      entries.every(([, at]) =>
        shown === 'last' ? at <= only[1] : at >= only[1]
      ));
  return Object.fromEntries(
    (eachHasItsOwn ? entries : shared).map(([key, at]) => [
      key,
      next == null ? null : keepCushion(next, at, was),
    ])
  );
}

function editedWindow(
  availability: AssignAvailability,
  stored: StoredWindow,
  workKind: WorkKind | undefined
): { before: ResolvedAvailability; edit: WindowEdit } {
  const before = resolveAvailability(
    storedWhenAvailability(stored, [], workKind),
    [],
    undefined,
    workKind
  );
  return {
    before,
    edit: changedWindow(
      before,
      resolveAvailability(availability, [], undefined, workKind)
    ),
  };
}

const rowTimes = (
  stored: StoredWindow,
  field: 'openAt' | 'closeAt'
): Record<string, number> =>
  Object.fromEntries(
    Object.entries(stored.periodAccess ?? {}).flatMap(([key, row]) => {
      const at = row[field];
      return at == null ? [] : [[key, at]];
    })
  );

export function windowRowEdits(
  value: AssignTargetingValue,
  stored: StoredWindow,
  workKind?: WorkKind
): PeriodAccessWindowEdits {
  if (!value.availability) return {};
  const { before, edit } = editedWindow(value.availability, stored, workKind);
  const out: PeriodAccessWindowEdits = {};
  for (const field of ['openAt', 'closeAt'] as const) {
    if (!(field in edit)) continue;
    const moved = movedTimes(
      rowTimes(stored, field),
      before[field],
      edit[field] ?? null,
      field === 'openAt' ? 'first' : 'last'
    );
    for (const [key, at] of Object.entries(moved))
      out[key] = { ...out[key], [field]: at };
  }
  return out;
}

export function applyWindowEdit(
  value: AssignTargetingValue,
  stored: StoredWindow,
  withDue: boolean,
  workKind?: WorkKind
): AssignTargetingValue {
  const { availability, ...rest } = value;
  if (!availability) return rest;
  const { edit } = editedWindow(availability, stored, workKind);
  const rows = windowRowEdits(value, stored, workKind);
  const runTime = (field: 'openAt' | 'closeAt'): Partial<typeof rest> => {
    if (!(field in edit)) return {};
    const times = rowTimes(stored, field);
    if (stored[field] == null && Object.keys(times).length > 0) return {};
    const next = edit[field];
    if (next == null) return { [field]: undefined };
    const kept = Object.entries(times).map(
      ([key, at]) => rows[key]?.[field] ?? at
    );
    return {
      [field]:
        field === 'openAt' ? Math.min(next, ...kept) : Math.max(next, ...kept),
    };
  };
  return {
    ...rest,
    ...runTime('openAt'),
    ...runTime('closeAt'),
    ...(withDue && 'dueAt' in edit ? { dueAt: edit.dueAt ?? undefined } : {}),
  };
}

export type AssignWhenMode = 'manual' | 'scheduled';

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
    manualAvailable: boolean;
    rosters: readonly PeriodRoster[];
    bellWindow: BellWindowFn | undefined;
    workKind?: WorkKindSetting;
    now?: Date;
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
