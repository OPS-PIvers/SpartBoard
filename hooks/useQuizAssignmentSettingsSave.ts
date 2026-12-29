import type { ComponentProps } from 'react';
import type { useTranslation } from 'react-i18next';
import type { ClassRoster, QuizAssignment } from '@/types';
import type { AuthContextType } from '@/context/AuthContextValue';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { QuizAssignmentSettingsModal } from '@/components/widgets/QuizWidget/components/QuizAssignmentSettingsModal';
import { syncTabWarningsEdit } from '@/components/widgets/QuizWidget/utils/liveTabWarnings';
import { quizAssignmentRow } from '@/components/assignmentsHub/useUnifiedAssignments';
import {
  assignmentRowToTargetingValue,
  type useAssignmentDetailActions,
} from '@/hooks/useAssignmentDetailActions';
import type { UseQuizAssignmentsResult } from '@/hooks/useQuizAssignments';
import {
  previousRosterIdsFor,
  uncheckedRosterClassIds,
} from '@/utils/assignmentClassEdit';
import {
  expandMixedTargeting,
  savedStudentsByClass,
} from '@/utils/assignTargets';
import { dueAtByClassIdFromRosters } from '@/utils/perClassDueDates';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';

type SettingsSave = ComponentProps<
  typeof QuizAssignmentSettingsModal
>['onSave'];

interface UseQuizAssignmentSettingsSaveArgs {
  user: AuthContextType['user'];
  orgId: AuthContextType['orgId'];
  rosters: ClassRoster[];
  assignments: QuizAssignment[];
  addToast: DashboardContextValue['addToast'];
  t: ReturnType<typeof useTranslation>['t'];
  liveTabWarnings: (assignment: QuizAssignment) => QuizAssignment;
  updateAssignmentSettings: UseQuizAssignmentsResult['updateAssignmentSettings'];
  setAssignmentRosters: UseQuizAssignmentsResult['setAssignmentRosters'];
  saveTargetingEdit: ReturnType<typeof useAssignmentDetailActions>['saveEdit'];
  setEditingAssignment: (assignment: null) => void;
}

export const useQuizAssignmentSettingsSave =
  ({
    user,
    orgId,
    rosters,
    assignments,
    addToast,
    t,
    liveTabWarnings,
    updateAssignmentSettings,
    setAssignmentRosters,
    saveTargetingEdit,
    setEditingAssignment,
  }: UseQuizAssignmentSettingsSaveArgs) =>
  (target: QuizAssignment, inline: boolean): SettingsSave =>
  async (patch, extra) => {
    try {
      const {
        rosterIds,
        periodName: _periodName,
        periodNames: _periodNames,
        periodAccessRows,
        ...settingsPatch
      } = syncTabWarningsEdit(
        patch,
        liveTabWarnings(target).sessionOptions?.tabWarningsEnabled,
        target.sessionOptions?.tabWarningsEnabled
      );
      if (Object.keys(settingsPatch).length > 0) {
        await updateAssignmentSettings(
          target.id,
          settingsPatch,
          settingsPatch.dueAtByRosterId
            ? dueAtByClassIdFromRosters(settingsPatch.dueAtByRosterId, rosters)
            : undefined
        );
      }
      if (rosterIds !== undefined) {
        const selectedRosterIds = new Set(rosterIds);
        const targets = deriveSessionTargetsFromRosters(
          rosters.filter((r) => selectedRosterIds.has(r.id))
        );
        const previousIds = previousRosterIdsFor(target, rosters);
        const uncheckedRosters = rosters.filter(
          (r) => previousIds.includes(r.id) && !selectedRosterIds.has(r.id)
        );
        const removedRosterNames = uncheckedRosters.map((r) => r.name);
        await setAssignmentRosters(
          target.id,
          targets,
          periodAccessRows,
          removedRosterNames,
          uncheckedRosterClassIds(uncheckedRosters),
          orgId
        );
      }
      if (
        (extra?.overridesByKey || extra?.classes || extra?.excludedStudents) &&
        user?.uid
      ) {
        const saved = assignments.find((a) => a.id === target.id) ?? target;
        const row = quizAssignmentRow(
          saved,
          new Map(rosters.map((r) => [r.id, r.name]))
        );
        const classIds = rosterIds ?? previousRosterIdsFor(saved, rosters);
        const next = {
          ...assignmentRowToTargetingValue(row),
          ...(extra.overridesByKey
            ? { overridesByKey: extra.overridesByKey }
            : {}),
          ...(extra.excludedStudents
            ? { excludedStudents: extra.excludedStudents }
            : {}),
        };
        const previousClassIds = saved.studentTargetClassIds ?? [];
        const mixedClasses =
          saved.targetMode !== 'students' &&
          (extra.classes ??
            (previousClassIds.length > 0
              ? {
                  classIds,
                  studentsByClass: savedStudentsByClass(saved, rosters, orgId),
                }
              : undefined));
        const result = await saveTargetingEdit(
          row,
          user.uid,
          next,
          {
            rosters: rosters.filter((r) => classIds.includes(r.id)),
            selectedRosterIds: classIds,
          },
          mixedClasses
            ? {
                previousClassIds,
                current: expandMixedTargeting(next, mixedClasses, rosters, {
                  useRosterDefaults: false,
                }),
              }
            : undefined
        );
        if (result.skipped.length > 0)
          addToast(
            t('assignmentsHub.detail.editSkipped', {
              defaultValue:
                '{{count}} student(s) could not be saved to this assignment.',
              count: result.skipped.length,
            }),
            'warning'
          );
      }
      addToast('Assignment settings saved.', 'success');
      if (!inline) setEditingAssignment(null);
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to save settings',
        'error'
      );
      throw err;
    }
  };
