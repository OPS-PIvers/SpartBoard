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

export interface AssignPlcFields {
  plcMode: boolean;
  teacherName?: string;
  periodName?: string;
  periodNames?: string[];
  plcPoolSyncGroupId?: string;
}

export interface ResolvedAssignTargeting {
  warnings: string[];
  mixedTargeting: MixedTargeting | undefined;
  resolvedTargeting: AssignTargetingValue;
}

export function resolveAssignTargeting({
  questions,
  assignQuestions,
  targeting,
  stepperClasses,
  rosters,
  rosterIds,
}: {
  questions: QuizQuestion[];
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
  const withAnswerChoices = (
    value: AssignTargetingValue
  ): AssignTargetingValue => ({
    ...value,
    overridesByKey: withQuizAnswerChoices(
      value.overridesByKey,
      assignQuestions
    ),
  });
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
  widgetKind?: QuizWidgetKind;
  assignmentMode?: AssignmentMode;
  mode: QuizSessionMode;
  now: number;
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
  districtCopy: boolean;
  translationIndex: Record<string, QuizTranslationIndexEntry> | undefined;
  startsActive?: boolean;
  skipPlcTemplateWrite?: boolean;
  syncedFrom?: CreateAssignmentOptions['syncedFrom'];
  gameDurationMs?: number;
  studentTimes?: boolean;
}): CreateAssignmentOptions {
  return {
    ...(widgetKind ? { widgetKind } : {}),
    initialStatus: startsActive
      ? 'active'
      : initialAssignStatus({
          gated:
            !!sessionPeriodAccess ||
            (stepper?.audience === 'staff' &&
              !stepper.manualStart &&
              mode === 'student'),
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
    targetGroupIds: resolvedTargeting.targetGroupIds,
    overridesBySourcedId: resolvedTargeting.overridesByKey,
    openAt: resolvedTargeting.openAt ?? null,
    closeAt: resolvedTargeting.closeAt ?? null,
    ...(stepper?.manualStart &&
    resolvedTargeting.closeAt == null &&
    dueAt != null
      ? { manualLate: true }
      : {}),
    ...(stepper?.manualStart &&
    dueAt != null &&
    resolvedTargeting.closeAt === dueAt
      ? { manualDue: true }
      : {}),
    ...(resolvedTargeting.workKind
      ? { workKind: resolvedTargeting.workKind }
      : {}),
    ...(translationIndex ? { translationIndex } : {}),
    lenientTranslatedFib: true,
    ...(studentTimes && sessionPeriodAccess ? { studentTimes: true } : {}),
    ...(stepper?.passwords &&
    hasAssignPasswords(stepper.passwords) &&
    sessionPeriodAccess
      ? { passwordAll: true }
      : {}),
  };
}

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
