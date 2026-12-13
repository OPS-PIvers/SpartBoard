// Guided Learning's assign dialog on the stepper (docs/plans/shipped/ASSIGN_STEPPER.md D2, D4).
import { useAssignWhen } from '@/hooks/useLastAssignWhen';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AssignmentAudience, ClassRoster } from '@/types';
import { tourAttr } from '@/config/tourAnchors';
import { AssignStepper } from '@/components/common/library/assignStepper/AssignStepper';
import { AssignTopSwitch } from '@/components/common/library/assignStepper/AssignTopSwitch';
import { KIND_SWITCH_OPTIONS } from '@/components/common/library/assignStepper/assignTopSwitchOptions';
import {
  getAssignSteps,
  getAssignStepTitle,
  type AssignKind,
  type AssignStepDef,
} from '@/components/common/library/assignStepper/assignSteps';
import { ClassChecklist } from '@/components/common/library/assignStepper/ClassChecklist';
import {
  ALREADY_ASSIGNED_REASON,
  useAssignOpenCheck,
  type AssignOpenProps,
} from '@/components/common/library/assignStepper/assignOpenCheck';
import { StudentPickMenu } from '@/components/common/library/assignStepper/StudentPickMenu';
import {
  formatClassesValue,
  type AssignClassesValue,
} from '@/components/common/library/assignStepper/assignClassesValue';
import {
  ModificationsLink,
  ModificationsView,
} from '@/components/common/library/assignStepper/ModificationsView';
import { AssignWhenStep } from '@/components/common/library/assignStepper/AssignWhenStep';
import { useStudentsToTime } from '@/components/common/library/assignStepper/useStudentsToTime';
import {
  useAssignAudience,
  withAudienceSwitch,
} from '@/components/common/library/assignStepper/assignAudience';
import {
  defaultWhenValue,
  formatWhenValue,
  whenBackwards,
} from '@/components/common/library/assignStepper/assignWhenValue';
import type { AssignPeriodAccessContext } from '@/components/common/library/AssignPeriodAccessSection';
import { applyWhen } from '@/utils/assignAvailability';
import {
  EMPTY_ASSIGN_TARGETING_VALUE,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';

export interface GuidedLearningStepperAssign {
  classes: AssignClassesValue;
  targeting: AssignTargetingValue;
  /** Manual: every picked class gets a closed gate the teacher starts. */
  manualStart: boolean;
  audience: AssignmentAudience;
  /** Each picked class's own due date by roster id, when the classes differ. */
  dueAtByRosterId?: Record<string, number>;
}

export const GuidedLearningAssignStepper: React.FC<{
  title: string;
  rosters: ClassRoster[];
  /** Remembered classes for this set. */
  initialRosterIds: string[];
  /** The admin's Guided Learning mode allows submissions, so the kind is the teacher's choice. */
  canCollectWork: boolean;
  defaultKind: AssignKind;
  periodAccess?: AssignPeriodAccessContext;
  onClose: () => void;
  onAssign: (assign: GuidedLearningStepperAssign) => void | Promise<void>;
  openAssignments?: AssignOpenProps['openAssignments'];
  onAddToOpen?: AssignOpenProps['onAddToOpen'];
  onEditOpen?: AssignOpenProps['onEditOpen'];
}> = ({
  title,
  rosters,
  initialRosterIds,
  canCollectWork,
  defaultKind,
  periodAccess,
  onClose,
  onAssign,
  openAssignments,
  onAddToOpen,
  onEditOpen,
}) => {
  const { t } = useTranslation();
  const visibleRosters = rosters.filter((r) => !r.loadError);
  const [kind, setKind] = useState<AssignKind>(
    canCollectWork ? defaultKind : 'resource'
  );
  const [classes, setClasses] = useState<AssignClassesValue>(() => ({
    classIds: initialRosterIds.filter((id) =>
      visibleRosters.some((r) => r.id === id)
    ),
    studentsByClass: {},
  }));
  const [targeting, setTargeting] = useState<AssignTargetingValue>(
    EMPTY_ASSIGN_TARGETING_VALUE
  );
  const bellWindow = periodAccess?.bellWindow;
  const {
    when,
    setWhen,
    remember: rememberWhen,
  } = useAssignWhen('gl', () =>
    defaultWhenValue({
      activity: 'gl',
      bellAvailable: !!bellWindow,
      manualAvailable: true,
    })
  );
  const [modificationsOpen, setModificationsOpen] = useState(false);
  const audienceState = useAssignAudience();
  const staff = audienceState.audience === 'staff';

  const openCheck = useAssignOpenCheck(
    staff || !onAddToOpen ? null : openAssignments,
    visibleRosters,
    classes,
    undefined,
    { onEdit: onEditOpen, noun: 'activity', editLabel: 'Edit students' }
  );

  const picked = staff
    ? []
    : visibleRosters.filter((r) => classes.classIds.includes(r.id));
  const ctx = { kind };
  const whenVariant = kind === 'resource' ? 'available' : 'when';

  const timedStudents = useStudentsToTime(classes, visibleRosters, staff);
  const backwards = whenBackwards(
    when,
    picked,
    bellWindow,
    kind,
    undefined,
    timedStudents
  );
  const handleAssign = async () => {
    const { targeting: resolved, dueAtByRosterId } = applyWhen(
      { ...targeting, availability: when.availability },
      {
        mode: when.mode,
        manualAvailable: !staff,
        rosters: picked,
        bellWindow,
        workKind: { default: kind, locked: true },
        students: timedStudents,
      }
    );
    if (!staff && kind === 'work') rememberWhen(when);
    await onAssign({
      classes: staff ? { classIds: [], studentsByClass: {} } : classes,
      targeting: staff ? { ...resolved, periodPlan: undefined } : resolved,
      manualStart: !staff && kind === 'work' && when.mode === 'manual',
      audience: audienceState.audience,
      ...(!staff && dueAtByRosterId ? { dueAtByRosterId } : {}),
    });
  };

  const steps: AssignStepDef[] = getAssignSteps('gl', ctx).map((id) => {
    const stepTitle = getAssignStepTitle(id, 'gl', ctx);
    if (id === 'classes') {
      return withAudienceSwitch(
        {
          id,
          title: stepTitle,
          value: formatClassesValue(classes, visibleRosters),
          body: (
            <div className="space-y-3">
              <ClassChecklist
                open={openCheck.checklist}
                rosters={visibleRosters}
                value={classes}
                onChange={setClasses}
              />
              <StudentPickMenu
                rosters={visibleRosters}
                value={classes}
                onChange={setClasses}
              />
              {picked.length > 0 && (
                <ModificationsLink
                  rosters={visibleRosters}
                  selectedRosterIds={classes.classIds}
                  value={targeting}
                  onOpen={() => setModificationsOpen(true)}
                />
              )}
            </div>
          ),
        },
        audienceState
      );
    }
    return {
      id,
      title: stepTitle,
      value: formatWhenValue(when, {
        variant: whenVariant,
        rosterCount: picked.length,
        manualAvailable: !staff,
        students: timedStudents,
        t,
      }),
      body: (
        <AssignWhenStep
          value={when}
          onChange={setWhen}
          variant={whenVariant}
          rosters={picked}
          periodAccess={periodAccess}
          manualAvailable={!staff}
          perClass
          students={timedStudents}
        />
      ),
    };
  });

  return (
    <AssignStepper
      isOpen
      onClose={onClose}
      title={title}
      topSwitch={
        canCollectWork ? (
          <AssignTopSwitch
            value={kind}
            onChange={setKind}
            options={KIND_SWITCH_OPTIONS}
            ariaLabel="Student work"
            anchor={tourAttr('gl-assign.kind-switch')}
          />
        ) : undefined
      }
      steps={steps}
      submitLabel="Assign"
      joining={openCheck.joining}
      liveAlert={openCheck.liveAlert}
      onSubmit={() =>
        openCheck.joinTarget && onAddToOpen
          ? onAddToOpen(openCheck.joinTarget.id, openCheck.classIds)
          : handleAssign()
      }
      disabled={openCheck.pickedOpen || (!openCheck.joining && backwards)}
      disabledReason={
        openCheck.pickedOpen
          ? ALREADY_ASSIGNED_REASON
          : backwards
            ? t(
                'assignAvailability.closesBeforeOpens',
                'Closes before it opens.'
              )
            : undefined
      }
      overlayView={
        modificationsOpen ? (
          <ModificationsView
            activityTitle={title}
            rosters={visibleRosters}
            selectedRosterIds={classes.classIds}
            value={targeting}
            onChange={setTargeting}
            onBack={() => setModificationsOpen(false)}
            quizMode={false}
          />
        ) : undefined
      }
    />
  );
};
