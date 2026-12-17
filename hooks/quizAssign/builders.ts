import type {
  AssignmentMode,
  ClassRoster,
  PeriodAccess,
  QuizBehaviorSettings,
  PlcLinkage,
  QuizAssignmentSettings,
  QuizConfig,
  QuizData,
  QuizMetadata,
  QuizQuestion,
  QuizSessionBankSlot,
  QuizSessionMode,
  QuizSessionOptions,
  QuizStimulus,
  QuizTranslationIndexEntry,
  QuizWidgetKind,
} from '@/types';
import type {
  AssignmentQuizRef,
  CreateAssignmentOptions,
} from '@/hooks/quizAssignments/types';
import type {
  SetAssignmentTargetsCallInput,
  SetAssignmentTargetsCallResult,
} from '@/hooks/useSetAssignmentTargets';
import { saveAttemptPolicy } from '@/hooks/gradebook/useGradebookColumnWrites';
import { skippedTargetsToastMessage } from '@/utils/assignTargetingSkippedToast';
import { logError } from '@/utils/logError';
import { withQuizAnswerChoices } from '@/components/common/library/assignStepper/modificationGroups';
import {
  buildMixedTargetsPayload,
  expandMixedTargeting,
  type AssignClassesValue,
  type MixedTargeting,
} from '@/utils/assignTargets';
import { dueAtByClassIdFromRosters } from '@/utils/perClassDueDates';
import { buildPeriodGate, initialAssignStatus } from '@/utils/periodPlan';
import { translateHiddenOptionIdsToText } from '@/utils/quizHiddenOptions';
import {
  hasAssignPasswords,
  type AssignPasswordsValue,
} from '@/utils/quizPasswords';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';
import {
  buildSetAssignmentTargetsPayload,
  expandClassTargeting,
  payloadRequiresCall,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';

type PeriodGateInput = Parameters<typeof buildPeriodGate>[0];
type PeriodGate = ReturnType<typeof buildPeriodGate>;
type SessionTargets = ReturnType<typeof deriveSessionTargetsFromRosters>;

/** The assign dialog's PLC and period fields the builders read. */
export interface AssignPlcFields {
  plcMode: boolean;
  teacherName?: string;
  periodName?: string;
  periodNames?: string[];
  plcPoolSyncGroupId?: string;
}

export interface ResolvedAssignTargeting {
  /** Messages for options that could not be hidden; the handler toasts them. */
  warnings: string[];
  /** Set only for a stepper assign. */
  mixedTargeting: MixedTargeting | undefined;
  resolvedTargeting: AssignTargetingValue;
}

/** Hidden option ids become option text, then classes expand to their students. */
export function resolveAssignTargeting({
  questions,
  assignQuestions,
  targeting,
  stepperClasses,
  rosters,
  rosterIds,
}: {
  /** The quiz's own questions, which the hidden option ids refer to. */
  questions: QuizQuestion[];
  /** The questions being assigned (the bank draw when the quiz has bank slots). */
  assignQuestions: QuizQuestion[];
  targeting: AssignTargetingValue;
  stepperClasses: AssignClassesValue | undefined;
  rosters: ClassRoster[];
  rosterIds: string[];
}): ResolvedAssignTargeting {
  const hiddenOptions = translateHiddenOptionIdsToText(
    questions,
    targeting.overridesByKey
  );
  const targetingWithOptions: AssignTargetingValue = {
    ...targeting,
    overridesByKey: hiddenOptions.overridesByKey,
  };
  // Class answer choices become this quiz's hidden options for each student.
  const withAnswerChoices = (
    value: AssignTargetingValue
  ): AssignTargetingValue => ({
    ...value,
    overridesByKey: withQuizAnswerChoices(
      value.overridesByKey,
      assignQuestions
    ),
  });
  // Stepper: whole classes as today, narrowed classes to their picked students (D5b).
  const rawMixed = stepperClasses
    ? expandMixedTargeting(targetingWithOptions, stepperClasses, rosters)
    : undefined;
  const mixedTargeting = rawMixed && {
    ...rawMixed,
    targeting: withAnswerChoices(rawMixed.targeting),
  };
  const resolvedTargeting: AssignTargetingValue =
    mixedTargeting?.targeting ??
    withAnswerChoices(
      expandClassTargeting(targetingWithOptions, {
        rosters,
        selectedRosterIds: rosterIds,
      })
    );
  return {
    warnings: hiddenOptions.warnings,
    mixedTargeting,
    resolvedTargeting,
  };
}

export interface AssignSessionTargets {
  derived: SessionTargets;
  periodGate: PeriodGate;
  sessionPeriodAccess: NonNullable<PeriodGate>['periodAccess'] | null;
}

/** Class rows closed from the start, so only each student's own pass lets them in. */
export function studentTimesRows(
  rows: Record<string, PeriodAccess>,
  now: number
): Record<string, PeriodAccess> {
  return Object.fromEntries(
    Object.entries(rows).map(([key, row]) => [
      key,
      {
        ...row,
        state: 'closed',
        closedAt: now,
        pausedAt: now,
        openAt: null,
        closeAt: null,
      },
    ])
  );
}

/** Session class ids from the picked rosters, plus the per-period gate for a student-paced assign. */
export function buildAssignSessionTargets({
  mode,
  rosters,
  rosterIds,
  periodPlan,
  sharedWindow,
  bellWindow,
  manualStart,
}: {
  mode: QuizSessionMode;
  rosters: ClassRoster[];
  rosterIds: string[];
  periodPlan: PeriodGateInput['plan'];
  sharedWindow: PeriodGateInput['sharedWindow'];
  bellWindow: PeriodGateInput['bellWindow'];
  manualStart: boolean | undefined;
}): AssignSessionTargets {
  const selectedRosters = rosters.filter((r) => rosterIds.includes(r.id));
  const derived = deriveSessionTargetsFromRosters(selectedRosters);
  const periodGate =
    mode === 'student'
      ? buildPeriodGate({
          plan: periodPlan,
          rosters: selectedRosters,
          sharedWindow,
          bellWindow,
          manualStart,
          everyClass: true,
        })
      : undefined;
  // Each student has their own time: classes never open, and each student enters on their own pass.
  const gate =
    periodGate && periodPlan?.studentTimes
      ? {
          ...periodGate,
          periodAccess: studentTimesRows(periodGate.periodAccess, Date.now()),
        }
      : periodGate;
  return {
    derived,
    periodGate: gate,
    sessionPeriodAccess: gate?.periodAccess ?? null,
  };
}

/** The quiz reference `createAssignment` stores: the assigned questions under the library quiz's id and title. */
export function buildAssignQuizRef({
  meta,
  data,
  driveFileId,
  questions,
  stimuli,
}: {
  meta: Pick<QuizMetadata, 'id' | 'title'>;
  data: Pick<QuizData, 'language' | 'order' | 'sections'>;
  driveFileId: string;
  questions: QuizQuestion[];
  stimuli: QuizStimulus[] | undefined;
}): AssignmentQuizRef {
  return {
    id: meta.id,
    title: meta.title,
    driveFileId,
    questions,
    ...(stimuli ? { stimuli } : {}),
    ...(data.language ? { language: data.language } : {}),
    ...(data.sections?.length
      ? { order: data.order, sections: data.sections }
      : {}),
  };
}

/** The assignment's settings as `createAssignment` takes them. */
export function buildAssignSettings({
  mode,
  sessionOptions,
  attemptLimit,
  dueAt,
  dueAtByRosterId,
  plcOptions,
  plcLinkage,
  resolvedDriveFileId,
  frozenDriveFileId,
}: {
  mode: QuizSessionMode;
  sessionOptions: QuizSessionOptions;
  attemptLimit: QuizAssignmentSettings['attemptLimit'];
  dueAt: number | null;
  dueAtByRosterId: Record<string, number> | undefined;
  plcOptions: AssignPlcFields;
  plcLinkage: PlcLinkage | undefined;
  resolvedDriveFileId: string | undefined;
  frozenDriveFileId: string | undefined;
}): QuizAssignmentSettings {
  return {
    sessionMode: mode,
    sessionOptions,
    attemptLimit,
    dueAt: dueAt ?? undefined,
    dueAtHasTime: dueAt != null ? true : undefined,
    ...(dueAtByRosterId ? { dueAtByRosterId } : {}),
    teacherName: plcOptions.teacherName,
    periodName: plcOptions.periodNames?.[0] ?? plcOptions.periodName,
    periodNames: plcOptions.periodNames,
    plc: plcLinkage,
    ...(resolvedDriveFileId ? { resolvedDriveFileId } : {}),
    ...(frozenDriveFileId ? { frozenDriveFileId } : {}),
  };
}

/** The session options `createAssignment` takes; `now` is read by the caller. */
export function buildAssignCreateOptions({
  widgetKind,
  assignmentMode,
  mode,
  now,
  stepper,
  rosters,
  rosterIds,
  derived,
  periodGate,
  sessionPeriodAccess,
  resolvedTargeting,
  dueAt,
  dueAtByRosterId,
  sessionBankSlots,
  paperWritten,
  plcLinkage,
  plcPoolSyncGroupId,
  plcTemplateSyncGroupId,
  districtCopy,
  translationIndex,
  startsActive,
  skipPlcTemplateWrite,
  syncedFrom,
  gameDurationMs,
  studentTimes,
}: {
  /** Omitted for an assign outside a widget; the session then reads as a Quiz. */
  widgetKind?: QuizWidgetKind;
  /** Omitted keeps the hook's default, Submissions. */
  assignmentMode?: AssignmentMode;
  mode: QuizSessionMode;
  now: number;
  /** The stepper's start and audience picks; undefined for an assign outside the stepper. */
  stepper:
    | {
        manualStart: boolean;
        audience?: CreateAssignmentOptions['audience'];
        passwords?: AssignPasswordsValue;
      }
    | undefined;
  rosters: ClassRoster[];
  rosterIds: string[];
  derived: Pick<
    SessionTargets,
    'classIds' | 'rosterIds' | 'classPeriodByClassId'
  >;
  periodGate: PeriodGate;
  sessionPeriodAccess: AssignSessionTargets['sessionPeriodAccess'];
  resolvedTargeting: AssignTargetingValue;
  dueAt: number | null;
  dueAtByRosterId: Record<string, number> | undefined;
  sessionBankSlots: QuizSessionBankSlot[] | undefined;
  paperWritten: CreateAssignmentOptions['paperWritten'] | null;
  plcLinkage: PlcLinkage | undefined;
  plcPoolSyncGroupId: string | undefined;
  plcTemplateSyncGroupId: string | undefined;
  /** A District library copy: teammates can't join its canonical, so no PLC template. */
  districtCopy: boolean;
  translationIndex: Record<string, QuizTranslationIndexEntry> | undefined;
  /** A launch with no Start step (Schoology, Classroom, a Review game) is open from the start. */
  startsActive?: boolean;
  /** A pickup of a teammate's PLC run, which already has its template. */
  skipPlcTemplateWrite?: boolean;
  syncedFrom?: CreateAssignmentOptions['syncedFrom'];
  gameDurationMs?: number;
  /** "Different time for each student": the session is marked so each student's own times become passes. */
  studentTimes?: boolean;
}): CreateAssignmentOptions {
  return {
    ...(widgetKind ? { widgetKind } : {}),
    // A per-period session is gated by its periods, a later Scheduled start by its open time.
    initialStatus: startsActive
      ? 'active'
      : initialAssignStatus({
          gated: !!sessionPeriodAccess,
          opensLater:
            !!stepper &&
            !stepper.manualStart &&
            mode === 'student' &&
            rosterIds.length > 0 &&
            (resolvedTargeting.openAt ?? 0) > now,
        }),
    ...(sessionPeriodAccess
      ? {
          accessMode: periodGate?.accessMode,
          periodAccess: sessionPeriodAccess,
        }
      : {}),
    ...(sessionBankSlots ? { bankSlots: sessionBankSlots } : {}),
    ...(paperWritten ? { paperWritten } : {}),
    ...(stepper?.audience === 'staff' ? { audience: 'staff' as const } : {}),
    classIds: derived.classIds,
    rosterIds: derived.rosterIds,
    classPeriodByClassId: derived.classPeriodByClassId,
    ...(dueAtByRosterId
      ? {
          dueAtByClassId: dueAtByClassIdFromRosters(dueAtByRosterId, rosters),
        }
      : {}),
    ...(assignmentMode ? { mode: assignmentMode } : {}),
    ...(plcTemplateSyncGroupId ? { plcTemplateSyncGroupId } : {}),
    ...(districtCopy || skipPlcTemplateWrite
      ? { skipPlcTemplateWrite: true }
      : {}),
    ...(syncedFrom ? { syncedFrom } : {}),
    ...(gameDurationMs != null ? { gameDurationMs } : {}),
    ...(plcLinkage && plcPoolSyncGroupId ? { plcPoolSyncGroupId } : {}),
    // `targetMode` and `targetStudents` are written by `setAssignmentTargetsV1`, never here.
    targetGroupIds: resolvedTargeting.targetGroupIds,
    overridesBySourcedId: resolvedTargeting.overridesByKey,
    openAt: resolvedTargeting.openAt ?? null,
    closeAt: resolvedTargeting.closeAt ?? null,
    ...(stepper?.manualStart &&
    resolvedTargeting.closeAt == null &&
    dueAt != null
      ? { manualLate: true }
      : {}),
    ...(resolvedTargeting.workKind
      ? { workKind: resolvedTargeting.workKind }
      : {}),
    ...(translationIndex ? { translationIndex } : {}),
    lenientTranslatedFib: true,
    ...(studentTimes && sessionPeriodAccess ? { studentTimes: true } : {}),
    // Any password shuts the quiz until setQuizPasswordsV1 writes the real markers.
    ...(stepper?.passwords &&
    hasAssignPasswords(stepper.passwords) &&
    sessionPeriodAccess
      ? { passwordAll: true }
      : {}),
  };
}

/** The `setAssignmentTargetsV1` input for a new assignment, or null when a class-wide assign needs no call. */
export function buildAssignTargetsCall({
  assignmentId,
  mixedTargeting,
  resolvedTargeting,
}: {
  assignmentId: string;
  mixedTargeting: MixedTargeting | undefined;
  resolvedTargeting: AssignTargetingValue;
}): SetAssignmentTargetsCallInput | null {
  const payload = mixedTargeting
    ? buildMixedTargetsPayload(undefined, mixedTargeting)
    : buildSetAssignmentTargetsPayload(undefined, resolvedTargeting);
  if (!payloadRequiresCall(payload)) return null;
  return {
    assignmentId,
    kind: 'quiz',
    sessionId: assignmentId,
    targetMode: payload.targetMode,
    add: payload.add,
    remove: payload.remove,
    overridesBySourcedId: payload.overridesBySourcedId,
    ...(payload.excludedTargets
      ? { excludedTargets: payload.excludedTargets }
      : {}),
    ...(payload.studentTargetClassIds
      ? { studentTargetClassIds: payload.studentTargetClassIds }
      : {}),
    window: payload.window,
  };
}

/** Saves the picked Final score as the gradebook column's attempt policy. */
export function saveAssignFinalScore({
  uid,
  assignmentId,
  behavior,
  logScope,
}: {
  uid: string;
  assignmentId: string;
  behavior: Pick<QuizBehaviorSettings, 'finalScore' | 'attemptLimit'>;
  logScope: string;
}): void {
  const finalScore = behavior.finalScore ?? 'latest';
  if (finalScore === 'latest' || behavior.attemptLimit === 1) return;
  saveAttemptPolicy(uid, assignmentId, 'quiz', finalScore).catch(
    (err: unknown) => logError(`${logScope}.finalScore`, err, { assignmentId })
  );
}

export const ASSIGN_TARGETS_FAILED_MESSAGE =
  'Assigned to the class, but individual student targeting failed to save. Reopen Settings to retry.';

/** Fans out individual student picks after create; a class-wide assign makes no call. */
export async function applyAssignTargetsCall({
  targetsCall,
  setAssignmentTargets,
  setAssignmentTargetSkippedCount,
  notify,
  logScope,
  failedMessage = ASSIGN_TARGETS_FAILED_MESSAGE,
}: {
  targetsCall: SetAssignmentTargetsCallInput | null;
  setAssignmentTargets: (
    input: SetAssignmentTargetsCallInput
  ) => Promise<SetAssignmentTargetsCallResult>;
  setAssignmentTargetSkippedCount: (
    assignmentId: string,
    count: number
  ) => Promise<void>;
  notify: (message: string, type: 'warning' | 'error') => void;
  logScope: string;
  failedMessage?: string;
}): Promise<SetAssignmentTargetsCallResult | null> {
  if (!targetsCall) return null;
  const { assignmentId } = targetsCall;
  try {
    const result = await setAssignmentTargets(targetsCall);
    if (result.skipped.length > 0) {
      notify(
        skippedTargetsToastMessage(
          result.skipped.length,
          result.skippedExclusions?.length ?? 0
        ),
        'warning'
      );
      // The count survives a reload; the names in the toast do not.
      try {
        await setAssignmentTargetSkippedCount(
          assignmentId,
          result.skipped.length
        );
      } catch (persistErr) {
        logError(`${logScope}.setAssignmentTargetSkippedCount`, persistErr, {
          assignmentId,
        });
      }
    }
    return result;
  } catch (targetErr) {
    logError(`${logScope}.setAssignmentTargets`, targetErr, { assignmentId });
    notify(failedMessage, 'error');
    return null;
  }
}

/** The widget config after an assign: the Assigned tab, with this quiz's last-used classes remembered. */
export function buildAssignedWidgetConfig({
  config,
  meta,
  assignmentId,
  plcOptions,
  rosterIds,
}: {
  config: QuizConfig;
  meta: Pick<QuizMetadata, 'id' | 'title'>;
  assignmentId: string;
  plcOptions: AssignPlcFields;
  rosterIds: string[];
}): QuizConfig {
  const prevMap = config.lastRosterIdsByQuizId ?? {};
  const nextMap: Record<string, string[]> = { ...prevMap };
  if (rosterIds.length > 0) {
    nextMap[meta.id] = rosterIds;
  } else {
    delete nextMap[meta.id];
  }
  return {
    ...config,
    view: 'manager',
    managerTab: 'active',
    selectedQuizId: meta.id,
    selectedQuizTitle: meta.title,
    activeAssignmentId: assignmentId,
    plcMode: plcOptions.plcMode,
    teacherName: plcOptions.teacherName ?? '',
    periodName: plcOptions.periodNames?.[0] ?? plcOptions.periodName ?? '',
    periodNames: plcOptions.periodNames ?? [],
    lastRosterIdsByQuizId: nextMap,
  };
}
