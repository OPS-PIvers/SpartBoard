import type { DocumentReference, WriteBatch } from 'firebase/firestore';
import type { AccessMode, ClassRoster, PeriodAccess } from '@/types';
import { OPERATOR_ORG_ID } from '@/functions/src/shared/organization';
import {
  batchUpdateWithPaths,
  periodAccessWrites,
} from '@/utils/periodAccessWrites';
import { periodAccessClassEdits } from '@/utils/periodPlan';
import {
  carriesClassIds,
  classIssuerOrg,
  qualifySessionClasses,
} from '@/utils/sessionClassIds';
import {
  nextRemovedClasses,
  withLinkedSections,
  type SessionClassTargets,
} from '@/utils/sessionClassFilter';
import {
  deriveSessionTargetsFromRosters,
  type SessionTargets,
} from '@/utils/resolveAssignmentTargets';

export interface AssignmentClassEdit extends SessionTargets {
  periodAccessRows?: Record<string, PeriodAccess | null>;
  removedRosterNames?: string[];
  removedClassIds?: string[];
  issuerOrgId?: string;
}

export async function issuedClassEdit<T extends SessionTargets>(
  edit: T,
  currentSession: SessionClassTargets | null | undefined
): Promise<T & { issuerOrgId?: string }> {
  if (!carriesClassIds(edit) && !carriesClassIds(currentSession ?? {}))
    return edit;
  const orgId = await classIssuerOrg();
  if (orgId === OPERATOR_ORG_ID) return edit;
  return {
    ...qualifySessionClasses(edit, orgId, currentSession?.periodAccess),
    issuerOrgId: orgId,
  };
}

export function previousRosterIdsFor(
  a: { rosterIds?: string[]; periodNames?: string[]; periodName?: string },
  rosters: readonly ClassRoster[]
): string[] {
  if (a.rosterIds !== undefined) return a.rosterIds;
  const names = new Set(a.periodNames ?? (a.periodName ? [a.periodName] : []));
  return rosters.filter((r) => names.has(r.name)).map((r) => r.id);
}

export function uncheckedRosterClassIds(
  rosters: readonly ClassRoster[]
): string[] {
  return [
    ...new Set(
      rosters.flatMap((r) => [
        r.classlinkClassId,
        r.testClassId,
        `roster:${r.id}`,
      ])
    ),
  ].filter((id): id is string => typeof id === 'string' && id.length > 0);
}

export function planAssignmentClassEdit({
  rosters,
  rosterIds,
  previousRosterIds = [],
  periodAccess,
  accessMode,
  dueLockAt,
  orgId,
}: {
  rosters: readonly ClassRoster[];
  rosterIds: readonly string[];
  previousRosterIds?: readonly string[];
  periodAccess?: Record<string, PeriodAccess>;
  accessMode?: AccessMode;
  dueLockAt?: number | null;
  orgId?: string | null;
}): AssignmentClassEdit {
  const selected = rosters.filter((r) => rosterIds.includes(r.id));
  const unchecked = rosters.filter(
    (r) => previousRosterIds.includes(r.id) && !rosterIds.includes(r.id)
  );
  const removedRosterNames = unchecked.map((r) => r.name);
  const {
    rosterIds: ids,
    classIds,
    periodNames,
    classPeriodByClassId,
  } = deriveSessionTargetsFromRosters(selected);
  const targets = {
    rosterIds: ids,
    classIds,
    periodNames,
    classPeriodByClassId,
    removedRosterNames,
    removedClassIds: uncheckedRosterClassIds(unchecked),
    ...(orgId ? { issuerOrgId: orgId } : {}),
  };
  if (!accessMode || !periodAccess || Object.keys(periodAccess).length === 0)
    return targets;
  const shared = Object.values(periodAccess)[0];
  return {
    ...targets,
    periodAccessRows: periodAccessClassEdits({
      periodAccess,
      accessMode,
      rosters: selected,
      window: {
        openAt: shared.openAt ?? undefined,
        closeAt: shared.closeAt ?? undefined,
        dueLockAt,
      },
    }),
  };
}

