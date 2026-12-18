import React, { useCallback, useMemo } from 'react';
import { studentPreviewBlocksWrite } from '@/utils/viewAsTab';
import type { AssignmentSummary } from '@/hooks/useStudentAssignments';
import type { ClassDirectoryEntry } from '@/hooks/useStudentClassDirectory';
import type { TurnInMap } from '@/hooks/useStudentTurnIns';
import { useStudentGrades } from '@/hooks/useStudentGrades';
import { useServerNow } from '@/hooks/useServerNow';
import { useClassPageAgendas } from '@/hooks/useClassPageAgendas';
import { useDialog } from '@/context/useDialog';
import { logError } from '@/utils/logError';
import { getClassColor } from '@/utils/studentClassColors';
import {
  classIdsInSession,
  type ScheduleLookup,
} from '@/utils/studentClassOrder';
import {
  partitionLanding,
  periodLabel,
  periodSquare,
  type DoneItem,
} from '@/utils/studentLanding';
import { readStudentResponseDoc } from '@/utils/studentResponseDoc';
import { resolveStudentOpenHref } from '@/utils/studentOpenHref';
import { ClassPageAgenda } from './ClassPageAgenda';
import { StudentLandingLayout } from './StudentLandingLayout';
import type { ResultsLayout } from './resultsContext';
import { useSchoolProfileGate } from '@/hooks/useSchoolProfileGate';
import { SchoolProfileNote } from './SchoolProfileNote';
import {
  SchoolProfileBlockedContext,
  needsSchoolProfile,
} from './schoolProfileContext';
import type { LandingClass, LandingTab } from './types';

interface StudentLandingV2Props {
  /** Bell-ordered, roster-matched classes. */
  classes: ClassDirectoryEntry[];
  scheduleFor: ScheduleLookup;
  assignments: AssignmentSummary[];
  pseudonymUid: string | null;
  checks: TurnInMap;
  recheck: (a: AssignmentSummary) => Promise<void>;
  firstName: string | null;
  selectedClassId: string | null;
  onSelectClass: (classId: string | null) => void;
  tab: LandingTab;
  onTabChange: (tab: LandingTab) => void;
  gradesEnabled: boolean;
  /** Published results on the Overview and Up next rows (flag student-results-overview). */
  results?: ResultsLayout;
  onSignOut: () => void;
  notice?: React.ReactNode;
  /** The student's district claim, for the Class page query; null for a PIN sign-in. */
  orgId?: string | null;
}

const LOCKED_MESSAGE =
  'Locked by your teacher. Ask them to unlock your results.';

/** The student page at /my-assignments (docs/plans/shipped/STUDENT_LANDING_V2.md PR 4). */
export const StudentLandingV2: React.FC<StudentLandingV2Props> = ({
  classes,
  scheduleFor,
  assignments,
  pseudonymUid,
  checks,
  recheck,
  firstName,
  selectedClassId,
  onSelectClass,
  tab,
  onTabChange,
  gradesEnabled,
  results,
  onSignOut,
  notice,
  orgId = null,
}) => {
  const nowMs = useServerNow(60_000);
  const { showAlert } = useDialog();
  const gradesOn = gradesEnabled && !!pseudonymUid;
  const grades = useStudentGrades(pseudonymUid, selectedClassId, gradesOn);
  const classPage = useClassPageAgendas(selectedClassId, undefined, orgId);

  const landingClasses = useMemo<LandingClass[]>(
    () =>
      classes.map((c) => ({
        classId: c.classId,
        name: c.name,
        teachers: c.teacherDisplayName,
        square: periodSquare(c.name, c.bellPeriod),
        periodLabel: periodLabel(c.bellPeriod, scheduleFor),
        color: getClassColor(c.classId),
      })),
    [classes, scheduleFor]
  );
  const partition = useMemo(
    () => partitionLanding(assignments, checks, nowMs, pseudonymUid),
    [assignments, checks, nowMs, pseudonymUid]
  );
  const profileCount = partition.work.filter((row) =>
    needsSchoolProfile(row.assignment)
  ).length;
  const profile = useSchoolProfileGate(profileCount > 0);
  const profileBlocked =
    profile.gate === 'wrong-profile' || profile.gate === 'other-browser';
  const inSessionIds = useMemo(
    () => new Set(classIdsInSession(classes, scheduleFor, nowMs)),
    [classes, scheduleFor, nowMs]
  );
  // The row's lock came from a one-time read; re-read so a teacher's unlock opens straight away.
  const onLockedClick = useCallback(
    (a: AssignmentSummary) => {
      if (!pseudonymUid) return;
      readStudentResponseDoc(a, pseudonymUid)
        .then((data) => {
          if (data?.resultsLockedOut === true) {
            void showAlert(LOCKED_MESSAGE, {
              title: 'Results locked',
              variant: 'warning',
            });
            return;
          }
          void recheck(a);
          // A View as student preview stays on this page; leaving would end it.
          if (!studentPreviewBlocksWrite()) window.location.assign(a.openHref);
        })
        .catch((err: unknown) => {
          logError('StudentLandingV2.recheckLock', err, {
            sessionId: a.sessionId,
            kind: a.kind,
          });
          void showAlert(
            'Could not check your results. Check your connection and try again.',
            { title: 'Connection issue', variant: 'warning' }
          );
        });
    },
    [pseudonymUid, recheck, showAlert]
  );

  const onOpenGradeOnly = useCallback(
    (item: DoneItem) => {
      resolveStudentOpenHref(item.kind, item.sessionId)
        .then((href) => {
          if (!studentPreviewBlocksWrite()) window.location.assign(href);
        })
        .catch((err: unknown) => {
          logError('StudentLandingV2.openGradeOnly', err, {
            sessionId: item.sessionId,
            kind: item.kind,
          });
          void showAlert(
            'Could not open this. Check your connection and try again.',
            { title: 'Connection issue', variant: 'warning' }
          );
        });
    },
    [showAlert]
  );

  return (
    <SchoolProfileBlockedContext.Provider value={profileBlocked}>
      <StudentLandingLayout
        classes={landingClasses}
        partition={partition}
        checks={checks}
        inSessionIds={inSessionIds}
        nowMs={nowMs}
        selectedClassId={selectedClassId}
        onSelectClass={onSelectClass}
        tab={tab}
        onTabChange={onTabChange}
        gradesEnabled={gradesOn}
        grades={gradesOn ? grades : undefined}
        results={results}
        firstName={firstName}
        pseudonymUid={pseudonymUid}
        onSignOut={onSignOut}
        onLockedClick={onLockedClick}
        onOpenGradeOnly={onOpenGradeOnly}
        notice={
          <>
            {notice}
            {(profile.gate === 'wrong-profile' ||
              profile.gate === 'other-browser') && (
              <SchoolProfileNote
                state={profile.gate}
                count={profileCount}
                onRecheck={profile.recheck}
              />
            )}
          </>
        }
        classTop={
          classPage.agendas.length || classPage.links.length ? (
            <ClassPageAgenda view={classPage} />
          ) : undefined
        }
      />
    </SchoolProfileBlockedContext.Provider>
  );
};
