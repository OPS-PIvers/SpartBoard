import { GoogleDriveService } from '@/utils/googleDriveService';
import React, { useContext, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  ClassRoster,
  Plc,
  QuizBehaviorSettings,
  StudentOverride,
} from '@/types';
import type { LucideIcon } from 'lucide-react';
import {
  studentTargetRefKey,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';
import type { QuizHandRaiseMode } from '@/utils/quizHandRaise';
import type { AssignPasswordsValue } from '@/utils/quizPasswords';
import type { AssignPeriodAccessContext } from '@/components/common/library/AssignPeriodAccessSection';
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
import { type ModificationsQuizContext } from '@/components/common/library/assignStepper/ModificationsView';
import { AssignWhenStep } from '@/components/common/library/assignStepper/AssignWhenStep';
import { useStudentsToTime } from '@/components/common/library/assignStepper/useStudentsToTime';
import {
  formatWhenValue,
  whenBackwards,
  type AssignWhenValue,
} from '@/components/common/library/assignStepper/assignWhenValue';
import { useQuizRuleGates } from '@/components/common/library/assignStepper/QuizRuleStepGates';
import { quizRuleStepDefs } from '@/components/common/library/assignStepper/quizRuleStepDefs';
import { SharingStep } from '@/components/common/library/assignStepper/SharingStep';
import { WrittenAnswersStep } from '@/components/common/library/assignStepper/WrittenAnswersStep';
import {
  HandRaiseRow,
  ReadAloudRow,
} from '@/components/common/library/assignStepper/QuizFeedbackStep';
import { formatWrittenAnswersValue } from '@/components/common/library/assignStepper/WrittenAnswersStep.format';
import { AlertCircle, Printer } from 'lucide-react';
import { AuthContext } from '@/context/AuthContextValue';
import { clampQuizTimeLimitMinutes } from '@/utils/quizTimeLimit';
import { languageDisplayLabel } from '@/utils/languageDisplayLabel';
import {
  countUnresolvableStudents,
  formatModificationsValue,
  modificationClassGroups,
  modificationRows,
} from '@/components/common/library/assignStepper/ModificationsView.helpers';
import { SkipStudentsRow } from '@/components/common/library/assignStepper/SkipStudentsRow';
import { ModificationGroupsStep } from '@/components/common/library/assignStepper/ModificationGroupsStep';
import {
  editedOverrides,
  groupRulesOf,
  formatModificationGroupsValue,
  newModificationGroup,
  overridesFromGroups,
  printedGroupPicks,
  rowsInClasses,
  standingDriveFileIds,
  standingByKey,
  withChangedStanding,
  withStandingGroups,
  type ModificationGroup,
  type PrintedGroupPick,
} from '@/components/common/library/assignStepper/modificationGroups';
import { tourTypeAttr } from '@/config/tourAnchors';
import {
  withAudienceSwitch,
  type AssignAudienceState,
} from '@/components/common/library/assignStepper/assignAudience';
import {
  formatSharingValue,
  isSharingStepAvailable,
  PICK_A_PLC,
  sharingNeedsPlc,
  type SharingStepValue,
} from '@/components/common/library/assignStepper/SharingStep.format';

export interface QuizAssignStepperProps {
  title: string;
  rosters: ClassRoster[];
  classes: AssignClassesValue;
  onClassesChange: (next: AssignClassesValue) => void;
  when: AssignWhenValue;
  onWhenChange: (next: AssignWhenValue) => void;
  behavior: QuizBehaviorSettings;
  onBehaviorChange: (next: QuizBehaviorSettings) => void;
  modifications?: {
    targeting: AssignTargetingValue;
    onTargetingChange: (next: AssignTargetingValue) => void;
    quizContext: ModificationsQuizContext;
    hasQuestionTimeLimits?: boolean;
    hasModifiedQuestions?: boolean;
    hasLevel2Questions?: boolean;
  };
  sharing?: {
    value: SharingStepValue;
    onChange: (next: SharingStepValue) => void;
    plcs: readonly Plc[];
  };
  periodAccess?: AssignPeriodAccessContext;
  audience?: AssignAudienceState;
  hasManualGrading: boolean;
  handRaiseMode: QuizHandRaiseMode;
  submitLabel: string;
  written?: React.ComponentProps<typeof WrittenAnswersStep>;
  onAssignOnPaper?: (classes?: AssignClassesValue) => void;
  printedVersionsAvailable?: boolean;
  onClose: () => void;
  onSubmit: (extra: {
    printedGroups: PrintedGroupPick[];
    overridesByKey?: AssignTargetingValue['overridesByKey'];
  }) => void | Promise<void>;
  error?: string | null;
  edit?: QuizAssignStepperEdit;
  openAssignments?: AssignOpenProps['openAssignments'];
  onAddToOpen?: AssignOpenProps['onAddToOpen'];
  onEditOpen?: AssignOpenProps['onEditOpen'];
  passwords?: {
    value: AssignPasswordsValue;
    onChange: (next: AssignPasswordsValue) => void;
  };
}

export interface QuizAssignStepperEdit {
  savedOverrides: Record<string, StudentOverride>;
  savedClassIds: readonly string[];
  servedLocales: readonly string[];
  targetKeys?: ReadonlySet<string>;
  inline?: boolean;
  when: Omit<AssignStepDef, 'id' | 'title'>;
  sharing?: Omit<AssignStepDef, 'id' | 'title'>;
  submitIcon?: LucideIcon;
  disabled?: boolean;
  staff?: boolean;
}

const SELECT_A_CLASS_FIRST = 'Select a class first';

export const QuizAssignStepper: React.FC<QuizAssignStepperProps> = ({
  title,
  rosters,
  classes,
  onClassesChange,
  when,
  onWhenChange,
  behavior,
  onBehaviorChange,
  modifications,
  sharing,
  periodAccess,
  audience,
  hasManualGrading,
  handRaiseMode,
  submitLabel,
  written,
  onAssignOnPaper,
  printedVersionsAvailable = false,
  onClose,
  onSubmit,
  error,
  edit,
  openAssignments,
  onAddToOpen,
  onEditOpen,
  passwords,
}) => {
  const { t } = useTranslation();
  const gates = useQuizRuleGates();
  const [sharingCount, setSharingCount] = useState(0);
  const auth = useContext(AuthContext);
  const groupsOn = !!modifications;
  const usable = rosters.filter((r) => !r.loadError);
  const staff = audience?.audience === 'staff';
  const allRows = modificationRows({ rosters: usable });
  const presetByKey = new Map(
    allRows.map((row) => [row.key, row.defaultOverride] as const)
  );
  const savedClass = new Set(edit?.savedClassIds ?? []);
  const startingRule = (row: { key: string; rosterId: string }) =>
    edit && (row.key in edit.savedOverrides || savedClass.has(row.rosterId))
      ? groupRulesOf(edit.savedOverrides[row.key])
      : presetByKey.get(row.key);
  const reachedRows = (next: AssignClassesValue) =>
    groupsOn && !staff
      ? rowsInClasses(
          modificationRows({
            rosters: usable,
            selectedRosterIds: next.classIds,
          }),
          next,
          usable
        )
          .filter((row) => !edit?.targetKeys || edit.targetKeys.has(row.key))
          .map((row) => {
            const { defaultOverride: _own, ...rest } = row;
            const merged = startingRule(row);
            return merged && Object.keys(merged).length > 0
              ? { ...rest, defaultOverride: merged }
              : rest;
          })
      : [];
  const [seeded, setSeeded] = useState<ReadonlySet<string>>(
    () => new Set(reachedRows(classes).map((row) => row.key))
  );
  const [groups, setGroups] = useState<ModificationGroup[]>(() =>
    withStandingGroups(
      [newModificationGroup()],
      reachedRows(classes),
      new Set()
    )
  );
  const [openedWith] = useState(() => ({ groups, seeded }));
  const everyRow = () =>
    reachedRows({ classIds: usable.map((r) => r.id), studentsByClass: {} });
  const [standing, setStanding] = useState(() => ({
    rosters,
    byKey: standingByKey(everyRow()),
  }));
  if (standing.rosters !== rosters) {
    const rows = everyRow();
    setStanding({ rosters, byKey: standingByKey(rows) });
    setGroups(
      withChangedStanding(
        groups,
        rows.filter((row) => seeded.has(row.key)),
        standing.byKey
      )
    );
  }
  const picked = staff
    ? []
    : usable.filter((r) => classes.classIds.includes(r.id));
  const timedStudents = useStudentsToTime(
    classes,
    usable,
    staff || !!edit || !modifications
  );
  const plcs = sharing?.plcs ?? [];
  const inPlc = !!sharing && isSharingStepAvailable(plcs, 'work');
  const ctx = { kind: 'work' as const, inPlc };
  const needsPlc = !!sharing && inPlc && sharingNeedsPlc(sharing.value, plcs);
  const backwards =
    !edit &&
    whenBackwards(
      staff
        ? {
            ...when,
            availability: { ...when.availability, manualDue: undefined },
          }
        : when,
      picked,
      periodAccess?.bellWindow,
      undefined,
      undefined,
      timedStudents
    );

  const groupRows = reachedRows(classes);
  const pickedKeys = new Set(
    Object.values(classes.studentsByClass).flat().map(studentTargetRefKey)
  );
  const skipRows = groupRows.filter((row) => !pickedKeys.has(row.key));
  const excluded = modifications?.targeting.excludedStudents ?? [];
  const excludedKeys = new Set(excluded.map(studentTargetRefKey));
  const skipped = skipRows
    .filter((row) => excludedKeys.has(row.key))
    .map((row) => row.key);
  const skipOn =
    !edit?.targetKeys &&
    skipRows.length > 0 &&
    auth?.canAccessFeature('quiz-skip-students') === true;
  const setSkipped = (keys: string[]) => {
    if (!modifications) return;
    const shown = new Set(skipRows.map((row) => row.key));
    const next = new Set(keys);
    modifications.onTargetingChange({
      ...modifications.targeting,
      excludedStudents: [
        ...excluded.filter((ref) => !shown.has(studentTargetRefKey(ref))),
        ...skipRows.filter((row) => next.has(row.key)).map((row) => row.ref),
      ],
    });
  };
  const sentRows = groupRows.filter((row) => !skipped.includes(row.key));
  const keepFileIds = new Set([
    ...standingDriveFileIds(allRows),
    ...Object.values(edit?.savedOverrides ?? {}).flatMap((o) =>
      (o.supports ?? []).flatMap((s) => (s.kind === 'drive' ? [s.fileId] : []))
    ),
  ]);
  const sessionMinutes = gates.timeLimitOn
    ? clampQuizTimeLimitMinutes(behavior.sessionOptions.timeLimitMinutes)
    : null;
  const timeLimitLabel =
    sessionMinutes != null || modifications?.hasQuestionTimeLimits
      ? 'Same as class'
      : undefined;
  const withTime = (list: ModificationGroup[]) =>
    timeLimitLabel
      ? list
      : list.map((g) => ({ ...g, time: 'standard' as const }));
  const groupOverrides = (
    list: ModificationGroup[],
    shown: ReadonlySet<string>
  ) =>
    overridesFromGroups(
      printedVersionsAvailable
        ? list
        : list.map((g) => ({ ...g, printed: false })),
      allRows,
      shown
    );
  const applyGroups = (
    next: ModificationGroup[],
    shown: ReadonlySet<string> = seeded
  ) => {
    setGroups(next);
    if (!modifications) return;
    modifications.onTargetingChange({
      ...modifications.targeting,
      overridesByKey: groupOverrides(next, shown),
    });
  };

  const changeClasses = (next: AssignClassesValue) => {
    onClassesChange(next);
    const rows = reachedRows(next);
    if (rows.every((row) => seeded.has(row.key))) return;
    const shown = new Set([...seeded, ...rows.map((row) => row.key)]);
    applyGroups(withStandingGroups(groups, rows, seeded), shown);
    setSeeded(shown);
  };

  const openCheck = useAssignOpenCheck(
    edit || staff || !onAddToOpen ? null : openAssignments,
    usable,
    classes,
    undefined,
    {
      onEdit: onEditOpen,
      noun: 'quiz',
      editLabel: 'Edit students and settings',
    }
  );
  const pickedOpen = openCheck.pickedOpen;

  const bodies: Record<string, Omit<AssignStepDef, 'id' | 'title'>> = {
    classes: {
      value: formatClassesValue(classes, rosters),
      body: (
        <div className="space-y-3">
          <ClassChecklist
            rosters={rosters}
            value={classes}
            onChange={changeClasses}
            open={openCheck.checklist}
          />
          {/* An assignment sent to students with no class has no class to narrow. */}
          {!edit?.targetKeys && (
            <StudentPickMenu
              rosters={usable}
              value={classes}
              onChange={changeClasses}
            />
          )}
        </div>
      ),
    },
    when: edit?.when ?? {
      value: formatWhenValue(when, {
        variant: 'when',
        rosterCount: picked.length,
        manualAvailable: true,
        staff,
        students: timedStudents,
        t,
      }),
      body: (
        <AssignWhenStep
          value={when}
          onChange={onWhenChange}
          variant="when"
          rosters={picked}
          periodAccess={periodAccess}
          manualAvailable
          staff={staff}
          perClass
          students={timedStudents}
        />
      ),
    },
  };
  const ruleSteps = new Map(
    quizRuleStepDefs({
      value: behavior,
      onChange: onBehaviorChange,
      gates,
      hasManualGrading,
      handRaiseMode,
      hideHandRaise: true,
      passwords: passwords && { ...passwords, rosters: picked },
    }).map((step) => [step.id, step])
  );

  const handRaiseShown = !edit && handRaiseMode === 'teacher-choice';
  const readAloudShown =
    !staff &&
    edit?.staff !== true &&
    auth?.canAccessFeature('quiz-read-aloud') === true;
  const writtenShown = !edit && !!written;
  const extrasShown = writtenShown || handRaiseShown || readAloudShown;
  const lastInPlc = edit ? !!edit.sharing : inPlc;
  const sharingTitle =
    extrasShown && lastInPlc
      ? 'Additional settings and sharing'
      : extrasShown
        ? 'Additional settings'
        : getAssignStepTitle('sharing', 'quiz', ctx);
  const handRaiseOn = behavior.sessionOptions.handRaiseEnabled === true;
  const readAloudOn = behavior.sessionOptions.readAloudAll === true;
  const onPaperWritten = writtenShown && written?.value.where === 'paper';
  const lastParts = [
    onPaperWritten && written
      ? formatWrittenAnswersValue(written.value, written.count)
      : null,
    handRaiseShown && handRaiseOn ? 'Raise hand on' : null,
    readAloudShown && readAloudOn ? 'Read aloud on' : null,
    edit
      ? (edit.sharing?.value ?? null)
      : sharing && inPlc
        ? needsPlc
          ? PICK_A_PLC
          : formatSharingValue(sharing.value, { plcs })
        : null,
  ].filter((part): part is string => !!part);
  const lastValue =
    lastParts.join(', ') ||
    (writtenShown
      ? 'Written answers on the device'
      : handRaiseShown
        ? 'Raise hand off'
        : 'Read aloud off');
  if (edit && !extrasShown) {
    if (edit.sharing) bodies.sharing = edit.sharing;
  } else if (extrasShown || inPlc) {
    bodies.sharing = {
      value: lastValue,
      body: (
        <div className="space-y-1.5">
          {writtenShown && written && <WrittenAnswersStep {...written} />}
          {handRaiseShown && (
            <HandRaiseRow value={behavior} onChange={onBehaviorChange} />
          )}
          {readAloudShown && (
            <ReadAloudRow value={behavior} onChange={onBehaviorChange} />
          )}
          {edit?.sharing?.body}
          {!edit && sharing && inPlc && (
            <SharingStep
              value={sharing.value}
              onChange={sharing.onChange}
              plcs={plcs}
            />
          )}
        </div>
      ),
    };
  }

  const stepIds: AssignStepId[] = getAssignSteps('quiz', ctx).filter(
    (id) => id !== 'sharing'
  );
  if (bodies.sharing) stepIds.push('sharing');
  const modsListed = groupsOn && !!modifications && !staff;
  const modsShown = modsListed && picked.length > 0;
  if (modsListed) {
    stepIds.splice(stepIds.indexOf('feedback'), 0, 'modifications');
  }
  if (modsListed && !modsShown) {
    bodies.modifications = {
      value: SELECT_A_CLASS_FIRST,
      body: null,
      disabled: true,
    };
  }
  const groupsValue = formatModificationGroupsValue(
    withTime(groups),
    new Set(sentRows.map((row) => row.key)),
    languageDisplayLabel
  );
  const skippedValue =
    skipped.length > 0
      ? formatModificationsValue({ modified: 0, skipped: skipped.length }, t)
      : null;
  const modificationsValue = !skippedValue
    ? groupsValue
    : groupsValue === 'None'
      ? skippedValue
      : `${groupsValue}, ${skippedValue}`;
  if (modsShown && modifications) {
    bodies.modifications = {
      value: modificationsValue,
      body: (
        <>
          <ModificationGroupsStep
            groups={groups}
            onChange={applyGroups}
            rows={groupRows}
            classGroups={modificationClassGroups(
              usable,
              classes.classIds,
              groupRows
            )}
            unresolvableCount={countUnresolvableStudents({
              rosters: usable,
              selectedRosterIds: classes.classIds,
            })}
            quizContext={modifications.quizContext}
            timeLimitLabel={timeLimitLabel}
            hasModifiedQuestions={modifications.hasModifiedQuestions === true}
            hasLevel2Questions={modifications.hasLevel2Questions === true}
            overridesByKey={modifications.targeting.overridesByKey}
            onSharingChange={(sharing) =>
              setSharingCount((n) => Math.max(0, n + (sharing ? 1 : -1)))
            }
            printedAvailable={printedVersionsAvailable}
            keepFileIds={keepFileIds}
            servedLocales={edit?.servedLocales}
          />
          {skipOn && (
            <SkipStudentsRow
              rows={skipRows}
              classGroups={modificationClassGroups(
                usable,
                classes.classIds,
                skipRows
              )}
              skipped={skipped}
              onChange={setSkipped}
            />
          )}
        </>
      ),
    };
  }
  const printedGroups =
    printedVersionsAvailable && modsShown
      ? printedGroupPicks(groups, sentRows)
      : [];
  const onPaper = written?.value.where === 'paper' || printedGroups.length > 0;
  const steps: AssignStepDef[] = stepIds.map((id) => {
    const step = ruleSteps.get(id) ?? {
      id,
      title:
        id === 'sharing' ? sharingTitle : getAssignStepTitle(id, 'quiz', ctx),
      ...bodies[id],
    };
    return id === 'classes' && audience
      ? withAudienceSwitch(step, audience)
      : step;
  });

  return (
    <AssignStepper
      isOpen
      onClose={() => {
        const token = auth?.googleAccessToken;
        const drive = token
          ? new GoogleDriveService(token, auth.refreshGoogleToken)
          : null;
        for (const g of groups)
          for (const sup of g.supports ?? [])
            if (sup.kind === 'drive' && !keepFileIds.has(sup.fileId))
              void drive?.deleteFile(sup.fileId).catch(() => undefined);
        onClose();
      }}
      title={title}
      topSwitch={
        error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-brand-red-primary/30 bg-brand-red-lighter/40 px-3 py-2 text-sm font-medium text-brand-red-dark"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
        ) : undefined
      }
      steps={steps}
      submitLabel={onPaper ? 'Assign and print' : submitLabel}
      submitIcon={onPaper ? Printer : edit?.submitIcon}
      altAction={
        onAssignOnPaper && !onPaper
          ? {
              label: 'Assign on paper',
              icon: Printer,
              onClick: () => onAssignOnPaper(staff ? undefined : classes),
              anchor: tourTypeAttr('quiz-library.assign-paper', 'quiz'),
            }
          : undefined
      }
      joining={openCheck.joining}
      liveAlert={openCheck.liveAlert}
      onSubmit={() =>
        openCheck.joinTarget && onAddToOpen
          ? onAddToOpen(openCheck.joinTarget.id, openCheck.classIds)
          : onSubmit({
              printedGroups,
              ...(groupsOn && !staff
                ? {
                    overridesByKey: edit
                      ? editedOverrides(
                          edit.savedOverrides,
                          groupOverrides(openedWith.groups, openedWith.seeded),
                          groupOverrides(groups, seeded)
                        )
                      : groupOverrides(groups, seeded),
                  }
                : {}),
            })
      }
      inline={edit?.inline}
      disabled={
        pickedOpen ||
        (!openCheck.joining &&
          (needsPlc ||
            backwards ||
            sharingCount > 0 ||
            edit?.disabled === true))
      }
      disabledReason={
        pickedOpen
          ? ALREADY_ASSIGNED_REASON
          : needsPlc
            ? PICK_A_PLC
            : sharingCount > 0
              ? 'Still sharing a Drive file.'
              : backwards
                ? t(
                    'assignAvailability.closesBeforeOpens',
                    'Closes before it opens.'
                  )
                : undefined
      }
    />
  );
};
