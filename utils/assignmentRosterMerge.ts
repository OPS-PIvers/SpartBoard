import type { ClassRoster, StudentTargetRef } from '@/types';
import type { AssignmentPseudonymMaps } from '@/hooks/useAssignmentPseudonyms';
import { formatStudentName } from '@/hooks/useAssignmentPseudonyms';
import {
  resolveStudentTargetRef,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';

export type AssignmentRosterMergeRow<R> =
  | {
      kind: 'responded';
      key: string;
      response: R;
      refKey: string | null;
      displayName: string;
      inAudience: boolean;
    }
  | {
      kind: 'missing' | 'excused';
      key: string;
      refKey: string;
      studentUid: string | null;
      displayName: string;
      inAudience: true;
    };

export interface AssignmentAudienceTargeting {
  targetMode?: 'class' | 'students';
  targetStudents?: readonly StudentTargetRef[];
  excludedTargets?: readonly StudentTargetRef[];
  removedStudentRefs?: readonly StudentTargetRef[];
}

export function matchAssignmentRosters(
  rosters: readonly ClassRoster[],
  ids: { rosterIds?: readonly string[]; periodNames?: readonly string[] }
): ClassRoster[] {
  const rosterIds = ids.rosterIds ?? [];
  if (rosterIds.length > 0) {
    return rosters.filter((r) => rosterIds.includes(r.id));
  }
  const names = ids.periodNames ?? [];
  return rosters.filter((r) => names.includes(r.name));
}

export function assignmentAudience(
  targeting: AssignmentAudienceTargeting,
  matchedRosters: readonly ClassRoster[]
): Map<string, string> {
  const dropped = new Set(
    [
      ...(targeting.excludedTargets ?? []),
      ...(targeting.removedStudentRefs ?? []),
    ].map((ref) => studentTargetRefKey(ref))
  );
  const audience = new Map<string, string>();
  const add = (refKey: string, name: string) => {
    if (dropped.has(refKey) || audience.has(refKey)) return;
    audience.set(refKey, name);
  };
  if (targeting.targetMode === 'students') {
    for (const ref of targeting.targetStudents ?? []) {
      add(studentTargetRefKey(ref), '');
    }
    return audience;
  }
  for (const roster of matchedRosters) {
    for (const student of roster.students) {
      const ref = resolveStudentTargetRef(student, roster);
      if (!ref) continue;
      add(
        studentTargetRefKey(ref),
        `${student.firstName} ${student.lastName}`.trim()
      );
    }
  }
  return audience;
}

export function mergeAssignmentRoster<
  R extends { studentUid: string },
>(params: {
  targeting: AssignmentAudienceTargeting;
  matchedRosters: readonly ClassRoster[];
  responses: readonly R[];
  pseudonyms: Pick<
    AssignmentPseudonymMaps,
    'byStudentUid' | 'targetRefKeyByStudentUid'
  >;
  responseKey?: (response: R) => string;
  responseName?: (response: R) => string;
  excusedRefKeys?: ReadonlySet<string>;
  unnamedLabel: string;
}): AssignmentRosterMergeRow<R>[] {
  const { pseudonyms, unnamedLabel } = params;
  const audience = assignmentAudience(params.targeting, params.matchedRosters);
  const keyOf = params.responseKey ?? ((r: R) => r.studentUid);

  const uidByRefKey = new Map<string, string>();
  for (const [uid, refKey] of pseudonyms.targetRefKeyByStudentUid) {
    if (!uidByRefKey.has(refKey)) uidByRefKey.set(refKey, uid);
  }
  const pseudonymName = (uid: string | undefined) =>
    uid ? formatStudentName(pseudonyms.byStudentUid.get(uid)) : '';

  const rows: AssignmentRosterMergeRow<R>[] = [];
  const answered = new Set<string>();
  const seenKeys = new Set<string>();
  for (const response of params.responses) {
    const key = keyOf(response);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const refKey =
      pseudonyms.targetRefKeyByStudentUid.get(response.studentUid) ?? null;
    if (refKey) answered.add(refKey);
    const inAudience = refKey !== null && audience.has(refKey);
    rows.push({
      kind: 'responded',
      key,
      response,
      refKey,
      displayName:
        [
          params.responseName?.(response),
          pseudonymName(response.studentUid),
          refKey ? audience.get(refKey) : undefined,
        ].find((name) => Boolean(name)) ?? unnamedLabel,
      inAudience,
    });
  }

  for (const [refKey, rosterName] of audience) {
    if (answered.has(refKey)) continue;
    const studentUid = uidByRefKey.get(refKey) ?? null;
    rows.push({
      kind: params.excusedRefKeys?.has(refKey) ? 'excused' : 'missing',
      key: refKey,
      refKey,
      studentUid,
      displayName:
        rosterName || pseudonymName(studentUid ?? undefined) || unnamedLabel,
      inAudience: true,
    });
  }

  return rows.sort((a, b) => a.displayName.localeCompare(b.displayName));
}
