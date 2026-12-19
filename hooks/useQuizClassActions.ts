import { useCallback, useMemo } from 'react';
import type { ClassRoster, QuizAssignment } from '@/types';
import {
  useAssignmentClassActions,
  type AssignmentClassActions,
  type AssignmentLifecycle,
} from '@/hooks/useAssignmentClassActions';
import { useSetAssignmentTargets } from '@/hooks/useSetAssignmentTargets';
import { hasStudentPointers } from '@/utils/studentTargetRef';
import {
  clearedWindowRule,
  syncPointerWindows,
  type StaleWindowRule,
} from '@/utils/pointerWindowSync';
import type { UseQuizAssignmentsResult } from '@/hooks/useQuizAssignments';
import {
  END_TURN_IN_DELAY_MS,
  finalizeClassQuizResponses,
} from '@/utils/quizFinalizeOpenResponses';

export type QuizLifecycle = Pick<
  UseQuizAssignmentsResult,
  | 'pauseAssignment'
  | 'resumeAssignment'
  | 'deactivateAssignment'
  | 'reopenAssignment'
>;

export type QuizClassActions = AssignmentClassActions;

const QUIZ_COLLECTIONS = {
  sessionCollection: 'quiz_sessions',
  assignmentCollection: 'quiz_assignments',
};

export function useQuizClassActions(
  assignment: QuizAssignment | null,
  lifecycle: QuizLifecycle,
  rosters: readonly Pick<ClassRoster, 'id' | 'bellPeriod'>[] | undefined,
  onHeld?: AssignmentLifecycle['onHeld']
): QuizClassActions {
  const {
    pauseAssignment,
    resumeAssignment,
    deactivateAssignment,
    reopenAssignment,
  } = lifecycle;
  const { setAssignmentTargets } = useSetAssignmentTargets();
  const syncStudentWindows = useCallback(
    (
      assignmentId: string,
      patch: { openAt?: null; closeAt?: null } | null,
      rule: StaleWindowRule
    ) =>
      !assignment || !hasStudentPointers(assignment)
        ? Promise.resolve()
        : syncPointerWindows(
            setAssignmentTargets,
            {
              uid: assignment.teacherUid,
              kind: 'quiz',
              assignmentCollection: QUIZ_COLLECTIONS.assignmentCollection,
              assignmentId,
              fallback: assignment,
            },
            patch,
            rule
          ),
    [assignment, setAssignmentTargets]
  );

  const quizLifecycle = useMemo<AssignmentLifecycle>(
    () => ({
      pause: pauseAssignment,
      resume: resumeAssignment,
      end: deactivateAssignment,
      reopen: reopenAssignment,
      turnInClass: finalizeClassQuizResponses,
      turnInDelayMs: END_TURN_IN_DELAY_MS,
      endTurnsIn: true,
      reopenClearsMarks: true,
      keepLiveForPasses: true,
      onHeld,
      onWindowCleared: (assignmentId, patch) =>
        syncStudentWindows(assignmentId, patch, clearedWindowRule(patch)),
      onClassOpened: (assignmentId) =>
        syncStudentWindows(assignmentId, null, {
          closeAt: 'expired',
          futureOpenAt: true,
        }),
    }),
    [
      pauseAssignment,
      resumeAssignment,
      deactivateAssignment,
      reopenAssignment,
      syncStudentWindows,
      onHeld,
    ]
  );
  return useAssignmentClassActions(
    assignment,
    QUIZ_COLLECTIONS,
    quizLifecycle,
    rosters
  );
}