export const externalClassIds = (
  ids: readonly unknown[] | undefined
): string[] =>
  (ids ?? []).filter(
    (id): id is string =>
      typeof id === 'string' &&
      (id.startsWith('classroom:') || id.startsWith('schoology:'))
  );

export const canEditAssignmentClasses = (a: {
  targetMode?: 'class' | 'students';
  targetGroupIds?: string[];
  overridesBySourcedId?: Record<string, unknown>;
}): boolean =>
  a.targetMode !== 'students' &&
  !a.targetGroupIds?.length &&
  Object.keys(a.overridesBySourcedId ?? {}).length === 0;

type OptionalSessionField = 'classId' | 'periodNames' | 'classPeriodByClassId';

export function stageAssignmentClassEdit(
  batch: WriteBatch,
  {
    assignmentRef,
    sessionRef,
    edit,
    now,
    assignmentPeriodNames = false,
    sessionFields,
    keepClassIds = [],
    currentSession,
  }: {
    assignmentRef: DocumentReference;
    sessionRef: DocumentReference;
    edit: AssignmentClassEdit;
    now: number;
    assignmentPeriodNames?: boolean;
    sessionFields: readonly OptionalSessionField[];
    keepClassIds?: readonly string[];
    currentSession?: SessionClassTargets;
  }
): void {
  const rows = periodAccessWrites(edit.periodAccessRows);
  const carried = currentSession
    ? withLinkedSections(currentSession, {
        classIds: edit.classIds,
        periodNames: edit.periodNames,
        classPeriodByClassId: edit.classPeriodByClassId,
      })
    : null;
  const classIds = carried
    ? carried.classIds
    : [
        ...edit.classIds,
        ...keepClassIds.filter((id) => !edit.classIds.includes(id)),
      ];
  const periodNames = carried?.periodNames ?? edit.periodNames;
  const classPeriodByClassId =
    carried?.classPeriodByClassId ?? edit.classPeriodByClassId;
  batchUpdateWithPaths(
    batch,
    assignmentRef,
    {
      rosterIds: edit.rosterIds,
      ...(assignmentPeriodNames ? { periodNames } : {}),
      updatedAt: now,
    },
    rows
  );
  const nextRowKeys = new Set(Object.keys(currentSession?.periodAccess ?? {}));
  for (const [key, row] of Object.entries(edit.periodAccessRows ?? {})) {
    if (row) nextRowKeys.add(key);
    else nextRowKeys.delete(key);
  }
  const removedClasses = nextRemovedClasses(
    currentSession,
    {
      classIds,
      periodNames,
      periodAccessKeys: [...nextRowKeys],
    },
    edit.removedRosterNames ?? [],
    edit.removedClassIds ?? [],
    edit.issuerOrgId ?? null
  );
  const optional: Record<OptionalSessionField, unknown> = {
    classId: classIds[0] ?? '',
    periodNames,
    classPeriodByClassId,
  };
  batchUpdateWithPaths(
    batch,
    sessionRef,
    {
      rosterIds: edit.rosterIds,
      classIds,
      removedClasses,
      ...Object.fromEntries(sessionFields.map((f) => [f, optional[f]])),
    },
    rows
  );
}

export function planAddClasses(
  assignment: {
    rosterIds?: string[];
    periodNames?: string[];
    periodName?: string;
    periodAccess?: Record<string, PeriodAccess>;
    accessMode?: AccessMode;
  },
  rosters: readonly ClassRoster[],
  addRosterIds: readonly string[],
  dueLockAt?: number | null
): AssignmentClassEdit {
  const previous = previousRosterIdsFor(assignment, rosters);
  return planAssignmentClassEdit({
    rosters,
    rosterIds: [...new Set([...previous, ...addRosterIds])],
    previousRosterIds: previous,
    periodAccess: assignment.periodAccess,
    accessMode: assignment.accessMode,
    dueLockAt,
  });
}
