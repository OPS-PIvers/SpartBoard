import type { AccessMode, ClassRoster, PeriodAccess } from '@/types';

/** Where one period's window comes from in assignment mode. */
export type PeriodWindowSource = 'same' | 'bell' | 'custom';

export interface PeriodPlanRow {
  source: PeriodWindowSource;
  openAt?: number;
  closeAt?: number;
}

/** The assign modal's per-period choice; rows are keyed by roster id and default to the shared window. */
export interface PeriodPlan {
  mode: AccessMode;
  rows?: Record<string, PeriodPlanRow>;
  /** Each student has their own time; rows span the class's students. */
  studentTimes?: boolean;
  /** Each class has its own Opens and Closes, so its rows gate it even without bell periods. */
  eachClass?: boolean;
}

export type PeriodRoster = Pick<
  ClassRoster,
  'id' | 'name' | 'classlinkClassId' | 'testClassId' | 'bellPeriod'
>;

export interface EpochWindow {
  openAt: number;
  closeAt: number;
}

/** Grace added to an end-of-class bell so work doesn't lock as the period ends. */
export const BELL_CLOSE_CUSHION_MS = 60 * 1000;

/** The `periodAccess` key a roster's students match on: their class claim, else the roster itself. */
export function periodKeyForRoster(roster: PeriodRoster): string {
  if (roster.classlinkClassId) return roster.classlinkClassId;
  if (roster.testClassId) return roster.testClassId;
  return `roster:${roster.id}`;
}

/** The mode a multi-period assign starts in until the teacher picks one. */
export const DEFAULT_PERIOD_PLAN: PeriodPlan = { mode: 'assessment' };

/** SSO or the ClassLink PIN bridge gives this roster's students a class claim. */
export function rosterIsVerified(roster: PeriodRoster): boolean {
  return !!roster.classlinkClassId || !!roster.testClassId;
}

/** One `PeriodAccess` per targeted roster, first roster winning a shared key. */
export function buildPeriodAccess({
  plan,
  rosters,
  sharedWindow,
  bellWindow,
}: {
  plan: PeriodPlan;
  rosters: readonly PeriodRoster[];
  sharedWindow: { openAt?: number | null; closeAt?: number | null };
  bellWindow: (roster: PeriodRoster) => EpochWindow | null;
}): Record<string, PeriodAccess> {
  const out: Record<string, PeriodAccess> = {};
  for (const roster of rosters) {
    const key = periodKeyForRoster(roster);
    if (key in out) continue;
    const base = {
      bellPeriodId: roster.bellPeriod?.periodId ?? null,
      verified: rosterIsVerified(roster),
      label: roster.name,
      rosterId: roster.id,
    };
    if (plan.mode === 'assessment') {
      out[key] = { ...base, state: 'closed', openAt: null, closeAt: null };
      continue;
    }
    const window = resolveRowWindow(plan.rows?.[roster.id], sharedWindow, () =>
      bellWindow(roster)
    );
    out[key] = { ...base, state: 'open', ...window };
  }
  return out;
}

/** A row's window; a bell row with no bell that day falls back to the shared window. */
export function resolveRowWindow(
  row: PeriodPlanRow | undefined,
  sharedWindow: { openAt?: number | null; closeAt?: number | null },
  bell: () => EpochWindow | null
): { openAt: number | null; closeAt: number | null } {
  const shared = {
    openAt: sharedWindow.openAt ?? null,
    closeAt: sharedWindow.closeAt ?? null,
  };
  if (!row || row.source === 'same') return shared;
  if (row.source === 'bell') {
    const window = bell();
    return window
      ? { ...window, closeAt: window.closeAt + BELL_CLOSE_CUSHION_MS }
      : shared;
  }
  return { openAt: row.openAt ?? null, closeAt: row.closeAt ?? null };
}

