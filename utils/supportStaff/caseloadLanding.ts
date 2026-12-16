// Turns one Caseload student's work into the inputs of the student's own My Assignments page.
import type { AssignmentSummary } from '@/hooks/useStudentAssignments';
import type { TurnInMap } from '@/hooks/useStudentTurnIns';
import type { LandingClass } from '@/components/student/landing/types';
import { getClassColor } from '@/utils/studentClassColors';
import { periodSquare } from '@/utils/studentLanding';
import {
  caseloadClassKey,
  type CaseloadStudentClass,
  type CaseloadStudentWork,
} from './caseload';

export interface CaseloadLanding {
  classes: LandingClass[];
  assignments: AssignmentSummary[];
  checks: TurnInMap;
  /** compositeId to the Class key and work it came from. */
  byId: Map<string, { classKey: string; work: CaseloadStudentWork }>;
}

const TURN_IN = {
  done: 'turned-in',
  inProgress: 'in-progress',
  notStarted: 'not-started',
} as const;

export const caseloadCompositeId = (
  w: Pick<CaseloadStudentWork, 'kind' | 'sessionId'>
): string => `${w.kind}:${w.sessionId}`;

export function caseloadLanding(
  data: readonly CaseloadStudentClass[]
): CaseloadLanding {
  const classes: LandingClass[] = [];
  const assignments: AssignmentSummary[] = [];
  const checks: TurnInMap = {};
  const byId: CaseloadLanding['byId'] = new Map();
  for (const cls of data) {
    const classKey = caseloadClassKey(cls);
    classes.push({
      classId: classKey,
      name: cls.className,
      teachers: cls.teacherName,
      square: periodSquare(cls.className),
      color: getClassColor(classKey),
    });
    for (const w of cls.work) {
      const compositeId = caseloadCompositeId(w);
      byId.set(compositeId, { classKey, work: w });
      assignments.push({
        compositeId,
        kind: w.kind,
        sessionId: w.sessionId,
        title: w.title,
        // Never followed: the Courses tab opens the staff view instead.
        openHref: `#caseload/${compositeId}`,
        channel: w.closed ? 'ended' : 'active',
        classIds: [classKey],
        createdAt: w.createdAt ?? undefined,
        openAt: w.openAt ?? undefined,
        dueAt: w.dueAt ?? undefined,
        closeAt: w.closeAt ?? undefined,
        gradingState:
          w.percent !== null && !w.awaitingGrade ? 'graded' : 'not-graded',
        workKind: w.workKind ?? 'work',
        // A Resource ended by the teacher leaves the list, as on the student's page.
        ...(w.closed && w.workKind === 'resource'
          ? { endedAt: w.closeAt ?? w.createdAt ?? 0 }
          : {}),
        ...(w.attemptLimit !== undefined
          ? { attemptLimit: w.attemptLimit }
          : {}),
      });
      checks[compositeId] = {
        turnIn: TURN_IN[w.status],
        lockedOut: false,
        resultsOverride: null,
        ...(w.attemptsUsed !== undefined
          ? { attemptsUsed: w.attemptsUsed }
          : {}),
        ...(w.retakeBlocked ? { retakeBlocked: true as const } : {}),
      };
    }
  }
  return { classes, assignments, checks, byId };
}
