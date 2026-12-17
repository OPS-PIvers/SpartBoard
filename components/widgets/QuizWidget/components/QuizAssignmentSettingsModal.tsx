/**
 * QuizAssignmentSettingsModal — edit the settings for a single assignment.
 *
 * Behavior (attempts, shuffles, integrity, feedback, gamification) is editable
 * on a launched assignment; the session mode stays fixed. Also edits the due
 * date, targeting fields, and PLC results sharing (D12).
 */

import {
  assignPasswordsFromSaved,
  editPasswordsRequest,
  loadQuizPasswordEdit,
  saveQuizPasswords,
  type AssignPasswordsValue,
} from '@/utils/quizPasswords';
import {
  hasLevel2Version,
  hasModifiedVersion,
} from '@/utils/quizModificationLevels';
import React, { useContext, useEffect, useEffectEvent, useState } from 'react';
import { SUPPORT_STAFF_FEATURE_ID } from '@/utils/supportStaff/contract';
import { ClipboardCheck, Pause, Save, Share2 } from 'lucide-react';
import type {
  QuizAssignment,
  QuizBehaviorSettings,
  ClassRoster,
  QuizData,
  StudentOverride,
} from '@/types';
import { changedSessionOptions } from '@/utils/changedSessionOptions';
import type { QuizAssignmentSettingsPatch } from '@/hooks/useQuizAssignments';
import { AssignAvailabilitySection } from '@/components/common/library/AssignAvailabilitySection';
import {
  manualDueFromMs,
  resolveAvailability,
  type AssignAvailability,
} from '@/utils/assignAvailability';
import {
  assignmentWindowEdit,
  windowBackwards,
  windowBaselineFor,
} from '@/utils/assignmentWindowEdit';
import {
  AssignModal,
  CollapsibleSection,
  QuizBehaviorSettingsPanel,
} from '@/components/common/library';
import { ClassChecklist } from '@/components/common/library/assignStepper/ClassChecklist';
import {
  makeEmptyPickerValue,
  resolveSelectedRosters,
  type AssignClassPickerValue,
} from '@/components/common/AssignClassPicker.helpers';
import { formatBehaviorSummary } from '@/utils/quizBehavior';
import {
  getAssignStepTitle,
  type AssignStepDef,
} from '@/components/common/library/assignStepper/assignSteps';
import { AssignWhenStep } from '@/components/common/library/assignStepper/AssignWhenStep';
import { formatWhenValue } from '@/components/common/library/assignStepper/assignWhenValue';
import { periodAccessClassEdits } from '@/utils/periodPlan';
import { QuizAssignStepper } from './QuizAssignStepper';
import { withQuizAnswerChoices } from '@/components/common/library/assignStepper/modificationGroups';
import { toOverrideEditorQuestions } from '@/components/common/library/toOverrideEditorQuestions';
import { quizNeedsManualGrading } from '@/utils/quizScoreOnSubmit';
import { QUIZ_TRANSLATION_FEATURE } from '@/config/quizTranslation';
import { isStaffAudience } from '@/utils/staffAudience';
import {
  EMPTY_ASSIGN_TARGETING_VALUE,
  studentTargetRefKey,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';
import { useTranslation } from 'react-i18next';
import {
  savedStudentsByClass,
  type AssignClassesValue,
} from '@/utils/assignTargets';
import { withClassIds } from '@/components/common/library/assignStepper/assignClassesValue';
import { getAssignmentWidgetKind } from '@/utils/quizWidgetKind';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';
import { tourTypeAttr } from '@/config/tourAnchors';
import { AuthContext } from '@/context/AuthContextValue';
import { dueLockAt } from '@/utils/periodAccess';
import {
  loadAttemptPolicy,
  saveAttemptPolicy,
} from '@/hooks/gradebook/useGradebookColumnWrites';
import type { AttemptPolicy } from '@/utils/gradebook/gradebookCore';
import { Spinner } from '@/components/common/Spinner';

interface QuizAssignmentSettingsModalProps {
  assignment: QuizAssignment;
  rosters: ClassRoster[];
  onClose: () => void;
  /** `overridesByKey` is set when the Modifications step changed someone's rules. */
  onSave: (
    patch: QuizAssignmentSettingsPatch,
    extra?: {
      overridesByKey?: Record<string, StudentOverride>;
      /** Set when the students picked within a class changed. */
      classes?: AssignClassesValue;
    }
  ) => Promise<void> | void;
  /** The assigned questions and the languages the session serves, for the Modifications step. */
  loadEditContext?: () => Promise<SettingsEditContext>;
  /** The same, already in hand (the live monitor); skips the load. */
  editContext?: SettingsEditContext;
  /** True when the teacher belongs to at least one PLC. */
  canShareWithPlc?: boolean;
  /** Opens the "Share results with PLC…" picker (unlinked assignments). */
  onShareResults?: () => void;
  /** Clears the PLC results link (linked assignments). */
  onStopSharing?: () => void | Promise<void>;
  /** Renders the stepper in place (the live monitor's Settings screen) instead of a dialog. */
  inline?: boolean;
  /** Translation index and source language of the quiz, for the language advisory. */
  translation?: { sourceLanguage?: string };
}

export interface SettingsEditContext {
  quizData: QuizData | null;
  servedLocales: string[];
}

const NO_EDIT_CONTEXT: SettingsEditContext = {
  quizData: null,
  servedLocales: [],
};

/** Options object driven through AssignModal's `options` generic. */
interface SettingsOptions {
  className: string;
  /** Unified roster picker state (rosterIds[]). */
  picker: AssignClassPickerValue;
}

/**
 * Hydrate the unified picker value from a (possibly legacy) assignment.
 *
 * Precedence:
 *   1. `a.rosterIds` — new post-unification assignments store these directly.
 *   2. legacy fallback — derive rosterIds from the stored `periodNames`
 *      (match against `roster.name`) so an existing assignment opens with the
 *      right classes preselected. Quiz assignments never carried `classIds`
 *      on the assignment doc (legacy ClassLink targeting lived on the session
 *      doc), so there's nothing to recover via `mapLegacyClassIdsToRosterIds`
 *      here — name-matching is the only legacy path.
 *
 * Unknown roster IDs / names simply drop out — the picker only shows rosters
 * the teacher still has, mirroring `resolveAssignmentTargets`.
 */
function hydratePickerValue(
  a: QuizAssignment,
  rosters: ClassRoster[]
): AssignClassPickerValue {
  // An explicit `rosterIds` (including `[]`) is authoritative and must
  // short-circuit before the legacy periodNames path: `[]` means "no rosters
  // selected", not "fall back to name-matching". Only an absent field
  // (undefined) consults the legacy periodNames below.
  if (a.rosterIds !== undefined) {
    const existing = new Set(rosters.map((r) => r.id));
    const matched = a.rosterIds.filter((id) => existing.has(id));
    return matched.length > 0 ? { rosterIds: matched } : makeEmptyPickerValue();
  }

  const legacyNames = a.periodNames ?? (a.periodName ? [a.periodName] : []);
  const byName = new Set(legacyNames);
  const fromNames = rosters.filter((r) => byName.has(r.name)).map((r) => r.id);

  return fromNames.length > 0
    ? { rosterIds: fromNames }
    : makeEmptyPickerValue();
}

function initialOptionsFor(
  a: QuizAssignment,
  rosters: ClassRoster[]
): SettingsOptions {
  return {
    className: a.className?.trim() ? a.className : a.quizTitle,
    picker: hydratePickerValue(a, rosters),
  };
}

export const QuizAssignmentSettingsModal: React.FC<
  QuizAssignmentSettingsModalProps
> = ({
  assignment,
  rosters,
  onClose,
  onSave,
  canShareWithPlc = false,
  onShareResults,
  onStopSharing,
  inline = false,
  loadEditContext,
  editContext: givenContext,
  translation,
}) => {
  const [initialOptions] = useState<SettingsOptions>(() =>
    initialOptionsFor(assignment, rosters)
  );
  const [options, setOptions] = useState<SettingsOptions>(initialOptions);

  const [initialBehavior] = useState<QuizBehaviorSettings>(() => ({
    sessionMode: assignment.sessionMode,
    sessionOptions: assignment.sessionOptions ?? {},
    attemptLimit: assignment.attemptLimit ?? null,
  }));
  const [behavior, setBehavior] =
    useState<QuizBehaviorSettings>(initialBehavior);
  const { t } = useTranslation();
  const auth = useContext(AuthContext);
  const user = auth?.user;
  const [targeting, setTargeting] = useState<AssignTargetingValue>(
    EMPTY_ASSIGN_TARGETING_VALUE
  );
  // Only the Modifications step needs the questions, so only it waits for them.
  const needsContext =
    (!!givenContext || !!loadEditContext) &&
    getAssignmentWidgetKind(assignment) === 'quiz' &&
    !isStaffAudience(assignment);
  const [loadedContext, setLoadedContext] =
    useState<SettingsEditContext | null>(null);
  const loadContext = useEffectEvent(() =>
    loadEditContext ? loadEditContext() : Promise.resolve(NO_EDIT_CONTEXT)
  );
  const mustLoad = needsContext && !givenContext;
  useEffect(() => {
    if (!mustLoad) return;
    let cancelled = false;
    void loadContext()
      .catch(() => NO_EDIT_CONTEXT)
      .then((ctx) => {
        if (!cancelled) setLoadedContext(ctx);
      });
    return () => {
      cancelled = true;
    };
  }, [assignment.id, mustLoad]);
  const editContext = !needsContext
    ? NO_EDIT_CONTEXT
    : (givenContext ?? loadedContext);
  // Quiz passwords (flag `assignment-passwords`): loaded with whether this run can take one.
  const passwordsFlag =
    auth?.canAccessFeature?.('assignment-passwords') === true &&
    !isStaffAudience(assignment);
  const [passwordEdit, setPasswordEdit] = useState<{
    saved: AssignPasswordsValue;
    value: AssignPasswordsValue;
  } | null>(null);
  const teacherUidForPasswords = user?.uid;
  useEffect(() => {
    if (!passwordsFlag || !teacherUidForPasswords) return;
    let cancelled = false;
    void loadQuizPasswordEdit(teacherUidForPasswords, assignment.id)
      .then(({ saved, available }) => {
        if (cancelled || !available) return;
        const value = assignPasswordsFromSaved(saved);
        setPasswordEdit({ saved: value, value });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [assignment.id, passwordsFlag, teacherUidForPasswords]);
  const [savedPolicy, setSavedPolicy] = useState<AttemptPolicy | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadAttemptPolicy(assignment.id).then((p) => {
      if (!cancelled) setSavedPolicy(p);
    });
    return () => {
      cancelled = true;
    };
  }, [assignment.id]);
  // Until the teacher picks one, the Final score row shows the Gradebook's saved choice.
  const shownBehavior: QuizBehaviorSettings =
    behavior.finalScore === undefined && savedPolicy
      ? { ...behavior, finalScore: savedPolicy }
      : behavior;
  const perPeriod =
    assignment.accessMode === 'assignment' &&
    Object.keys(assignment.periodAccess ?? {}).length > 0;
  const selectedRostersForDue = resolveSelectedRosters(options.picker, rosters);
  const [availabilityBaseline] = useState(() =>
    windowBaselineFor(
      assignment,
      selectedRostersForDue,
      undefined,
      getAssignmentWidgetKind(assignment) === 'quiz'
    )
  );
  const [availability, setAvailability] = useState<AssignAvailability>(
    availabilityBaseline.value
  );
  const availabilityBackwards = windowBackwards(
    availability,
    selectedRostersForDue
  );
  const windowFields = (): QuizAssignmentSettingsPatch => {
    const w = assignmentWindowEdit({
      periodAccess: assignment.periodAccess,
      perPeriod,
      baseline: availabilityBaseline,
      availability,
      rosters: selectedRostersForDue,
    });
    const edit: QuizAssignmentSettingsPatch = {
      ...('openAt' in w ? { openAt: w.openAt } : {}),
      ...('closeAt' in w ? { closeAt: w.closeAt } : {}),
      ...(w.periodAccessEdits
        ? { periodAccessEdits: w.periodAccessEdits }
        : {}),
    };
    if (!w.due) return edit;
    const out: QuizAssignmentSettingsPatch = {
      ...edit,
      dueAt: w.due.dueAt,
      dueAtHasTime: w.due.dueAt != null,
    };
    if (w.due.perClass || assignment.dueAtByRosterId)
      out.dueAtByRosterId = w.due.perClass;
    return out;
  };

  // Null until the teacher changes a class's picked students.
  const [pickEdits, setPickEdits] = useState<
    AssignClassesValue['studentsByClass'] | null
  >(null);
  const savedPicks = savedStudentsByClass(assignment, rosters);
  const classesValue = withClassIds(
    {
      classIds: options.picker.rosterIds,
      studentsByClass: pickEdits ?? savedPicks,
    },
    options.picker.rosterIds
  );
  const [initialClassIds] = useState(() =>
    options.picker.rosterIds.slice().sort()
  );
  // A per-period session gates each class on its row, so a class change adds or removes rows.
  const hasPeriodRows =
    !!assignment.accessMode &&
    Object.keys(assignment.periodAccess ?? {}).length > 0;
  // Clearing every class would open the quiz to any PIN and hide all work, so Save needs one.
  const classRequired = hasPeriodRows || initialClassIds.length > 0;
  const classRowFields = (
    selected: ClassRoster[]
  ): Pick<QuizAssignmentSettingsPatch, 'periodAccessRows'> => {
    if (!hasPeriodRows || !assignment.accessMode) return {};
    const ids = selected.map((r) => r.id).sort();
    if (ids.join() === initialClassIds.join()) return {};
    const rows = periodAccessClassEdits({
      periodAccess: assignment.periodAccess ?? {},
      accessMode: assignment.accessMode,
      rosters: selected,
      window: {
        ...resolveAvailability(availability, selected, undefined),
        dueLockAt: dueLockAt(assignment),
      },
    });
    return Object.keys(rows).length > 0 ? { periodAccessRows: rows } : {};
  };

  const handleAssign = async (
    overridesByKey?: Record<string, StudentOverride>
  ) => {
    // Intentionally pass empty strings (not undefined) so that clearing a
    // field actually writes '' to Firestore. Using `|| undefined` would cause
    // updateDoc to skip the field and leave the previous value in place.
    // The PLC link is never part of this patch — the Share / Stop sharing
    // actions write it through the widget's share hooks.

    // Unified targeting: derive both `rosterIds` (new source of truth) and
    // `periodNames` (back-compat read path) from the selected rosters. Writing
    // BOTH keeps existing readers (period-name fallback) working while moving
    // the assignment into roster-ID space — `deriveSessionTargetsFromRosters`
    // is the same derivation the create flow uses, so the two paths stay in
    // lock-step on dedup. Unknown picked IDs (roster deleted after selection)
    // drop out via the lookup.
    const selectedRosters = resolveSelectedRosters(options.picker, rosters);
    const targets = deriveSessionTargetsFromRosters(selectedRosters);

    // Targeting rides the patch only when the classes changed, so a settings-only save hides no work.
    const classesChanged =
      selectedRosters
        .map((r) => r.id)
        .sort()
        .join() !== initialClassIds.join();
    const sessionOptionEdits = changedSessionOptions(
      initialBehavior.sessionOptions,
      behavior.sessionOptions
    );
    const patch: QuizAssignmentSettingsPatch = {
      ...(options.className.trim() !== initialOptions.className.trim()
        ? { className: options.className.trim() }
        : {}),
      ...(classesChanged
        ? {
            rosterIds: targets.rosterIds,
            periodName: targets.periodNames[0] ?? '',
            periodNames: targets.periodNames,
          }
        : {}),
      ...windowFields(),
      ...classRowFields(selectedRosters),
      // Behavior rides the patch only when edited; sessionMode never does.
      ...(Object.keys(sessionOptionEdits).length > 0
        ? { sessionOptionEdits }
        : {}),
      ...(behavior.attemptLimit !== initialBehavior.attemptLimit
        ? { attemptLimit: behavior.attemptLimit }
        : {}),
    };
    try {
      const changed =
        overridesByKey &&
        JSON.stringify(overridesByKey) !==
          JSON.stringify(assignment.overridesBySourcedId ?? {});
      // A group's answer-choice rule becomes hidden options on the assigned questions, as at assign.
      const withChoices =
        changed && editContext?.quizData
          ? withQuizAnswerChoices(
              overridesByKey,
              editContext.quizData.questions
            )
          : overridesByKey;
      const pickKeys = (by: AssignClassesValue['studentsByClass']) =>
        JSON.stringify(
          classesValue.classIds.map((id) =>
            (by[id] ?? []).map(studentTargetRefKey).sort()
          )
        );
      const picksChanged =
        pickEdits !== null &&
        pickKeys(classesValue.studentsByClass) !== pickKeys(savedPicks);
      await onSave(
        patch,
        changed || picksChanged
          ? {
              ...(changed ? { overridesByKey: withChoices } : {}),
              ...(picksChanged ? { classes: classesValue } : {}),
            }
          : undefined
      );
      const passwordReq =
        passwordEdit &&
        editPasswordsRequest(
          assignment.id,
          passwordEdit.saved,
          passwordEdit.value
        );
      if (passwordReq) await saveQuizPasswords(passwordReq);
      const picked = behavior.finalScore;
      // Until the saved choice has loaded, any explicit pick is written.
      if (user?.uid && picked !== undefined && picked !== savedPolicy) {
        await saveAttemptPolicy(user.uid, assignment.id, 'quiz', picked);
      }
      onClose();
    } catch (err) {
      if (import.meta.env.DEV)
        console.error('[QuizAssignmentSettingsModal] save failed:', err);
    }
  };

  // The stepper edits Assessment assignments only; Review and live ones keep the full modal.
  if (getAssignmentWidgetKind(assignment) === 'quiz') {
    // A Manual start has no dates to edit: the teacher starts and pauses each class.
    const manualStart =
      assignment.accessMode === 'assessment' &&
      Object.keys(assignment.periodAccess ?? {}).length > 0 &&
      assignment.openAt == null &&
      ((assignment.closeAt == null &&
        (assignment.dueAt == null || assignment.dueLocks != null)) ||
        (assignment.closeAt != null &&
          assignment.closeAt === assignment.dueAt &&
          assignment.dueLocks === true));
    // A Manual due date locks each class at the due (`dueLocks`), or `false` when late work is allowed.
    const manualDue =
      manualStart && assignment.dueLocks != null && assignment.dueAt != null
        ? manualDueFromMs(assignment.dueAt)
        : undefined;
    const whenStep: AssignStepDef = {
      id: 'when',
      title: getAssignStepTitle('when', 'quiz', { kind: 'work' }),
      value: formatWhenValue(
        {
          mode: manualStart ? 'manual' : 'scheduled',
          availability: { ...availability, manualDue },
        },
        {
          variant: 'when',
          rosterCount: selectedRostersForDue.length,
          manualAvailable: manualStart,
          t,
        }
      ),
      body: manualStart ? (
        <p className="flex items-center gap-2 text-sm font-medium text-slate-700">
          <Pause className="h-4 w-4 shrink-0 text-brand-blue-primary" />
          {t('assignWhen.manualState', {
            defaultValue: 'Starts paused. You start and pause each class.',
          })}
        </p>
      ) : (
        <AssignWhenStep
          value={{ mode: 'scheduled', availability }}
          onChange={(next) => setAvailability(next.availability)}
          variant="when"
          rosters={selectedRostersForDue}
          sharedOpens={!perPeriod}
          perClass
        />
      ),
    };
    const sharingStep: AssignStepDef[] =
      assignment.plc || canShareWithPlc
        ? [
            {
              id: 'sharing',
              title: getAssignStepTitle('sharing', 'quiz', { kind: 'work' }),
              value: assignment.plc
                ? `Shared with ${assignment.plc.name}`
                : 'Not shared',
              body: assignment.plc ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-bold text-brand-blue-dark truncate">
                    {`Sharing results with ${assignment.plc.name}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => void onStopSharing?.()}
                    {...tourTypeAttr('quiz-settings-modal.stop-plc', 'quiz')}
                    disabled={!onStopSharing}
                    className="shrink-0 px-3 py-1.5 text-xs font-bold text-slate-600 hover:text-brand-red-primary hover:bg-red-50 rounded-lg transition-colors disabled:opacity-40"
                  >
                    Stop sharing
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onShareResults}
                  {...tourTypeAttr('quiz-settings-modal.plc-results', 'quiz')}
                  disabled={!onShareResults}
                  className="px-3 py-1.5 text-xs font-bold text-brand-blue-primary hover:bg-brand-blue-lighter/40 rounded-lg transition-colors disabled:opacity-40"
                >
                  Share results with PLC…
                </button>
              ),
            },
          ]
        : [];
    // The steps wait for the questions so Modifications opens on the saved groups.
    if (!editContext)
      return (
        <div
          className={
            inline
              ? 'flex justify-center py-8'
              : 'fixed inset-0 z-dialog flex items-center justify-center bg-slate-900/60 backdrop-blur-xs'
          }
          role="status"
        >
          <Spinner size="md" tone="muted" label="Loading" />
        </div>
      );
    const { quizData, servedLocales } = editContext;
    const studentsMode = assignment.targetMode === 'students';
    const questions = quizData?.questions ?? [];
    const translationOn =
      auth?.canAccessFeature?.(QUIZ_TRANSLATION_FEATURE) === true;
    return (
      <QuizAssignStepper
        title={assignment.quizTitle}
        rosters={rosters}
        classes={classesValue}
        onClassesChange={(next) => {
          setPickEdits(next.studentsByClass);
          setOptions((prev) => ({
            ...prev,
            picker: { ...prev.picker, rosterIds: next.classIds },
          }));
        }}
        when={{ mode: 'scheduled', availability }}
        onWhenChange={(next) => setAvailability(next.availability)}
        behavior={shownBehavior}
        onBehaviorChange={setBehavior}
        // A staff assignment has no students to modify.
        {...(quizData && !isStaffAudience(assignment)
          ? {
              modifications: {
                targeting,
                onTargetingChange: setTargeting,
                quizContext: {
                  questions: toOverrideEditorQuestions(quizData),
                  rubrics: [],
                  ...(auth?.canAccessFeature?.(SUPPORT_STAFF_FEATURE_ID) ===
                    true &&
                  auth.user?.uid &&
                  auth.user.email
                    ? {
                        studentVersions: {
                          teacherUid: auth.user.uid,
                          quizId: assignment.quizId,
                          myEmail: auth.user.email.toLowerCase(),
                        },
                      }
                    : {}),
                  fewerQuestions:
                    !quizData.bankSlots?.length &&
                    !quizData.questions.some((q) => q.paperOwnTest),
                  ...(translationOn
                    ? {
                        translation: {
                          sourceLanguage: translation?.sourceLanguage,
                          hasBankSlots: (quizData.bankSlots?.length ?? 0) > 0,
                        },
                      }
                    : {}),
                },
                hasQuestionTimeLimits: questions.some((q) => q.timeLimit > 0),
                hasModifiedQuestions: questions.some(hasModifiedVersion),
                hasLevel2Questions: questions.some(hasLevel2Version),
              },
            }
          : {})}
        {...(passwordEdit
          ? {
              passwords: {
                value: passwordEdit.value,
                onChange: (value: AssignPasswordsValue) =>
                  setPasswordEdit({ ...passwordEdit, value }),
              },
            }
          : {})}
        hasManualGrading={quizNeedsManualGrading(questions)}
        handRaiseMode="force-off"
        submitLabel="Save"
        onClose={onClose}
        onSubmit={({ overridesByKey }) => handleAssign(overridesByKey)}
        edit={{
          savedOverrides: assignment.overridesBySourcedId ?? {},
          savedClassIds: initialClassIds,
          servedLocales,
          ...(studentsMode
            ? {
                targetKeys: new Set(
                  (assignment.targetStudents ?? []).map(studentTargetRefKey)
                ),
              }
            : {}),
          inline,
          when: { value: whenStep.value, body: whenStep.body },
          ...(sharingStep[0]
            ? {
                sharing: {
                  value: sharingStep[0].value,
                  body: sharingStep[0].body,
                },
              }
            : {}),
          submitIcon: Save,
          staff: isStaffAudience(assignment),
          disabled:
            availabilityBackwards ||
            (classRequired && selectedRostersForDue.length === 0),
        }}
      />
    );
  }

  if (inline) return null;

  return (
    <AssignModal<SettingsOptions>
      isOpen
      onClose={onClose}
      itemTitle={assignment.quizTitle}
      options={options}
      onOptionsChange={setOptions}
      assignmentName={options.className}
      onAssignmentNameChange={(v) =>
        setOptions((prev) => ({ ...prev, className: v }))
      }
      confirmLabel="Save"
      confirmDisabled={
        availabilityBackwards ||
        (classRequired && selectedRostersForDue.length === 0)
      }
      onAssign={() => handleAssign()}
      extraSlot={
        <>
          <ClassChecklist
            rosters={rosters}
            value={{ classIds: options.picker.rosterIds, studentsByClass: {} }}
            onChange={(v) =>
              setOptions((prev) => ({
                ...prev,
                picker: { rosterIds: v.classIds },
              }))
            }
          />

          <AssignAvailabilitySection
            value={availability}
            onChange={setAvailability}
            rosters={selectedRostersForDue}
            sharedOpens={!perPeriod}
          />

          <CollapsibleSection
            label="Assessment Settings"
            icon={ClipboardCheck}
            summary={
              <span data-testid="assignment-behavior-summary">
                {formatBehaviorSummary(behavior)}
              </span>
            }
          >
            <QuizBehaviorSettingsPanel
              value={behavior}
              onChange={setBehavior}
              variant="live"
              handRaiseMode="force-off"
            />
          </CollapsibleSection>
        </>
      }
      plcSlot={
        <div className="border-t border-slate-200/70 pt-3 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Share2
                className="w-4 h-4 shrink-0 text-brand-blue-primary"
                aria-hidden="true"
              />
              <span className="text-sm font-bold text-brand-blue-dark truncate">
                {assignment.plc
                  ? `Sharing results with ${assignment.plc.name}`
                  : 'PLC results'}
              </span>
            </div>
            {assignment.plc ? (
              <button
                type="button"
                onClick={() => void onStopSharing?.()}
                {...tourTypeAttr('quiz-settings-modal.stop-plc', 'quiz')}
                disabled={!onStopSharing}
                className="shrink-0 px-3 py-1.5 text-xs font-bold text-slate-600 hover:text-brand-red-primary hover:bg-red-50 rounded-lg transition-colors disabled:opacity-40"
              >
                Stop sharing
              </button>
            ) : canShareWithPlc ? (
              <button
                type="button"
                onClick={onShareResults}
                {...tourTypeAttr('quiz-settings-modal.plc-results', 'quiz')}
                disabled={!onShareResults}
                className="shrink-0 px-3 py-1.5 text-xs font-bold text-brand-blue-primary hover:bg-brand-blue-lighter/40 rounded-lg transition-colors disabled:opacity-40"
              >
                Share results with PLC…
              </button>
            ) : null}
          </div>
          <p className="text-xxs text-slate-500">
            {assignment.plc
              ? 'Scores pool on the PLC page without student names.'
              : canShareWithPlc
                ? 'Pool scores with one of your PLCs.'
                : 'Join a PLC to pool results with a team.'}
          </p>
        </div>
      }
    />
  );
};
