import type { TFunction } from 'i18next';
import type { ClassRoster, StudentTargetRef } from '@/types';
import type { AssignmentStudentStatus } from '@/components/assignmentsHub/AssignmentStatusChip';
import type { AssignmentKind } from '@/components/assignmentsHub/useUnifiedAssignments';
import type { AssignmentPseudonymMaps } from '@/hooks/useAssignmentPseudonyms';
import { formatStudentName } from '@/hooks/useAssignmentPseudonyms';
import {
  resolveStudentTargetRef,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';

export interface AssignmentRosterRow {
  key: string;
  displayName: string;
  status: AssignmentStudentStatus | null;
  manual: boolean;
  removed: boolean;
  skipped: boolean;
}

export function buildAssignmentRosterRows(params: {
  kind: AssignmentKind;
  targetMode: 'class' | 'students';
  targetStudents: StudentTargetRef[];
  matchedRosters: ClassRoster[];
  pseudonyms: AssignmentPseudonymMaps;
  statusByUid: Map<string, AssignmentStudentStatus>;
  removedStudentRefs?: StudentTargetRef[];
  excludedTargets?: StudentTargetRef[];
  t: TFunction;
}): AssignmentRosterRow[] {
  const {
    kind,
    targetMode,
    targetStudents,
    matchedRosters,
    pseudonyms,
    statusByUid,
    removedStudentRefs,
    excludedTargets,
    t,
  } = params;

  const excludedKeys = new Set(
    (excludedTargets ?? []).map((ref) => studentTargetRefKey(ref))
  );

  const isMiniApp = kind === 'mini-app';
  const docIdByRefKey = new Map<string, string>();
  const reverseMap = isMiniApp
    ? pseudonyms.targetRefKeyByAssignmentPseudonym
    : pseudonyms.targetRefKeyByStudentUid;
  for (const [docId, key] of reverseMap) {
    docIdByRefKey.set(key, docId);
  }
  const nameByDocId = isMiniApp
    ? pseudonyms.byAssignmentPseudonym
    : pseudonyms.byStudentUid;

  const unresolvedLabel = t('assignmentsHub.detail.unresolvedStudent', {
    defaultValue: 'Student',
  });

  const rowForRef = (
    ref: StudentTargetRef,
    fallbackName: string
  ): AssignmentRosterRow => {
    const refKey = studentTargetRefKey(ref);
    const docId = docIdByRefKey.get(refKey);
    const name = docId
      ? formatStudentName(nameByDocId.get(docId)) || fallbackName
      : fallbackName;
    const skipped = excludedKeys.has(refKey);
    return {
      key: docId ?? refKey,
      displayName: name,
      status: skipped
        ? null
        : docId
          ? (statusByUid.get(docId) ?? 'not-started')
          : 'not-started',
      manual: false,
      removed: false,
      skipped,
    };
  };

  const rows: AssignmentRosterRow[] = [];
  const renderedRefKeys = new Set<string>();

  if (targetMode === 'students') {
    for (const ref of targetStudents) {
      renderedRefKeys.add(studentTargetRefKey(ref));
      rows.push(rowForRef(ref, unresolvedLabel));
    }
  } else {
    for (const roster of matchedRosters) {
      for (const student of roster.students) {
        const ref = resolveStudentTargetRef(student, roster);
        if (ref) renderedRefKeys.add(studentTargetRefKey(ref));
        const fallbackName = `${student.firstName} ${student.lastName}`.trim();
        if (!ref) {
          rows.push({
            key: `manual:${roster.id}:${student.id}`,
            displayName: fallbackName,
            status: null,
            manual: true,
            removed: false,
            skipped: false,
          });
          continue;
        }
        rows.push(rowForRef(ref, fallbackName));
      }
    }
  }

  const currentKeys = new Set([
    ...targetStudents.map((ref) => studentTargetRefKey(ref)),
    ...renderedRefKeys,
  ]);
  for (const ref of removedStudentRefs ?? []) {
    const refKey = studentTargetRefKey(ref);
    if (currentKeys.has(refKey)) continue;
    const docId = docIdByRefKey.get(refKey);
    const status = docId ? statusByUid.get(docId) : undefined;
    if (
      !docId ||
      status == null ||
      (status !== 'submitted' && status !== 'graded')
    ) {
      continue;
    }
    const name = formatStudentName(nameByDocId.get(docId)) || unresolvedLabel;
    rows.push({
      key: docId,
      displayName: name,
      status,
      manual: false,
      removed: true,
      skipped: false,
    });
  }

  return rows.sort((a, b) => a.displayName.localeCompare(b.displayName));
}
