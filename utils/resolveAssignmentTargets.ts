import type { ClassRoster, Student, StudentTargetRef } from '@/types';
import {
  qualifyClassId,
  rawClassId,
} from '@/functions/src/shared/districtClassId';
import { rawClassIdSet } from '@/utils/districtClassMatch';

export interface AssignmentTargetInput {
  rosterIds?: string[];
  classIds?: string[];
  periodNames?: string[];
  targetMode?: 'class' | 'students';
  targetStudents?: StudentTargetRef[];
}

export interface ResolvedAssignmentTargets {
  rosterIds: string[];
  classIds: string[];
  periodNames: string[];
  classPeriodByClassId: Record<string, string>;
  students: Student[];
  source: 'rosterIds' | 'classIds' | 'periodNames' | 'none';
  targetMode: 'class' | 'students';
  targetStudents: StudentTargetRef[];
}

export type SessionTargets = Pick<
  ResolvedAssignmentTargets,
  'rosterIds' | 'classIds' | 'periodNames' | 'classPeriodByClassId'
>;

function deriveTargetsFromRosterList(rosters: ClassRoster[]): {
  rosterIds: string[];
  classIds: string[];
  periodNames: string[];
  classPeriodByClassId: Record<string, string>;
  students: Student[];
} {
  const classIds = Array.from(
    new Set(
      rosters
        .flatMap((r) => [r.classlinkClassId, r.testClassId])
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
    )
  );

  const classPeriodByClassId: Record<string, string> = {};
  for (const r of rosters) {
    if (r.classlinkClassId && !(r.classlinkClassId in classPeriodByClassId)) {
      classPeriodByClassId[r.classlinkClassId] = r.name;
    }
    if (r.testClassId && !(r.testClassId in classPeriodByClassId)) {
      classPeriodByClassId[r.testClassId] = r.name;
    }
  }

  const studentsById = new Map<string, Student>();
  for (const r of rosters) {
    for (const s of r.students) {
      if (!studentsById.has(s.id)) studentsById.set(s.id, s);
    }
  }

  return {
    rosterIds: rosters.map((r) => r.id),
    classIds,
    periodNames: Array.from(new Set(rosters.map((r) => r.name))),
    classPeriodByClassId,
    students: Array.from(studentsById.values()),
  };
}

export function resolveAssignmentTargets(
  assignment: AssignmentTargetInput,
  rosters: ClassRoster[]
): ResolvedAssignmentTargets {
  const targetMode = assignment.targetMode ?? 'class';
  const targetStudents = assignment.targetStudents ?? [];

  if (assignment.rosterIds && assignment.rosterIds.length > 0) {
    const byId = new Map(rosters.map((r) => [r.id, r]));
    const matched = assignment.rosterIds
      .map((id) => byId.get(id))
      .filter((r): r is ClassRoster => r !== undefined);

    return {
      ...deriveTargetsFromRosterList(matched),
      source: 'rosterIds',
      targetMode,
      targetStudents,
    };
  }

  if (assignment.classIds && assignment.classIds.length > 0) {
    return {
      rosterIds: [],
      classIds: [...assignment.classIds],
      periodNames: [],
      classPeriodByClassId: {},
      students: [],
      source: 'classIds',
      targetMode,
      targetStudents,
    };
  }

  if (assignment.periodNames && assignment.periodNames.length > 0) {
    return {
      rosterIds: [],
      classIds: [],
      periodNames: [...assignment.periodNames],
      classPeriodByClassId: {},
      students: [],
      source: 'periodNames',
      targetMode,
      targetStudents,
    };
  }

  return {
    rosterIds: [],
    classIds: [],
    periodNames: [],
    classPeriodByClassId: {},
    students: [],
    source: 'none',
    targetMode,
    targetStudents,
  };
}

export function runClassIds(
  run: {
    classIds?: readonly string[] | null;
    rosterIds?: readonly string[] | null;
    periodAccess?: Readonly<Record<string, { rosterId?: string }>> | null;
  },
  rosters: readonly ClassRoster[],
  orgId?: string | null
): string[] {
  const rosterIds = new Set([
    ...(run.rosterIds ?? []),
    ...Object.entries(run.periodAccess ?? {}).map(
      ([key, row]) => row?.rosterId ?? key
    ),
  ]);
  const derived = deriveTargetsFromRosterList(
    rosters.filter((r) => rosterIds.has(r.id))
  ).classIds;
  const stored = run.classIds ?? [];
  const known = rawClassIdSet(stored, orgId);
  return Array.from(
    new Set([
      ...stored,
      ...derived
        .filter((id) => !known.has(id))
        .map((id) => qualifyClassId(orgId, id)),
    ])
  );
}

export function mapLegacyClassIdsToRosterIds(
  legacyClassIds: string[] | undefined,
  rosters: ClassRoster[],
  orgId?: string | null
): string[] {
  if (!legacyClassIds || legacyClassIds.length === 0) return [];
  const rosterByClassLinkId = new Map<string, string>();
  for (const r of rosters) {
    if (r.classlinkClassId && !rosterByClassLinkId.has(r.classlinkClassId)) {
      rosterByClassLinkId.set(r.classlinkClassId, r.id);
    }
  }
  const mapped: string[] = [];
  const seen = new Set<string>();
  for (const cid of legacyClassIds) {
    const rosterId = rosterByClassLinkId.get(rawClassId(cid, orgId));
    if (rosterId && !seen.has(rosterId)) {
      mapped.push(rosterId);
      seen.add(rosterId);
    }
  }
  return mapped;
}

export function deriveSessionTargetsFromRosters(
  rosters: ClassRoster[]
): Pick<
  ResolvedAssignmentTargets,
  'rosterIds' | 'classIds' | 'periodNames' | 'classPeriodByClassId' | 'students'
> {
  return deriveTargetsFromRosterList(rosters);
}
