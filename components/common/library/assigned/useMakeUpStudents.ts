import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { AssignmentKind, ClassRoster, StudentTargetRef } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useAssignmentPseudonymsMulti } from '@/hooks/useAssignmentPseudonyms';
import { useAssignmentRosterStatus } from '@/hooks/useAssignmentRosterStatus';
import { buildAssignmentRosterRows } from '@/utils/buildAssignmentRosterRows';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';
import {
  resolveStudentTargetRef,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';
import { compareLastFirst, lastFirst } from '@/utils/studentName';

export interface MakeUpStudent {
  uid: string;
  name: string;
  started: boolean;
}

export interface MakeUpTarget {
  kind: AssignmentKind;
  sessionId: string;
  classIds?: string[];
  rosterId: string | null;
  targetMode?: 'class' | 'students';
  targetStudents?: StudentTargetRef[];
  excludedTargets?: StudentTargetRef[];
}

export function useMakeUpStudents(
  target: MakeUpTarget | null,
  rosters: readonly ClassRoster[]
): MakeUpStudent[] | null {
  const { t } = useTranslation();
  const { orgId } = useAuth();
  const roster = target
    ? (rosters.find((r) => r.id === target.rosterId) ?? null)
    : null;
  const students = target?.targetMode === 'students';
  const rosterClassIds = roster
    ? deriveSessionTargetsFromRosters([roster]).classIds
    : [];
  const pseudonyms = useAssignmentPseudonymsMulti(
    target?.sessionId ?? null,
    rosterClassIds.length > 0 ? rosterClassIds : (target?.classIds ?? null),
    orgId,
    students ? target?.targetStudents : undefined
  );
  const { statusByUid, loading } = useAssignmentRosterStatus(
    target?.kind ?? null,
    target?.sessionId ?? null
  );
  const noRosters = rosters.length === 0;
  return useMemo(() => {
    if (target && noRosters) return null;
    if (!target || !roster) return target ? [] : null;
    if (loading || pseudonyms.loading) return null;
    const inClass = new Set(
      roster.students
        .map((s) => resolveStudentTargetRef(s, roster))
        .filter((r): r is StudentTargetRef => r != null)
        .map(studentTargetRefKey)
    );
    const rows = buildAssignmentRosterRows({
      kind: target.kind,
      targetMode: students ? 'students' : 'class',
      targetStudents: students
        ? (target.targetStudents ?? []).filter((r) =>
            inClass.has(studentTargetRefKey(r))
          )
        : [],
      matchedRosters: students ? [] : [roster],
      pseudonyms,
      statusByUid,
      excludedTargets: target.excludedTargets,
      t,
    });
    const uidByRefKey = new Map<string, string>();
    for (const [uid, key] of pseudonyms.targetRefKeyByStudentUid)
      uidByRefKey.set(key, uid);
    const uidOf = (key: string) =>
      target.kind === 'mini-app'
        ? uidByRefKey.get(
            pseudonyms.targetRefKeyByAssignmentPseudonym.get(key) ?? ''
          )
        : key;
    return rows
      .flatMap((r) => {
        const uid = uidOf(r.key);
        return uid ? [{ ...r, key: uid }] : [];
      })
      .filter(
        (r) =>
          (r.status === 'not-started' || r.status === 'in-progress') &&
          !r.skipped &&
          !r.removed &&
          pseudonyms.byStudentUid.has(r.key)
      )
      .map((r) => ({
        uid: r.key,
        name: lastFirst(pseudonyms.byStudentUid.get(r.key)) || r.displayName,
        started: r.status === 'in-progress',
        sortName: pseudonyms.byStudentUid.get(r.key),
      }))
      .sort((a, b) => compareLastFirst(a.sortName, b.sortName))
      .map(({ sortName: _sortName, ...s }) => s);
  }, [
    target,
    noRosters,
    roster,
    students,
    loading,
    pseudonyms,
    statusByUid,
    t,
  ]);
}
