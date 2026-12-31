import React, { useContext, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAssignWhen } from '@/hooks/useLastAssignWhen';
import { AssignStepper } from '@/components/common/library/assignStepper/AssignStepper';
import {
  getAssignSteps,
  getAssignStepTitle,
  type AssignStepDef,
  type AssignStepId,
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
  defaultWhenValue,
  formatWhenValue,
  whenBackwards,
} from '@/components/common/library/assignStepper/assignWhenValue';
import {
  WritingIntegrityStep,
  WritingRulesStep,
} from '@/components/common/library/assignStepper/WritingAssignSteps';
import {
  DEFAULT_WRITING_INTEGRITY,
  DEFAULT_WRITING_RULES,
  formatWritingIntegrityValue,
  formatWritingRulesValue,
  type WritingIntegrityValue,
  type WritingRulesValue,
} from '@/components/common/library/assignStepper/writingAssignValues';
import { useQuizRuleGates } from '@/components/common/library/assignStepper/QuizRuleStepGates';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { applyWhen } from '@/utils/assignAvailability';
import { AuthContext } from '@/context/AuthContextValue';
import { QUIZ_READ_ALOUD_FEATURE } from '@/config/quizReadAloud';
import { SPEECH_TO_TEXT_FEATURE } from '@/utils/speechToText/types';
import { buildPeriodGate } from '@/utils/periodPlan';
import {
  EMPTY_ASSIGN_TARGETING_VALUE,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';
import { rosterHasSsoClass } from '@/components/widgets/Flashcards/utils/flashcardAssign';
import {
  buildWritingAssignSubmission,
  type WritingAssignSubmission,
} from '@/utils/writingAssign';
import type { ClassRoster, WritingAssignmentDefinition } from '@/types';

export interface WritingAssignStepperProps {
  isOpen: boolean;
  item: WritingAssignmentDefinition;
  rosters: ClassRoster[];
  onClose: () => void;
  onAssign: (submission: WritingAssignSubmission) => Promise<boolean | void>;
  openAssignments?: AssignOpenProps['openAssignments'];
  onEditOpen?: AssignOpenProps['onEditOpen'];
}

const CTX = { kind: 'work' as const };

export const WritingAssignStepper: React.FC<WritingAssignStepperProps> = ({
  isOpen,
  item,
  rosters,
  onClose,
  onAssign,
  openAssignments,
  onEditOpen,
}) => {
  const { t } = useTranslation();
  const auth = useContext(AuthContext);
  const gates = useQuizRuleGates();
  const readAloudAvailable =
    auth?.canAccessFeature?.(QUIZ_READ_ALOUD_FEATURE) === true;
  const [classes, setClasses] = useState<AssignClassesValue>({
    classIds: [],
    studentsByClass: {},
  });
  const { when, setWhen } = useAssignWhen(
    'writing',
    () =>
      defaultWhenValue({
        activity: 'writing',
        bellAvailable: false,
        manualAvailable: true,
      }),
    { manualDue: true }
  );
  const [targeting, setTargeting] = useState<AssignTargetingValue>(
    EMPTY_ASSIGN_TARGETING_VALUE
  );
  const [showMods, setShowMods] = useState(false);
  const [rules, setRules] = useState<WritingRulesValue>(DEFAULT_WRITING_RULES);
  const [integrity, setIntegrity] = useState<WritingIntegrityValue>(
    DEFAULT_WRITING_INTEGRITY
  );

  const picked = useMemo(
    () =>
      rosters.filter((r) => !r.loadError && classes.classIds.includes(r.id)),
    [rosters, classes.classIds]
  );
  const openCheck = useAssignOpenCheck(
    openAssignments,
    rosters.filter((r) => !r.loadError),
    classes,
    undefined,
    { onEdit: onEditOpen, noun: 'writing assignment', editLabel: 'Monitor' }
  );
  const timedStudents = useStudentsToTime(classes, rosters);
  const disabledReason = openCheck.pickedOpen
    ? ALREADY_ASSIGNED_REASON
    : !picked.some(rosterHasSsoClass)
      ? 'Select at least one ClassLink class.'
      : whenBackwards(when, picked, undefined, 'work', undefined, timedStudents)
        ? t('assignAvailability.closesBeforeOpens', 'Closes before it opens.')
        : undefined;

  const bodies: Partial<
    Record<AssignStepId, { value: string; body: React.ReactNode }>
  > = {
    classes: {
      value: formatClassesValue(classes, rosters),
      body: (
        <div className="space-y-3">
          <ClassChecklist
            rosters={rosters}
            value={classes}
            onChange={setClasses}
            open={openCheck.checklist}
            anchor={tourTypeAttr('writing.stepper-class-picker', 'writing')}
            rowAnchor={(_classId, rowIndex) =>
              tourFieldAttr(
                'writing.stepper-class-row',
                'writing',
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
                'writing.stepper-student-menu',
                'writing',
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
    },
    when: {
      value: formatWhenValue(when, {
        variant: 'when',
        rosterCount: picked.length,
        manualAvailable: true,
        students: timedStudents,
        t,
      }),
      body: (
        <AssignWhenStep
          value={when}
          onChange={setWhen}
          variant="when"
          rosters={picked}
          manualAvailable
          perClass
          students={timedStudents}
        />
      ),
    },
    writing: {
      value: formatWritingRulesValue(rules),
      body: (
        <WritingRulesStep
          value={rules}
          onChange={setRules}
          readAloudAvailable={readAloudAvailable}
        />
      ),
    },
    integrity: {
      value: formatWritingIntegrityValue(integrity),
      body: <WritingIntegrityStep value={integrity} onChange={setIntegrity} />,
    },
  };

  const steps: AssignStepDef[] = getAssignSteps('writing', CTX).flatMap(
    (id) => {
      const step = bodies[id];
      return step
        ? [{ id, title: getAssignStepTitle(id, 'writing', CTX), ...step }]
        : [];
    }
  );

  const handleSubmit = async () => {
    const resolved = applyWhen(
      { ...targeting, availability: when.availability },
      {
        mode: when.mode,
        manualAvailable: true,
        rosters: picked,
        bellWindow: undefined,
        workKind: { default: 'work', locked: true },
        students: timedStudents,
      }
    );
    const periodGate = buildPeriodGate({
      plan: resolved.targeting.periodPlan,
      rosters: picked,
      sharedWindow: resolved.targeting,
      bellWindow: undefined,
      manualStart: when.mode === 'manual',
    });
    await onAssign(
      buildWritingAssignSubmission({
        itemId: item.id,
        rosters,
        classes,
        targeting: resolved.targeting,
        dueAtByRosterId: resolved.dueAtByRosterId,
        periodGate,
        settings: {
          ...rules,
          readAloudAll: readAloudAvailable && rules.readAloudAll,
          timeLimitMinutes: gates.timeLimitOn ? rules.timeLimitMinutes : null,
          ...integrity,
          ...(gates.pageProtectionsOn
            ? {}
            : { focusLevel: undefined, blockPrint: false }),
          ...(gates.schoolProfileOn ? { requireSchoolProfile: true } : {}),
        },
      })
    );
  };

  const title = item.title || 'Untitled writing assignment';
  return (
    <AssignStepper
      isOpen={isOpen}
      onClose={onClose}
      liveAlert={openCheck.liveAlert}
      title={title}
      steps={steps}
      submitLabel="Assign"
      onSubmit={handleSubmit}
      disabled={disabledReason !== undefined}
      disabledReason={disabledReason}
      zIndex="z-dialog"
      overlayView={
        showMods ? (
          <ModificationsView
            activityTitle={title}
            rosters={rosters}
            selectedRosterIds={classes.classIds}
            value={targeting}
            onChange={setTargeting}
            onBack={() => setShowMods(false)}
            quizMode={false}
            writingMode
            pageProtectionsAvailable
            readAloudAvailable={readAloudAvailable}
            speechToTextAvailable={
              auth?.canAccessFeature?.(SPEECH_TO_TEXT_FEATURE) === true
            }
          />
        ) : undefined
      }
    />
  );
};
