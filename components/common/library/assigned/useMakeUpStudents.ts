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
import {
  compareLastFirst,
  lastFirst,
} from '@/functions/src/shared/studentName';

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

export type NobodyReason = 'submitted' | 'no-sign-in' | 'unavailable';

export interface MakeUpClass {
  rosterId: string;
  label: string;
}

interface ClassStudents {
  students: MakeUpStudent[];
  nobody: NobodyReason | null;
}

export interface MakeUpGroup extends ClassStudents {
  label: string;
}

export interface MakeUpList {
  students: MakeUpStudent[] | null;
  nobody: NobodyReason | null;
  groups?: MakeUpGroup[];
}

const LOADING: MakeUpList = { students: null, nobody: null };
const UNAVAILABLE: ClassStudents = { students: [], nobody: 'unavailable' };
const REASONS: NobodyReason[] = ['unavailable', 'no-sign-in', 'submitted'];

export function useMakeUpStudents(
  target: MakeUpTarget | null,
  rosters: readonly ClassRoster[],
  classes?: readonly MakeUpClass[]
): MakeUpList {
  const { t } = useTranslation();
  const { orgId } = useAuth();
  const rosterIds = classes?.map((c) => c.rosterId) ?? [
    target?.rosterId ?? null,
  ];
  const picked = target ? rosters.filter((r) => rosterIds.includes(r.id)) : [];
  const students = target?.targetMode === 'students';
  const rosterClassIds =
    picked.length > 0 ? deriveSessionTargetsFromRosters(picked).classIds : [];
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
    if (!target || noRosters) return LOADING;
    const rosterOf = (id: string | null) => rosters.find((r) => r.id === id);
    const found = classes
      ? classes.some((c) => rosterOf(c.rosterId))
      : !!rosterOf(target.rosterId);
    if (found && (loading || pseudonyms.loading)) return LOADING;
    const uidByRefKey = new Map<string, string>();
    for (const [uid, key] of pseudonyms.targetRefKeyByStudentUid)
      uidByRefKey.set(key, uid);
    const uidOf = (key: string) =>
      target.kind === 'mini-app'
        ? uidByRefKey.get(
            pseudonyms.targetRefKeyByAssignmentPseudonym.get(key) ?? ''
          )
        : key;
    const studentsIn = (roster: ClassRoster | undefined): ClassStudents => {
      if (!roster) return UNAVAILABLE;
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
      const list = rows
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
      if (list.length > 0) return { students: list, nobody: null };
      const left = rows.filter(
        (r) =>
          !r.skipped &&
          !r.removed &&
          r.status !== 'submitted' &&
          r.status !== 'graded'
      );
      if (rows.length === 0 || pseudonyms.error || left.some((r) => !r.manual))
        return UNAVAILABLE;
      return {
        students: list,
        nobody: left.length > 0 ? 'no-sign-in' : 'submitted',
      };
    };
    if (!classes) return studentsIn(rosterOf(target.rosterId));
    const listed = new Set<string>();
    const groups = classes.map((c) => {
      const inClass = studentsIn(rosterOf(c.rosterId));
      const own = inClass.students.filter((s) => !listed.has(s.uid));
      own.forEach((s) => listed.add(s.uid));
      return { label: c.label, students: own, nobody: inClass.nobody };
    });
    const all = groups.flatMap((g) => g.students);
    return {
      students: all,
      nobody:
        all.length > 0
          ? null
          : (REASONS.find((r) => groups.some((g) => g.nobody === r)) ??
            'unavailable'),
      groups,
    };
  }, [
    target,
    noRosters,
    rosters,
    classes,
    students,
    loading,
    pseudonyms,
    statusByUid,
    t,
  ]);
}
