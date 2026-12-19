import type { AccessMode, ClassRoster, PeriodAccess } from '@/types';

export type PeriodWindowSource = 'same' | 'bell' | 'custom';

export interface PeriodPlanRow {
  source: PeriodWindowSource;
  openAt?: number;
  closeAt?: number;
}

export interface PeriodPlan {
  mode: AccessMode;
  rows?: Record<string, PeriodPlanRow>;
  studentTimes?: boolean;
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

export const BELL_CLOSE_CUSHION_MS = 60 * 1000;

export function periodKeyForRoster(roster: PeriodRoster): string {
  if (roster.classlinkClassId) return roster.classlinkClassId;
  if (roster.testClassId) return roster.testClassId;
  return `roster:${roster.id}`;
}

export const DEFAULT_PERIOD_PLAN: PeriodPlan = { mode: 'assessment' };

export function rosterIsVerified(roster: PeriodRoster): boolean {
  return !!roster.classlinkClassId || !!roster.testClassId;
}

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
  manualStart?: boolean;
  everyClass?: boolean;
}):
  | { accessMode: AccessMode; periodAccess: Record<string, PeriodAccess> }
  | undefined {
  const minPeriods = manualStart || everyClass ? 1 : 2;
  const eachClass = !manualStart && plan?.eachClass === true;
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
  return Object.keys(periodAccess).length >= minPeriods
    ? { accessMode: resolved.mode, periodAccess }
    : undefined;
}

export const initialAssignStatus = (start: {
  gated: boolean;
  opensLater: boolean;
}): 'active' | 'paused' =>
  start.gated || start.opensLater ? 'active' : 'paused';

export function periodAccessClassEdits({
  periodAccess,
  accessMode,
  rosters,
  window,
}: {
  periodAccess: Record<string, PeriodAccess>;
  accessMode: AccessMode;
  rosters: readonly PeriodRoster[];
  window: {
    openAt?: number;
    closeAt?: number;
    periodPlan?: PeriodPlan;
    dueLockAt?: number | null;
  };
}): Record<string, PeriodAccess | null> {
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
