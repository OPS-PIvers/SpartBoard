import type { ClassRoster, PeriodAccess } from '@/types';
import {
  type availabilityFromStored,
  changedWindow,
  closesBeforeOpens,
  closesWhenEnded,
  keepCushion,
  periodAccessWindowEdits,
  resolveAvailability,
  specForRoster,
  storedResourceAvailability,
  storedWhenAvailability,
  type AssignAvailability,
  type PeriodAccessWindowEdits,
  type ResolvedAvailability,
} from '@/utils/assignAvailability';
import { earliestDueAt } from '@/utils/perClassDueDates';
import { periodKeyForRoster } from '@/utils/periodPlan';
import { sameClassId } from '@/utils/districtClassMatch';
import type { WorkKind } from '@/functions/src/shared/gradebookCore';

export interface WindowBaseline {
  value: AssignAvailability;
  resolved: ResolvedAvailability;
}

export function windowBaselineFor(
  stored: Parameters<typeof availabilityFromStored>[0],
  rosters: readonly ClassRoster[],
  workKind?: WorkKind,
  readsWhenEnded = true
): WindowBaseline {
  const value = (
    readsWhenEnded ? storedWhenAvailability : storedResourceAvailability
  )(
    stored,
    rosters.map((r) => r.id),
    workKind
  );
  return {
    value,
    resolved: resolveAvailability(value, rosters, undefined, workKind),
  };
}

export function windowBackwards(
  availability: AssignAvailability,
  rosters: readonly ClassRoster[]
): boolean {
  if (closesWhenEnded(availability, rosters.length)) return false;
  return rosters.length > 1 && availability.byRoster
    ? rosters.some((r) =>
        closesBeforeOpens(specForRoster(availability, r.id), [r], undefined)
      )
    : closesBeforeOpens(availability.all, rosters, undefined);
}

export function untouchedClassDrop(
  baseline: WindowBaseline,
  resolved: ResolvedAvailability,
  availability: AssignAvailability
): boolean {
  return (
    !resolved.periodPlan &&
    !!baseline.resolved.periodPlan &&
    availability.allowLate === baseline.value.allowLate &&
    JSON.stringify(availability.all) === JSON.stringify(baseline.value.all)
  );
}

export interface AssignmentWindowEdit {
  openAt?: number | null;
  closeAt?: number | null;
  periodAccessEdits?: PeriodAccessWindowEdits;
  due?: { dueAt: number | null; perClass?: Record<string, number> };
}

export function assignmentWindowEdit({
  periodAccess,
  perPeriod,
  baseline,
  availability,
  rosters,
  workKind,
  orgId,
}: {
  periodAccess: Record<string, PeriodAccess> | undefined;
  perPeriod: boolean;
  baseline: WindowBaseline;
  availability: AssignAvailability;
  rosters: readonly ClassRoster[];
  workKind?: WorkKind;
  orgId?: string | null;
}): AssignmentWindowEdit {
  const resolved = resolveAvailability(
    availability,
    rosters,
    undefined,
    workKind
  );
  const changed = untouchedClassDrop(baseline, resolved, availability)
    ? {}
    : changedWindow(baseline.resolved, resolved);
  const out: AssignmentWindowEdit = {};
  if (perPeriod) {
    const rowEdits: PeriodAccessWindowEdits = resolved.periodPlan
      ? periodAccessWindowEdits(periodAccess ?? {}, baseline.resolved, resolved)
      : {};
    if (!resolved.periodPlan) {
      const edit: PeriodAccessWindowEdits[string] = {};
      if ('openAt' in changed) edit.openAt = changed.openAt ?? null;
      if ('closeAt' in changed) edit.closeAt = changed.closeAt ?? null;
      if (Object.keys(edit).length > 0) {
        for (const [key, row] of Object.entries(periodAccess ?? {})) {
          if (
            rosters.some(
              (r) =>
                r.id === row.rosterId ||
                sameClassId(key, periodKeyForRoster(r), orgId)
            )
          )
            rowEdits[key] = {
              ...edit,
              ...(edit.closeAt != null
                ? {
                    closeAt: keepCushion(
                      edit.closeAt,
                      row.closeAt,
                      baseline.resolved.periodPlan?.rows?.[row.rosterId ?? '']
                        ?.closeAt ?? baseline.resolved.closeAt
                    ),
                  }
                : {}),
            };
        }
      }
    }
    if (Object.keys(rowEdits).length > 0) out.periodAccessEdits = rowEdits;
  } else {
    if ('openAt' in changed) out.openAt = changed.openAt;
    if ('closeAt' in changed) out.closeAt = changed.closeAt;
  }
  if ('dueAt' in changed || 'dueAtByRosterId' in changed) {
    const perClass = resolved.dueAtByRosterId;
    out.due = {
      dueAt: perClass ? earliestDueAt(perClass) : (resolved.dueAt ?? null),
      ...(perClass ? { perClass } : {}),
    };
  }
  return out;
}
