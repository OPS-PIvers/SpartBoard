import type { PeriodPlan } from '@/utils/periodPlan';
import type { AssignAvailability } from '@/utils/assignAvailability';
import type { WorkKind } from '@/utils/gradebook/gradebookCore';
import type {
  ClassRoster,
  Student,
  StudentOverride,
  StudentTargetRef,
} from '@/types';
import {
  isEmptyStudentOverride,
  withoutWindowShift,
} from '@/utils/rosterDefaultOverrides';
import { stableStringify } from '@/utils/stableStringify';
import { lastFirst } from '@/utils/studentName';

export interface AssignTargetingValue {
  targetMode: 'class' | 'students';
  targetStudents: StudentTargetRef[];
  targetGroupIds: string[];
  overridesByKey: Record<string, StudentOverride>;
  excludedStudents?: StudentTargetRef[];
  openAt?: number;
  closeAt?: number;
  dueAt?: number;
  periodPlan?: PeriodPlan;
  availability?: AssignAvailability;
  workKind?: WorkKind;
}

export const EMPTY_ASSIGN_TARGETING_VALUE: AssignTargetingValue = {
  targetMode: 'class',
  targetStudents: [],
  targetGroupIds: [],
  overridesByKey: {},
  excludedStudents: [],
};

export function resolveStudentTargetRef(
  student: Student,
  roster: Pick<ClassRoster, 'testClassId'>
): StudentTargetRef | null {
  if (student.classLinkSourcedId) {
    return { kind: 'classlink', sourcedId: student.classLinkSourcedId };
  }
  if (roster.testClassId && student.email) {
    return { kind: 'test', email: student.email };
  }
  return null;
}

export function studentTargetRefKey(ref: StudentTargetRef): string {
  return ref.kind === 'classlink'
    ? `classlink:${ref.sourcedId}`
    : `test:${ref.email.toLowerCase()}`;
}

export function studentTargetRefEquals(
  a: StudentTargetRef,
  b: StudentTargetRef
): boolean {
  return studentTargetRefKey(a) === studentTargetRefKey(b);
}

export interface ClassTargetingContext {
  rosters: ClassRoster[];
  selectedRosterIds: string[];
}

export interface ClassStudentRow {
  key: string;
  ref: StudentTargetRef;
  studentId: string;
  name: string;
  listName?: string;
  lastName: string;
  rosterId: string;
  rosterName: string;
  defaultOverride?: StudentOverride;
}

export function classStudentRows(
  ctx: ClassTargetingContext
): ClassStudentRow[] {
  const selected = new Set(ctx.selectedRosterIds);
  const seen = new Map<string, ClassStudentRow>();
  const rows: ClassStudentRow[] = [];
  for (const roster of ctx.rosters) {
    if (!selected.has(roster.id)) continue;
    for (const student of roster.students) {
      const ref = resolveStudentTargetRef(student, roster);
      if (!ref) continue;
      const key = studentTargetRefKey(ref);
      const stored = roster.defaultOverridesByStudentId?.[student.id];
      const raw = stored && withoutWindowShift(stored);
      const defaultOverride =
        raw && !isEmptyStudentOverride(raw) ? raw : undefined;
      const existing = seen.get(key);
      if (existing) {
        if (defaultOverride) {
          existing.defaultOverride = {
            ...defaultOverride,
            ...(existing.defaultOverride ?? {}),
          };
        }
        continue;
      }
      const row: ClassStudentRow = {
        key,
        ref,
        studentId: student.id,
        name: `${student.firstName} ${student.lastName}`.trim(),
        listName: lastFirst(student),
        lastName: student.lastName ?? '',
        rosterId: roster.id,
        rosterName: roster.name,
        ...(defaultOverride ? { defaultOverride } : {}),
      };
      seen.set(key, row);
      rows.push(row);
    }
  }
  return rows;
}

function nonEmptyOverride(
  override: StudentOverride | undefined
): StudentOverride | undefined {
  return override && !isEmptyStudentOverride(override) ? override : undefined;
}

export function effectiveClassOverride(
  row: ClassStudentRow,
  overridesByKey: Record<string, StudentOverride>,
  useRosterDefaults = true
): StudentOverride | undefined {
  const explicit = overridesByKey[row.key];
  return nonEmptyOverride(
    explicit ?? (useRosterDefaults ? row.defaultOverride : undefined)
  );
}

export interface ExpandClassTargetingOptions {
  useRosterDefaults?: boolean;
}

export function expandClassTargeting(
  value: AssignTargetingValue,
  ctx: ClassTargetingContext,
  options: ExpandClassTargetingOptions = {}
): AssignTargetingValue {
  if (value.targetMode === 'students') return value;
  const useRosterDefaults = options.useRosterDefaults !== false;
  const rows = classStudentRows(ctx);
  const rowByKey = new Map(rows.map((row) => [row.key, row] as const));
  const refByKey = new Map<string, StudentTargetRef>();
  for (const ref of value.targetStudents)
    refByKey.set(studentTargetRefKey(ref), ref);
  for (const ref of value.excludedStudents ?? [])
    refByKey.set(studentTargetRefKey(ref), ref);
  for (const row of rows) refByKey.set(row.key, row.ref);
  const excludedStudents = useRosterDefaults
    ? (value.excludedStudents ?? []).filter((ref) =>
        rowByKey.has(studentTargetRefKey(ref))
      )
    : (value.excludedStudents ?? []);
  const excludedKeys = new Set(excludedStudents.map(studentTargetRefKey));
  const candidateKeys = useRosterDefaults
    ? rows.map((row) => row.key)
    : [...refByKey.keys()];
  const priorTargetKeys = new Set(
    value.targetStudents.map(studentTargetRefKey)
  );
  const overridesByKey: Record<string, StudentOverride> = {};
  const withOverride: StudentTargetRef[] = [];
  for (const key of candidateKeys) {
    const ref = refByKey.get(key);
    if (!ref) continue;
    const row = rowByKey.get(key);
    const override = row
      ? effectiveClassOverride(row, value.overridesByKey, useRosterDefaults)
      : nonEmptyOverride(value.overridesByKey[key]);
    if (override && excludedKeys.has(key)) {
      overridesByKey[key] = override;
      continue;
    }
    if (excludedKeys.has(key)) continue;
    if (override) {
      overridesByKey[key] = override;
      withOverride.push(ref);
    } else if (!useRosterDefaults && priorTargetKeys.has(key)) {
      withOverride.push(ref);
    }
  }
  return {
    ...value,
    targetMode: 'class',
    targetStudents: withOverride,
    overridesByKey,
    excludedStudents,
  };
}

