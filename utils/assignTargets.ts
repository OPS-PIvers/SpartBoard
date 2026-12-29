import type { ClassRoster, StudentOverride, StudentTargetRef } from '@/types';
import { rawClassIdSet } from '@/utils/districtClassMatch';
import {
  buildSetAssignmentTargetsPayload,
  classStudentRows,
  effectiveClassOverride,
  expandClassTargeting,
  studentTargetRefKey,
  type AssignTargetingValue,
  type ExpandClassTargetingOptions,
  type SetAssignmentTargetsPayload,
} from '@/utils/studentTargetRef';
import { isEmptyStudentOverride } from '@/utils/rosterDefaultOverrides';

export interface AssignClassesValue {
  classIds: string[];
  studentsByClass: Record<string, StudentTargetRef[]>;
}

export interface MixedTargeting {
  targeting: AssignTargetingValue;
  studentTargetClassIds: string[];
}

export function partialRosterIds(value: AssignClassesValue): string[] {
  return value.classIds.filter(
    (id) => (value.studentsByClass[id]?.length ?? 0) > 0
  );
}

function sessionClassIdsFor(roster: ClassRoster): string[] {
  return [roster.classlinkClassId, roster.testClassId]
    .map((id) => id?.trim() ?? '')
    .filter((id) => id.length > 0);
}

export function expandMixedTargeting(
  value: AssignTargetingValue,
  classes: AssignClassesValue,
  rosters: ClassRoster[],
  options: ExpandClassTargetingOptions = {}
): MixedTargeting {
  const useRosterDefaults = options.useRosterDefaults !== false;
  const partial = new Set(partialRosterIds(classes));
  const whole = classes.classIds.filter((id) => !partial.has(id));

  const partialRows = classStudentRows({
    rosters,
    selectedRosterIds: [...partial],
  });
  const partialRowByKey = new Map(partialRows.map((row) => [row.key, row]));
  const wholeExpanded = expandClassTargeting(
    {
      ...value,
      targetMode: 'class',
      targetStudents: value.targetStudents.filter(
        (ref) => !partialRowByKey.has(studentTargetRefKey(ref))
      ),
    },
    { rosters, selectedRosterIds: whole },
    options
  );

  const targetByKey = new Map<string, StudentTargetRef>();
  for (const ref of wholeExpanded.targetStudents)
    targetByKey.set(studentTargetRefKey(ref), ref);
  const overridesByKey: Record<string, StudentOverride> = {
    ...wholeExpanded.overridesByKey,
  };
  for (const rosterId of partial) {
    for (const ref of classes.studentsByClass[rosterId] ?? []) {
      const key = studentTargetRefKey(ref);
      targetByKey.set(key, ref);
      const row = partialRowByKey.get(key);
      const override = row
        ? effectiveClassOverride(row, value.overridesByKey, useRosterDefaults)
        : value.overridesByKey[key];
      if (override && !isEmptyStudentOverride(override)) {
        overridesByKey[key] = override;
      }
    }
  }

  const wholeIds = new Set(whole);
  const wholeClassIds = new Set(
    rosters.filter((r) => wholeIds.has(r.id)).flatMap(sessionClassIdsFor)
  );
  const studentTargetClassIds = [
    ...new Set(
      rosters
        .filter((roster) => partial.has(roster.id))
        .flatMap(sessionClassIdsFor)
        .filter((id) => !wholeClassIds.has(id))
    ),
  ];

  return {
    targeting: {
      ...wholeExpanded,
      targetMode: 'class',
      targetStudents: [...targetByKey.values()],
      overridesByKey,
      excludedStudents: (wholeExpanded.excludedStudents ?? []).filter(
        (ref) => !targetByKey.has(studentTargetRefKey(ref))
      ),
    },
    studentTargetClassIds,
  };
}

export function savedStudentsByClass(
  saved: {
    targetStudents?: StudentTargetRef[];
    studentTargetClassIds?: string[];
  },
  rosters: ClassRoster[],
  orgId?: string | null
): Record<string, StudentTargetRef[]> {
  const narrowed = rawClassIdSet(saved.studentTargetClassIds ?? [], orgId);
  const targets = new Set(
    (saved.targetStudents ?? []).map(studentTargetRefKey)
  );
  const out: Record<string, StudentTargetRef[]> = {};
  if (narrowed.size === 0) return out;
  for (const roster of rosters) {
    if (!sessionClassIdsFor(roster).some((id) => narrowed.has(id))) continue;
    const refs = classStudentRows({ rosters, selectedRosterIds: [roster.id] })
      .filter((row) => targets.has(row.key))
      .map((row) => row.ref);
    if (refs.length > 0) out[roster.id] = refs;
  }
  return out;
}

export function buildMixedTargetsPayload(
  previous: MixedTargeting | undefined,
  current: MixedTargeting
): SetAssignmentTargetsPayload {
  const payload = buildSetAssignmentTargetsPayload(
    previous?.targeting,
    current.targeting
  );
  const narrowingChanged =
    current.studentTargetClassIds.length > 0 ||
    (previous?.studentTargetClassIds.length ?? 0) > 0;
  return {
    ...payload,
    targetMode: 'class',
    ...(narrowingChanged
      ? { studentTargetClassIds: current.studentTargetClassIds }
      : {}),
  };
}