/** A multi-period assign's gate, or undefined when it stays a legacy session (flag off, one period). */
export function buildPeriodGate({
  plan,
  rosters,
  sharedWindow,
  bellWindow,
  manualStart = false,
  everyClass = false,
}: {
  plan: PeriodPlan | undefined;
  rosters: readonly PeriodRoster[];
  sharedWindow: { openAt?: number | null; closeAt?: number | null };
  bellWindow:
    ((roster: PeriodRoster, date: Date) => EpochWindow | null) | undefined;
  /** The stepper's Manual start: one class also gets a closed assessment gate. */
  manualStart?: boolean;
  /** Every quiz runs on class rows: one class or no bell schedule still gets a gate, Scheduled opening on its window. */
  everyClass?: boolean;
}):
  | { accessMode: AccessMode; periodAccess: Record<string, PeriodAccess> }
  | undefined {
  const minPeriods = manualStart || everyClass ? 1 : 2;
  const eachClass = !manualStart && plan?.eachClass === true;
  // A Scheduled assign to several classes gives each class its own row, bell schedule or not.
  const scheduledClasses = plan?.mode === 'assignment' && rosters.length >= 2;
  if (
    (!bellWindow &&
      !manualStart &&
      !everyClass &&
      !eachClass &&
      !scheduledClasses) ||
    rosters.length < minPeriods
  )
    return undefined;
  const resolved: PeriodPlan = manualStart
    ? { mode: 'assessment' }
    : everyClass || eachClass
      ? { mode: plan?.mode ?? 'assignment', rows: plan?.rows }
      : (plan ?? DEFAULT_PERIOD_PLAN);
  const built = buildPeriodAccess({
    plan: resolved,
    rosters,
    sharedWindow,
    bellWindow: (roster) =>
      bellWindow?.(roster, new Date(sharedWindow.openAt ?? Date.now())) ?? null,
  });
  // A Manual due date locks each period, so a Start or Let in after it still works.
  const dueAt = manualStart ? (sharedWindow.closeAt ?? null) : null;
  const periodAccess =
    dueAt == null
      ? built
      : Object.fromEntries(
          Object.entries(built).map(([k, row]) => [
            k,
            { ...row, closeAt: dueAt },
          ])
        );
  // Two rosters on one class id share a gate, so they are one period.
  return Object.keys(periodAccess).length >= minPeriods
    ? { accessMode: resolved.mode, periodAccess }
    : undefined;
}

/** A new quiz assignment's status: per-class gates or a later open time run by the clock, anything else waits for Start. */
export const initialAssignStatus = (start: {
  gated: boolean;
  /** Scheduled to open after now, so it must open with no click. */
  opensLater: boolean;
}): 'active' | 'paused' =>
  start.gated || start.opensLater ? 'active' : 'paused';

/** Row writes for a class change on a per-period session: new classes get a row, unchecked ones lose theirs (null). */
export function periodAccessClassEdits({
  periodAccess,
  accessMode,
  rosters,
  window,
}: {
  periodAccess: Record<string, PeriodAccess>;
  accessMode: AccessMode;
  /** Every class checked after the edit. */
  rosters: readonly PeriodRoster[];
  /** The edited window; a new class in assignment mode opens on its row, else the shared window. */
  window: {
    openAt?: number;
    closeAt?: number;
    periodPlan?: PeriodPlan;
    /** A Manual due date, which a new class locks at too. */
    dueLockAt?: number | null;
  };
}): Record<string, PeriodAccess | null> {
  // A row matches by its roster first: a roster linked to ClassLink after assign changes its key.
  const matches = (key: string, row: PeriodAccess, roster: PeriodRoster) =>
    row.rosterId === roster.id || key === periodKeyForRoster(roster);
  const rows = Object.entries(periodAccess);
  const out: Record<string, PeriodAccess | null> = {};
  for (const [key, row] of rows) {
    if (!rosters.some((r) => matches(key, row, r))) out[key] = null;
  }
  const added = rosters.filter(
    (r) => !rows.some(([key, row]) => matches(key, row, r))
  );
  // A Manual class starts closed like the others; the teacher starts it.
  const built = buildPeriodAccess({
    plan: { mode: accessMode, rows: window.periodPlan?.rows },
    rosters: added,
    sharedWindow: { openAt: window.openAt, closeAt: window.closeAt },
    bellWindow: () => null,
  });
  const lock = accessMode === 'assessment' ? window.dueLockAt : null;
  if (lock != null) for (const row of Object.values(built)) row.closeAt = lock;
  return { ...out, ...built };
}
