// Mini App's assign dialog on the stepper: name, Students submit work / Study resource, Classes, When (docs/plans/shipped/ASSIGN_STEPPER.md D20).
import { TextField } from '@/components/common/TextField';
import { useAssignWhen } from '@/hooks/useLastAssignWhen';
import React, { useState } from 'react';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { useTranslation } from 'react-i18next';
import type { ClassRoster } from '@/types';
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
import { AssignStandardsStep } from '@/components/common/library/assignStepper/AssignStandardsStep';
import { formatStandardsValue } from '@/components/common/library/assignStepper/assignStandardsValue';
import type { GradebookTargetTag } from '@/utils/gradebook/gradebookCore';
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
import {
  ModificationsLink,
  ModificationsView,
} from '@/components/common/library/assignStepper/ModificationsView';
import type { AssignPeriodAccessContext } from '@/components/common/library/AssignPeriodAccessSection';
import {
  EMPTY_ASSIGN_TARGETING_VALUE,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';
import type { MiniAppStepperChoices } from '../miniAppStepperAssign';
import { MiniAppResultsStep } from './MiniAppResultsStep';
import {
  formatMiniAppResultsChoice,
  type MiniAppResultsChoice,
} from '@/utils/miniAppResults';

export interface MiniAppAssignStepperProps {
  appTitle: string;
  assignmentName: string;
  onNameChange: (name: string) => void;
  rosters: ClassRoster[];
  /** The teacher's last classes for this app. */
  initialClassIds: string[];
  /** Study resource unless the teacher picks otherwise. */
  defaultKind: AssignKind;
  periodAccess?: AssignPeriodAccessContext;
  submitting: boolean;
  onSubmit: (
    choices: MiniAppStepperChoices,
    results?: MiniAppResultsChoice
  ) => Promise<void>;
  onClose: () => void;
  /** Mini App results on: adds the Attempts and results step for submitted work. */
  resultsDefault?: MiniAppResultsChoice;
  openAssignments?: AssignOpenProps['openAssignments'];
  onAddToOpen?: AssignOpenProps['onAddToOpen'];
  /** False when the app's code has no way to send results: only Study resource can be picked. */
  canSubmit?: boolean;
}

export const NO_SUBMIT_REASON =
  'This app has no way to collect results. Assign it as a study resource.';

export const MiniAppAssignStepper: React.FC<MiniAppAssignStepperProps> = ({
  appTitle,
  assignmentName,
  onNameChange,
  rosters,
  initialClassIds,
  defaultKind,
  periodAccess,
  submitting,
  onSubmit,
  onClose,
  resultsDefault,
  openAssignments,
  onAddToOpen,
  canSubmit = true,
}) => {
  const { t } = useTranslation();
  const [kind, setKind] = useState<AssignKind>(
    canSubmit ? defaultKind : 'resource'
  );
  const kindOptions = canSubmit
    ? KIND_SWITCH_OPTIONS
    : KIND_SWITCH_OPTIONS.map((o) =>
        o.value === 'work'
          ? { ...o, disabled: true, title: NO_SUBMIT_REASON }
          : o
      );
  const [classes, setClasses] = useState<AssignClassesValue>(() => ({
    classIds: initialClassIds.filter((id) => rosters.some((r) => r.id === id)),
    studentsByClass: {},
  }));
  const {
    when,
    setWhen,
    remember: rememberWhen,
  } = useAssignWhen('miniapp', () =>
    defaultWhenValue({
      activity: 'miniapp',
      bellAvailable: !!periodAccess,
      manualAvailable: true,
    })
  );
  const [targeting, setTargeting] = useState<AssignTargetingValue>(
    EMPTY_ASSIGN_TARGETING_VALUE
  );
  const [showMods, setShowMods] = useState(false);
  const [standards, setStandards] = useState<GradebookTargetTag[]>([]);
  const [results, setResults] = useState<MiniAppResultsChoice | undefined>(
    resultsDefault
  );
  const resultsStepOn = !!results && kind === 'work';
  const audienceState = useAssignAudience();
  const staff = audienceState.audience === 'staff';

  const openCheck = useAssignOpenCheck(
    staff || !onAddToOpen ? null : openAssignments,
    rosters.filter((r) => !r.loadError),
    classes,
    kind
  );

  const pickedRosters = staff
    ? []
    : rosters.filter((r) => classes.classIds.includes(r.id));
  const variant = kind === 'resource' ? 'available' : 'when';
  const ctx = { kind, standards: kind === 'work' && !staff };
  const nameMissing = assignmentName.trim().length === 0;
  const timedStudents = useStudentsToTime(classes, rosters, staff);
  const backwards = whenBackwards(
    when,
    pickedRosters,
    periodAccess?.bellWindow,
    kind,
    undefined,
    timedStudents
  );

  const bodies: Record<'classes' | 'when' | 'standards', React.ReactNode> = {
    classes: (
      <div className="space-y-3">
        <ClassChecklist
          rosters={rosters}
          value={classes}
          onChange={setClasses}
          open={openCheck.checklist}
          anchor={tourTypeAttr('mini-app.stepper-class-picker', 'miniApp')}
          rowAnchor={(_classId, rowIndex) =>
            tourFieldAttr(
              'mini-app.stepper-class-row',
              'miniApp',
              `row-${rowIndex + 1}`
            )
          }
        />
        <StudentPickMenu
          rosters={rosters}
          value={classes}
          onChange={setClasses}
          rowAnchor={(_classId, rowIndex) =>
            tourFieldAttr(
              'mini-app.stepper-student-menu',
              'miniApp',
              `row-${rowIndex + 1}`
            )
          }
        />
        <ModificationsLink
          rosters={rosters}
          selectedRosterIds={classes.classIds}
          value={targeting}
          onOpen={() => setShowMods(true)}
        />
      </div>
    ),
    when: (
      <AssignWhenStep
        value={when}
        onChange={setWhen}
        variant={variant}
        rosters={pickedRosters}
        periodAccess={periodAccess}
        manualAvailable={!staff}
        perClass
        students={timedStudents}
      />
    ),
    standards: (
      <AssignStandardsStep value={standards} onChange={setStandards} />
    ),
  };
  const values = {
    classes: formatClassesValue(classes, rosters),
    when: formatWhenValue(when, {
      variant,
      rosterCount: pickedRosters.length,
      manualAvailable: !staff,
      students: timedStudents,
      t,
    }),
    standards: formatStandardsValue(standards),
  };
  const steps: AssignStepDef[] = getAssignSteps('miniapp', ctx)
    .filter(
      (id): id is 'classes' | 'when' | 'standards' =>
        id === 'classes' || id === 'when' || id === 'standards'
    )
    .map((id) => {
      const step: AssignStepDef = {
        id,
        title: getAssignStepTitle(id, 'miniapp', ctx),
        value: values[id],
        body: bodies[id],
      };
      return id === 'classes' ? withAudienceSwitch(step, audienceState) : step;
    });
  if (resultsStepOn && results) {
    // Standards stays last, after the rules.
    const at = steps.findIndex((step) => step.id === 'standards');
    steps.splice(at < 0 ? steps.length : at, 0, {
      id: 'attempts',
      title: 'Attempts and results',
      value: formatMiniAppResultsChoice(results),
      body: <MiniAppResultsStep value={results} onChange={setResults} />,
    });
  }

  const topSwitch = (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <label
          htmlFor="miniapp-assignment-name"
          className="block text-sm font-bold text-brand-blue-dark"
        >
          Assignment Name
        </label>
        <TextField
          id="miniapp-assignment-name"
          anchor={tourTypeAttr('mini-app.session-name', 'miniApp')}
          value={assignmentName}
          onChange={onNameChange}
          placeholder="1st period"
        />
      </div>
      <AssignTopSwitch
        value={kind}
        onChange={setKind}
        options={kindOptions}
        ariaLabel="Student work"
        anchor={tourTypeAttr('mini-app.stepper-kind-switch', 'miniApp')}
      />
    </div>
  );

  return (
    <AssignStepper
      isOpen
      onClose={onClose}
      title={appTitle}
      topSwitch={topSwitch}
      steps={steps}
      submitLabel="Assign"
      submitting={submitting}
      joining={openCheck.joining}
      disabled={
        openCheck.pickedOpen ||
        (!openCheck.joining && (nameMissing || backwards))
      }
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
      onSubmit={() => {
        if (openCheck.joinTarget && onAddToOpen)
          return onAddToOpen(openCheck.joinTarget.id, openCheck.classIds);
        if (!staff && variant === 'when') rememberWhen(when);
        return onSubmit(
          staff
            ? {
                kind,
                classes: { classIds: [], studentsByClass: {} },
                when,
                targeting: EMPTY_ASSIGN_TARGETING_VALUE,
                audience: 'staff',
              }
            : {
                kind,
                classes,
                when,
                targeting,
                students: timedStudents,
                ...(kind === 'work' && standards.length > 0
                  ? { standards }
                  : {}),
              },
          resultsStepOn ? results : undefined
        );
      }}
      overlayView={
        showMods ? (
          <ModificationsView
            activityTitle={appTitle}
            rosters={rosters}
            selectedRosterIds={classes.classIds}
            value={targeting}
            onChange={setTargeting}
            onBack={() => setShowMods(false)}
            quizMode={false}
          />
        ) : undefined
      }
    />
  );
};
