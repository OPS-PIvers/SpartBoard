import type {
  AccessMode,
  ClassRoster,
  PeriodAccess,
  QuizAssignment,
} from '@/types';
import {
  canEditAssignmentClasses,
  planAddClasses,
  previousRosterIdsFor,
  type AssignmentClassEdit,
} from '@/utils/assignmentClassEdit';
import { periodKeyForRoster } from '@/utils/periodPlan';
import { sameClassId } from '@/utils/districtClassMatch';
import { isClassClosed } from '@/utils/assignedStatus';
import { getAssignmentWidgetKind } from '@/utils/quizWidgetKind';

export interface OpenAssignmentInput {
  id: string;
  live: boolean;
  createdAt: number;
  rosterIds?: readonly string[];
  periodAccess?: Record<string, PeriodAccess>;
  canAddClasses: boolean;
  kind?: string;
  closeAt?: number | null;
}

const sameKind = (a: OpenAssignmentInput, kind: string | undefined) =>
  kind === undefined || a.kind === undefined || a.kind === kind;

export interface OpenAssignmentClasses {
  ids: ReadonlySet<string>;
  names: string[];
  assignmentByClass: ReadonlyMap<string, string>;
  joinTarget: { id: string; rosterIds: string[]; names: string[] } | null;
}

const classOpenOnRows = (
  periodAccess: Record<string, PeriodAccess> | undefined,
  roster: ClassRoster,
  orgId: string | null | undefined,
  nowMs: number
): boolean | undefined => {
  if (!periodAccess) return undefined;
  const own = Object.values(periodAccess).find(
    (row) => row.rosterId === roster.id
  );
  if (own) return !isClassClosed(own, nowMs);
  const key = periodKeyForRoster(roster);
  const matched = Object.entries(periodAccess).filter(([k]) =>
    sameClassId(k, key, orgId)
  );
  if (matched.length === 0) return undefined;
  return matched.some(([, row]) => !isClassClosed(row, nowMs));
};

function openRosterIds(
  a: OpenAssignmentInput,
  rosters: readonly ClassRoster[],
  nowMs: number,
  orgId: string | null | undefined
): string[] {
  if (!a.live) return [];
  const targeted = new Set(a.rosterIds ?? []);
  return rosters
    .filter((r) => targeted.has(r.id))
    .filter((r) => {
      const onRows = classOpenOnRows(a.periodAccess, r, orgId, nowMs);
      if (onRows !== undefined) return onRows;
      return a.closeAt == null || a.closeAt > nowMs;
    })
    .map((r) => r.id);
}

export function findOpenAssignmentClasses(
  assignments: readonly OpenAssignmentInput[],
  rosters: readonly ClassRoster[],
  nowMs: number,
  kind?: string,
  orgId?: string | null
): OpenAssignmentClasses {
  const ids = new Set<string>();
  const assignmentByClass = new Map<string, string>();
  const newestAt = new Map<string, number>();
  let joinTarget: OpenAssignmentClasses['joinTarget'] = null;
  let joinAt = -Infinity;
  const nameOf = new Map(rosters.map((r) => [r.id, r.name]));
  for (const a of assignments) {
    if (!sameKind(a, kind)) continue;
    const open = openRosterIds(a, rosters, nowMs, orgId);
    for (const id of open) {
      ids.add(id);
      if (a.createdAt > (newestAt.get(id) ?? -Infinity)) {
        newestAt.set(id, a.createdAt);
        assignmentByClass.set(id, a.id);
      }
    }
    if (open.length > 0 && a.canAddClasses && a.createdAt > joinAt) {
      joinAt = a.createdAt;
      joinTarget = {
        id: a.id,
        rosterIds: [...(a.rosterIds ?? [])],
        names: open.map((id) => nameOf.get(id) ?? ''),
      };
    }
  }
  return {
    ids,
    names: rosters.filter((r) => ids.has(r.id)).map((r) => r.name),
    assignmentByClass,
    joinTarget,
  };
}

export const withoutLiveClasses = (
  classIds: readonly string[],
  assignments: readonly OpenAssignmentInput[] | null | undefined,
  kind?: string
): string[] => {
  const live = new Set(
    (assignments ?? [])
      .filter((a) => a.live && sameKind(a, kind))
      .flatMap((a) => a.rosterIds ?? [])
  );
  return classIds.filter((id) => !live.has(id));
};

export const quizOpenInputs = (
  assignments: readonly QuizAssignment[],
  quizId: string,
  rosters: readonly ClassRoster[]
): OpenAssignmentInput[] =>
  openInputsFor(
    assignments,
    rosters,
    (a) =>
      a.quizId === quizId && !a.paper && getAssignmentWidgetKind(a) === 'quiz',
    (a) => a.status !== 'inactive'
  );

interface ClassTargetedAssignment {
  id: string;
  createdAt: number;
  rosterIds?: string[];
  periodNames?: string[];
  periodName?: string;
  periodAccess?: Record<string, PeriodAccess>;
  closeAt?: number | null;
  audience?: string;
  mode?: string;
  targetMode?: 'class' | 'students';
  targetGroupIds?: string[];
  overridesBySourcedId?: Record<string, unknown>;
}

export function openInputsFor<A extends ClassTargetedAssignment>(
  assignments: readonly A[],
  rosters: readonly ClassRoster[],
  isItem: (a: A) => boolean,
  isLive: (a: A) => boolean,
  opts: {
    canAddClasses?: (a: A) => boolean;
    kindOf?: (a: A) => string | undefined;
  } = {}
): OpenAssignmentInput[] {
  return assignments
    .filter(
      (a) => isItem(a) && a.audience !== 'staff' && a.mode !== 'view-only'
    )
    .map((a) => ({
      id: a.id,
      live: isLive(a),
      createdAt: a.createdAt,
      rosterIds: previousRosterIdsFor(a, rosters),
      periodAccess: a.periodAccess,
      closeAt: a.closeAt ?? null,
      canAddClasses:
        canEditAssignmentClasses(a) && (opts.canAddClasses?.(a) ?? true),
      ...(opts.kindOf ? { kind: opts.kindOf(a) } : {}),
    }));
}

export async function addToOpenAssignment<
  A extends ClassTargetedAssignment & { accessMode?: AccessMode },
>({
  assignments,
  assignmentId,
  rosters,
  addRosterIds,
  dueLockAt,
  save,
  toast,
  onError,
}: {
  assignments: readonly A[];
  assignmentId: string;
  rosters: readonly ClassRoster[];
  addRosterIds: readonly string[];
  dueLockAt?: number | null;
  save: (assignment: A, edit: AssignmentClassEdit) => Promise<void>;
  toast: (message: string, tone: 'success' | 'error') => void;
  onError?: (err: unknown) => void;
}): Promise<boolean> {
  const target = assignments.find((a) => a.id === assignmentId);
  try {
    if (!target) throw new Error('That assignment is gone.');
    await save(
      target,
      planAddClasses(target, rosters, addRosterIds, dueLockAt)
    );
  } catch (err) {
    onError?.(err);
    toast(ADD_FAILED, 'error');
    return false;
  }
  toast(ADDED, 'success');
  return true;
}

export const editOpenFor = <A extends { id: string }>(
  assignments: readonly A[],
  open: ((assignment: A) => void) | undefined,
  closeAssign: () => void
): ((id: string) => void) | undefined =>
  open &&
  ((id) => {
    const target = assignments.find((a) => a.id === id);
    if (!target) return;
    closeAssign();
    open(target);
  });

const ADDED = 'Added to the assignment.';
const ADD_FAILED = "Couldn't add the classes.";
