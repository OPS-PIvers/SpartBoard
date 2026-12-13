// Video Activity on the assign stepper: pacing switch, Classes, When, rule steps, Sharing (docs/plans/shipped/ASSIGN_STEPPER.md D4).
import { useAssignWhen } from '@/hooks/useLastAssignWhen';
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Play } from 'lucide-react';
import type {
  AssignmentAudience,
  ClassRoster,
  Plc,
  StudentTargetRef,
  VideoActivitySessionMode,
} from '@/types';
import {
  EMPTY_ASSIGN_TARGETING_VALUE,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';
import { applyWhen } from '@/utils/assignAvailability';
import type { AssignPeriodAccessContext } from '../AssignPeriodAccessSection';
import { AssignStepper } from './AssignStepper';
import { AssignTopSwitch } from './AssignTopSwitch';
import { PACING_SWITCH_OPTIONS } from './assignTopSwitchOptions';
import {
  getAssignStepTitle,
  getAssignSteps,
  type AssignStepDef,
  type AssignStepId,
} from './assignSteps';
import { ClassChecklist } from './ClassChecklist';
import {
  ALREADY_ASSIGNED_REASON,
  useAssignOpenCheck,
  type AssignOpenProps,
} from './assignOpenCheck';
import { useAssignAudience, withAudienceSwitch } from './assignAudience';
import { StudentPickMenu } from './StudentPickMenu';
import {
  formatClassesValue,
  type AssignClassesValue,
} from './assignClassesValue';
import { initialClassesValue } from './VideoAssignStepper.helpers';
import { ModificationsLink, ModificationsView } from './ModificationsView';
import { AssignWhenStep } from './AssignWhenStep';
import { useStudentsToTime } from './useStudentsToTime';
import {
  defaultWhenValue,
  formatWhenValue,
  whenBackwards,
} from './assignWhenValue';
import { SharingStep } from './SharingStep';
import {
  formatSharingValue,
  isSharingStepAvailable,
  resolveSharingPlc,
  type SharingStepValue,
} from './SharingStep.format';
import { tourAttr } from '@/config/tourAnchors';
import { videoRuleStepDefs } from './videoRuleStepDefs';
import { useQuizRuleGates } from './QuizRuleStepGates';
import {
  VIDEO_ANSWER_ROWS_READY,
  type VideoAssignRules,
} from './VideoRuleStepValues';

export interface VideoAssignStepperResult {
  pacing: VideoActivitySessionMode;
  /** Picked classes; live keeps one class and no student picks. */
  classes: AssignClassesValue;
  /** Modifications plus the resolved When (windows, or the Manual period plan). */
  targeting: AssignTargetingValue;
  /** Manual: every class starts closed until the teacher starts it. */
  manualStart: boolean;
  /** Each picked class's own due date by roster id, when the classes differ. */
  dueAtByRosterId?: Record<string, number>;
  /** The PLC to share results with, or null. */
  plc: Plc | null;
  /** The assignment's rules; null for a live run. */
  rules: VideoAssignRules | null;
  /** Staff: no classes; the link needs district Google sign-in. Self-paced only. */
  audience: AssignmentAudience;
}

export interface VideoAssignStepperProps {
  onClose: () => void;
  title: string;
  rosters: ClassRoster[];
  periodAccess?: AssignPeriodAccessContext;
  plcs: readonly Plc[];
  /** `video-activity-live`: shows the pacing switch. */
  canAssignLive: boolean;
  /** Last-used pacing (D12); null falls back to self-paced. */
  lastPacing: VideoActivitySessionMode | null;
  initialClassIds: string[];
  /** A make-up assign's students; sorted into their classes. */
  initialStudents?: StudentTargetRef[];
  error?: string | null;
  /** Prefill for the rule steps. */
  initialRules: VideoAssignRules;
  onSubmit: (result: VideoAssignStepperResult) => Promise<void>;
  openAssignments?: AssignOpenProps['openAssignments'];
  onAddToOpen?: AssignOpenProps['onAddToOpen'];
  onEditOpen?: AssignOpenProps['onEditOpen'];
}

export const VideoAssignStepper: React.FC<VideoAssignStepperProps> = ({
  onClose,
  title,
  rosters,
  periodAccess,
  plcs,
  canAssignLive,
  lastPacing,
  initialClassIds,
  initialStudents,
  error,
  initialRules,
  onSubmit,
  openAssignments,
  onAddToOpen,
  onEditOpen,
}) => {
  const { pageProtectionsOn } = useQuizRuleGates();
  const { t } = useTranslation();
  const visibleRosters = useMemo(
    () => rosters.filter((r) => !r.loadError),
    [rosters]
  );
  // null until the teacher picks, so a last-used value that loads late still applies.
  const [pickedPacing, setPickedPacing] =
    useState<VideoActivitySessionMode | null>(null);
  const pacing: VideoActivitySessionMode = canAssignLive
    ? (pickedPacing ?? lastPacing ?? 'student')
    : 'student';
  const live = pacing === 'teacher';

  const [classesState, setClasses] = useState<AssignClassesValue>(() =>
    initialClassesValue(rosters, initialClassIds, initialStudents)
  );
  const audienceState = useAssignAudience();
  const staff = !live && audienceState.audience === 'staff';
  // Live is one whole class (D5a); Staff has none.
  const classes: AssignClassesValue = staff
    ? { classIds: [], studentsByClass: {} }
    : live
      ? { classIds: classesState.classIds.slice(0, 1), studentsByClass: {} }
      : classesState;
  const timedStudents = useStudentsToTime(classes, rosters, staff || live);
  const pickedRosters = visibleRosters.filter((r) =>
    classes.classIds.includes(r.id)
  );

  const {
    when,
    setWhen,
    remember: rememberWhen,
  } = useAssignWhen('video', () =>
    defaultWhenValue({
      activity: 'video',
      bellAvailable: !!periodAccess,
      manualAvailable: true,
    })
  );
  const [targeting, setTargeting] = useState<AssignTargetingValue>(
    EMPTY_ASSIGN_TARGETING_VALUE
  );
  const [sharing, setSharing] = useState<SharingStepValue>({
    plcMode: false,
    plcId: '',
  });
  const [modsOpen, setModsOpen] = useState(false);
  // null until the teacher edits a rule, so a last-used value that loads late still applies.
  const [pickedRules, setRules] = useState<VideoAssignRules | null>(null);
  // Live keeps today's rules (one attempt), so the steps are self-paced only.
  const rules = !live ? (pickedRules ?? initialRules) : null;

  const sharingOn = isSharingStepAvailable(plcs, 'work');
  const sharedPlc = sharing.plcMode ? resolveSharingPlc(sharing, plcs) : null;
  const plcMissing = sharingOn && sharing.plcMode && !sharedPlc;

  const ctx = {
    kind: 'work' as const,
    live,
    inPlc: sharingOn,
    rules: !!rules,
    videoAnswerRows: VIDEO_ANSWER_ROWS_READY,
  };
  const ruleDefs = new Map(
    rules
      ? videoRuleStepDefs({
          value: rules,
          onChange: setRules,
          pageProtectionsOn,
        }).map((d) => [d.id, d])
      : []
  );
  const variant = live ? 'live' : 'when';
  const openCheck = useAssignOpenCheck(
    live || staff || !onAddToOpen ? null : openAssignments,
    visibleRosters,
    classes,
    'student',
    { onEdit: onEditOpen, noun: 'video activity', editLabel: 'Edit students' }
  );

  const bodies: Record<AssignStepId, () => AssignStepDef | null> = {
    modifications: () => null,
    wall: () => null,
    classes: () => ({
      id: 'classes',
      title: getAssignStepTitle('classes', 'video', ctx),
      value: formatClassesValue(classes, visibleRosters),
      body: (
        <div className="space-y-3">
          <ClassChecklist
            rosters={visibleRosters}
            value={classes}
            onChange={setClasses}
            singleSelect={live}
            open={openCheck.checklist}
          />
          {!live && (
            <>
              <StudentPickMenu
                rosters={visibleRosters}
                value={classes}
                onChange={setClasses}
              />
              <ModificationsLink
                rosters={visibleRosters}
                selectedRosterIds={classes.classIds}
                value={targeting}
                onOpen={() => setModsOpen(true)}
              />
            </>
          )}
        </div>
      ),
    }),
    when: () => ({
      id: 'when',
      title: getAssignStepTitle('when', 'video', ctx),
      value: formatWhenValue(when, {
        variant,
        rosterCount: pickedRosters.length,
        manualAvailable: !staff,
        students: timedStudents,
        t,
      }),
      body: (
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
    }),
    sharing: () => ({
      id: 'sharing',
      title: getAssignStepTitle('sharing', 'video', ctx),
      value: formatSharingValue(sharing, { plcs }),
      body: <SharingStep value={sharing} onChange={setSharing} plcs={plcs} />,
    }),
    attempts: () => ruleDefs.get('attempts') ?? null,
    integrity: () => ruleDefs.get('integrity') ?? null,
    feedback: () => ruleDefs.get('feedback') ?? null,
    video: () => ruleDefs.get('video') ?? null,
    check: () => null,
    speak: () => null,
    study: () => null,
    sheets: () => null,
    written: () => null,
    writing: () => null,
    cards: () => null,
  };
  const steps = getAssignSteps('video', ctx)
    .map((id) => bodies[id]())
    .filter((s): s is AssignStepDef => s !== null)
    .map((s) =>
      s.id === 'classes' && !live ? withAudienceSwitch(s, audienceState) : s
    );

  const backwards =
    !live &&
    whenBackwards(
      when,
      pickedRosters,
      periodAccess?.bellWindow,
      undefined,
      undefined,
      timedStudents
    );
  const submit = async () => {
    const manualStart = !live && !staff && when.mode === 'manual';
    const applied = live
      ? { targeting: EMPTY_ASSIGN_TARGETING_VALUE }
      : staff
        ? applyWhen(
            {
              ...EMPTY_ASSIGN_TARGETING_VALUE,
              availability: when.availability,
            },
            {
              mode: when.mode,
              manualAvailable: false,
              rosters: [],
              bellWindow: undefined,
            }
          )
        : applyWhen(
            { ...targeting, availability: when.availability },
            {
              mode: when.mode,
              manualAvailable: true,
              rosters: pickedRosters,
              bellWindow: periodAccess?.bellWindow,
              students: timedStudents,
            }
          );
    if (!live && !staff) rememberWhen(when);
    await onSubmit({
      pacing,
      classes,
      targeting: applied.targeting,
      manualStart,
      ...('dueAtByRosterId' in applied && applied.dueAtByRosterId
        ? { dueAtByRosterId: applied.dueAtByRosterId }
        : {}),
      plc: sharedPlc,
      rules,
      audience: staff ? 'staff' : 'students',
    });
  };

  const topSwitch =
    canAssignLive || error ? (
      <div className="space-y-3">
        {canAssignLive && (
          <AssignTopSwitch
            value={pacing}
            onChange={setPickedPacing}
            options={PACING_SWITCH_OPTIONS}
            ariaLabel="Pacing"
            anchor={tourAttr('assign-top.pacing')}
          />
        )}
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-brand-red-primary/30 bg-brand-red-lighter/40 px-3 py-2 text-sm font-medium text-brand-red-dark">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>
    ) : undefined;

  return (
    <AssignStepper
      isOpen
      onClose={onClose}
      title={title}
      topSwitch={topSwitch}
      steps={steps}
      submitLabel={live ? 'Start live' : 'Assign'}
      submitIcon={live ? Play : undefined}
      joining={openCheck.joining}
      liveAlert={openCheck.liveAlert}
      onSubmit={() =>
        openCheck.joinTarget && onAddToOpen
          ? onAddToOpen(openCheck.joinTarget.id, openCheck.classIds)
          : submit()
      }
      disabled={
        openCheck.pickedOpen ||
        (!openCheck.joining && (plcMissing || backwards))
      }
      disabledReason={
        openCheck.pickedOpen
          ? ALREADY_ASSIGNED_REASON
          : plcMissing
            ? 'Pick a PLC to share with'
            : backwards
              ? t(
                  'assignAvailability.closesBeforeOpens',
                  'Closes before it opens.'
                )
              : undefined
      }
      overlayView={
        modsOpen && !live ? (
          <ModificationsView
            activityTitle={title}
            rosters={visibleRosters}
            selectedRosterIds={classes.classIds}
            value={targeting}
            onChange={setTargeting}
            onBack={() => setModsOpen(false)}
            quizMode={false}
            pageProtectionsAvailable
          />
        ) : undefined
      }
    />
  );
};