export interface SetAssignmentTargetsPayload {
  targetMode: 'class' | 'students';
  add: StudentTargetRef[];
  remove: StudentTargetRef[];
  overridesBySourcedId: Record<string, StudentOverride | null>;
  excludedTargets?: StudentTargetRef[];
  unskipped?: StudentTargetRef[];
  studentTargetClassIds?: string[];
  window: {
    openAt?: number | null;
    closeAt?: number | null;
    dueAt?: number | null;
  };
}

const WINDOW_FIELDS = ['openAt', 'closeAt', 'dueAt'] as const;

export function buildSetAssignmentTargetsPayload(
  previous: AssignTargetingValue | undefined,
  currentValue: AssignTargetingValue,
  classContext?: ClassTargetingContext,
  options?: ExpandClassTargetingOptions
): SetAssignmentTargetsPayload {
  const current = classContext
    ? expandClassTargeting(currentValue, classContext, options)
    : currentValue;
  const prevRefByKey = new Map(
    (previous?.targetStudents ?? []).map(
      (ref) => [studentTargetRefKey(ref), ref] as const
    )
  );
  const currRefByKey = new Map(
    current.targetStudents.map(
      (ref) => [studentTargetRefKey(ref), ref] as const
    )
  );

  const add: StudentTargetRef[] = [];
  for (const [key, ref] of currRefByKey) {
    if (!prevRefByKey.has(key)) add.push(ref);
  }
  const newlyExcludedKeys = new Set(
    (current.excludedStudents ?? []).map(studentTargetRefKey)
  );
  const remove: StudentTargetRef[] = [];
  for (const [key, ref] of prevRefByKey) {
    if (!currRefByKey.has(key) && !newlyExcludedKeys.has(key)) remove.push(ref);
  }

  const currExcludedKeys = new Set(
    (current.excludedStudents ?? []).map(studentTargetRefKey)
  );
  const overridesBySourcedId: Record<string, StudentOverride | null> = {};
  const allKeys = new Set([
    ...prevRefByKey.keys(),
    ...currRefByKey.keys(),
    ...Object.keys(previous?.overridesByKey ?? {}),
    ...Object.keys(current.overridesByKey),
  ]);
  for (const key of allKeys) {
    const prevOverride = previous?.overridesByKey[key];
    const currOverride =
      currRefByKey.has(key) || currExcludedKeys.has(key)
        ? current.overridesByKey[key]
        : undefined;
    if (currOverride) {
      if (
        !prevOverride ||
        stableStringify(prevOverride) !== stableStringify(currOverride)
      ) {
        overridesBySourcedId[key] = currOverride;
      }
      // else: unchanged — key omitted, CF preserves the stored value.
    } else if (prevOverride) {
      overridesBySourcedId[key] = null;
    }
  }

  const window: SetAssignmentTargetsPayload['window'] = {};
  for (const field of WINDOW_FIELDS) {
    const prevVal = previous?.[field];
    const currVal = current[field];
    if (currVal !== undefined) {
      if (currVal !== prevVal) window[field] = currVal;
    } else if (prevVal !== undefined) {
      window[field] = null;
    }
  }

  const excluded = current.excludedStudents ?? [];
  const excludedChanged =
    excluded.length > 0 || (previous?.excludedStudents?.length ?? 0) > 0;

  const excludedKeys = new Set(excluded.map(studentTargetRefKey));
  const unskipped: StudentTargetRef[] = [];
  for (const ref of previous?.excludedStudents ?? []) {
    const key = studentTargetRefKey(ref);
    if (excludedKeys.has(key) || currRefByKey.has(key)) continue;
    if (remove.some((r) => studentTargetRefKey(r) === key)) continue;
    remove.push(ref);
    unskipped.push(ref);
  }

  return {
    targetMode: current.targetMode,
    add,
    remove,
    overridesBySourcedId,
    ...(excludedChanged ? { excludedTargets: excluded } : {}),
    ...(unskipped.length > 0 ? { unskipped } : {}),
    window,
  };
}

export function hasStudentPointers(assignment: {
  targetStudents?: readonly unknown[] | null;
  excludedTargets?: readonly unknown[] | null;
}): boolean {
  return (
    (assignment.targetStudents?.length ?? 0) > 0 ||
    (assignment.excludedTargets?.length ?? 0) > 0
  );
}

export function payloadRequiresCall(
  payload: SetAssignmentTargetsPayload,
  hasExistingPointers = false
): boolean {
  const windowChanged = Object.keys(payload.window).length > 0;
  return (
    payload.targetMode === 'students' ||
    payload.add.length > 0 ||
    payload.remove.length > 0 ||
    Object.keys(payload.overridesBySourcedId).length > 0 ||
    (payload.excludedTargets?.length ?? 0) > 0 ||
    payload.studentTargetClassIds !== undefined ||
    (hasExistingPointers && windowChanged)
  );
}
