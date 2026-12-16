// Turns one Caseload student's work into the inputs of the student's own My Assignments page.
import {
  KIND_CONFIG,
  buildAssignmentSummary,
  channelForHydratedData,
  withPointer,
  type AssignmentSummary,
} from '@/hooks/useStudentAssignments';
import type { StudentAssignmentPointer } from '@/types';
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
      const base = studentRow(w, cls.classlinkClassId);
      assignments.push({
        ...base,
        compositeId,
        title: w.title,
        // Never followed: the Courses tab opens the staff view instead.
        openHref: `#caseload/${compositeId}`,
        classIds: [classKey],
        gradingState:
          w.percent !== null && !w.awaitingGrade ? 'graded' : 'not-graded',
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

/** The row the student's own page builds for this work, from the same session fields and pointer. */
function studentRow(
  w: CaseloadStudentWork,
  classlinkClassId: string
): AssignmentSummary {
  const classIds = new Set([classlinkClassId]);
  if (!w.session) return legacyRow(w);
  const config = KIND_CONFIG[w.kind];
  const row = buildAssignmentSummary(
    w.kind,
    channelForHydratedData(config, w.session),
    config,
    w.sessionId,
    w.session,
    classIds
  );
  const pointer = w.pointer as Pick<
    StudentAssignmentPointer,
    'classId' | 'openAt' | 'closeAt' | 'dueAt' | 'override'
  > | null;
  return pointer ? withPointer(row, pointer, classIds) : row;
}

/** Rows from a server without `session`; drop once getCaseloadStudentV1 has shipped. */
function legacyRow(w: CaseloadStudentWork): AssignmentSummary {
  return {
    compositeId: caseloadCompositeId(w),
    kind: w.kind,
    sessionId: w.sessionId,
    title: w.title,
    openHref: '',
    channel: w.closed ? 'ended' : 'active',
    classIds: [],
    createdAt: w.createdAt ?? undefined,
    openAt: w.openAt ?? undefined,
    dueAt: w.dueAt ?? undefined,
    closeAt: w.closeAt ?? undefined,
    gradingState: 'not-graded',
    workKind: 'work',
    ...(w.attemptLimit !== undefined ? { attemptLimit: w.attemptLimit } : {}),
  };
}
