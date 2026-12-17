import type { Dispatch, SetStateAction } from 'react';
import type {
  Plc,
  QuizBehaviorSettings,
  QuizConfig,
  QuizData,
  QuizMetadata,
  QuizSessionBankSlot,
  QuizWidgetKind,
  StudentOverride,
  StudentTargetRef,
} from '@/types';
import type { AuthContextType } from '@/context/AuthContextValue';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { UseQuizResult } from '@/hooks/useQuiz';
import { SyncedQuizVersionConflictError } from '@/hooks/useQuiz';
import type { UseBankSourcesResult } from '@/hooks/useBankSources';
import type { UseQuizAssignmentsResult } from '@/hooks/useQuizAssignments';
import type { LastQuizAssignSettings } from '@/hooks/useLastQuizAssignSettings';
import type {
  SkipReason,
  UseSetAssignmentTargetsResult,
} from '@/hooks/useSetAssignmentTargets';
import type { useGoogleDrive } from '@/hooks/useGoogleDrive';
import type { AssignPeriodAccessContext } from '@/components/common/library/AssignPeriodAccessSection';
import type { PrintedGroupPick } from '@/components/common/library/assignStepper/modificationGroups';
import type {
  PlcOptions,
  QuizStepperAssign,
} from '@/components/widgets/QuizWidget/components/QuizManager';
import type { PaperReprintGroup } from '@/components/widgets/QuizWidget/components/PaperGroupReprintModal';
import {
  buildAssignCreateOptions,
  buildAssignedWidgetConfig,
  buildAssignQuizRef,
  buildAssignSessionTargets,
  buildAssignSettings,
  buildAssignTargetsCall,
  resolveAssignTargeting,
  applyAssignTargetsCall,
  saveAssignFinalScore,
} from '@/hooks/quizAssign/builders';
import { resolveQuizPlcLinkageForAssign } from '@/hooks/quizAssign/plcLinkage';
import { assignCreatedToast } from '@/hooks/quizAssign/assignToast';
import { quizAssignBlocker } from '@/utils/activityCompleteness';
import { toAssessmentBehavior } from '@/utils/quizBehavior';
import {
  BankSlotResolutionError,
  quizHasBankSlots,
  resolveQuizAssignment,
  resolvedFromSession,
  type ResolvedQuizAssignment,
} from '@/utils/questionBanks';
import {
  changedPaperBoxSetup,
  PAPER_SCORE_BUBBLES_FEATURE,
  PAPER_RUBRIC_PAGES_FEATURE,
  withPaperBoxSizes,
  withPaperBoxStyles,
} from '@/utils/paperWritten';
import {
  hybridBoxImages,
  hybridPrintJob,
  planHybridWrittenBatch,
} from '@/utils/paperWrittenHybrid';
import { printedCopyPlan } from '@/utils/paperPrintedVersions';
import {
  browserStimulusImageDeps,
  resolveStimulusImages,
  stimulusLoadErrorMessage,
} from '@/utils/paperSheetStimulusImages';
import { printPaperSheets } from '@/utils/paperSheetPrint';
import { MAX_SHEET_PAGE } from '@/utils/paperSheetMarker';
import {
  deletePaperBatch,
  savePaperBatch,
  savePrintedCopyPlan,
} from '@/utils/paperBatchStore';
import type { AssignTargetingValue } from '@/utils/studentTargetRef';
import { logError } from '@/utils/logError';
import {
  assignPasswordsRequest,
  hasAssignPasswords,
  saveQuizPasswords,
} from '@/utils/quizPasswords';

interface UseQuizAssignArgs {
  user: AuthContextType['user'];
  widgetId: string;
  config: QuizConfig;
  rosters: DashboardContextValue['rosters'];
  addToast: DashboardContextValue['addToast'];
  updateWidget: DashboardContextValue['updateWidget'];
  canAccessFeature: AuthContextType['canAccessFeature'];
  /** The teacher may share join codes, so a student link is copied. */
  joinCodeAllowed: boolean;
  quizAssignmentMode: ReturnType<AuthContextType['getAssignmentMode']>;
  kindTag: { widgetKind: QuizWidgetKind };
  /** Quiz assigns in Assessment Mode and saves last-used rules; Review does neither. */
  assessmentAssign: boolean;
  assignPeriodCtx: AssignPeriodAccessContext | undefined;
  plcs: Plc[];
  writtenOnPaperOn: boolean;
  printedVersionsOn: boolean;
  loadQuiz: (meta: QuizMetadata) => Promise<QuizData | null>;
  loadBankContentsForQuiz: UseBankSourcesResult['loadBankContentsForQuiz'];
  saveQuiz: UseQuizResult['saveQuiz'];
  saveDriveSnapshot: UseQuizResult['saveDriveSnapshot'];
  attachSyncLinkage: UseQuizResult['attachSyncLinkage'];
  loadSyncedTranslations: UseQuizResult['loadSyncedTranslations'];
  getDriveFileAsBlob: ReturnType<typeof useGoogleDrive>['getDriveFileAsBlob'];
  isDistrictCopy: (meta: QuizMetadata) => boolean;
  autoTranslateTargetedLocales: (
    meta: QuizMetadata,
    data: QuizData,
    overridesByKey: Record<string, StudentOverride>
  ) => Promise<QuizMetadata['translations']>;
  freezeForAssign: (data: QuizData) => Promise<string | undefined>;
  queuePrintedGroups: (
    assignmentId: string,
    quiz: QuizData,
    picks: PrintedGroupPick[],
    index: QuizMetadata['translations'],
    then?: PaperReprintGroup[],
    resolved?: ResolvedQuizAssignment | null
  ) => Promise<void>;
  createAssignment: UseQuizAssignmentsResult['createAssignment'];
  setAssignmentTargetSkippedCount: UseQuizAssignmentsResult['setAssignmentTargetSkippedCount'];
  setAssignmentTargets: UseSetAssignmentTargetsResult['setAssignmentTargets'];
  setAssignSkippedByAssignmentId: Dispatch<
    SetStateAction<
      Record<string, { ref: StudentTargetRef; reason: SkipReason }[]>
    >
  >;
  saveLastAssignSettings: LastQuizAssignSettings['save'];
}

// A fresh handler every render, as the inline JSX prop it replaces was.
export const useQuizAssign = ({
  user,
  widgetId,
  config,
  rosters,
  addToast,
  updateWidget,
  canAccessFeature,
  joinCodeAllowed,
  quizAssignmentMode,
  kindTag,
  assessmentAssign,
  assignPeriodCtx,
  plcs,
  writtenOnPaperOn,
  printedVersionsOn,
  loadQuiz,
  loadBankContentsForQuiz,
  saveQuiz,
  saveDriveSnapshot,
  attachSyncLinkage,
  loadSyncedTranslations,
  getDriveFileAsBlob,
  isDistrictCopy,
  autoTranslateTargetedLocales,
  freezeForAssign,
  queuePrintedGroups,
  createAssignment,
  setAssignmentTargetSkippedCount,
  setAssignmentTargets,
  setAssignSkippedByAssignmentId,
  saveLastAssignSettings,
}: UseQuizAssignArgs) => {
  const onAssign = async (
    meta: QuizMetadata,
    behavior: QuizBehaviorSettings,
    plcOptions: PlcOptions,
    rosterIds: string[],
    dueAt: number | null,
    targeting: AssignTargetingValue,
    preloadedQuizData?: QuizData | null,
    dueAtByRosterId?: Record<string, number>,
    stepper?: QuizStepperAssign
  ): Promise<void> => {
    // A failure rejects so the stepper stays open and shows it inline.
    const fail = (message: string): never => {
      throw new Error(message);
    };
    // F1 fix — reuse the content QuizManager already fetched for the
    // B2 override editor (when the teacher expanded individual
    // targeting) instead of hitting Drive a second time. Class-wide
    // assigns never populate `preloadedQuizData`, so they still fetch
    // exactly once, here.
    const data = preloadedQuizData ?? (await loadQuiz(meta));
    if (!data) throw new Error('Could not load the quiz.');
    // Autosave persists unfinished work, so assign can no longer assume
    // a saved quiz is a finished one.
    const blocker = quizAssignBlocker(data);
    if (blocker) {
      fail(`This quiz can't be assigned yet: ${blocker}.`);
      return;
    }
    // Behavior comes from the assign modal — the quiz's saved settings
    // plus any per-assignment overrides the teacher made there.
    const {
      sessionMode: mode,
      sessionOptions,
      attemptLimit,
    } = assessmentAssign ? toAssessmentBehavior(behavior) : behavior;

    // Bank slots freeze into a Drive snapshot so grading sees the pool.
    let assignQuestions = data.questions;
    let assignStimuli = data.stimuli;
    let assignDriveFileId = meta.driveFileId;
    let resolvedDriveFileId: string | undefined;
    let sessionBankSlots: QuizSessionBankSlot[] | undefined;
    if (quizHasBankSlots(data)) {
      if (mode !== 'student') {
        fail(
          'Random bank draws need Assessment Mode. Switch to Assessment Mode and try again.'
        );
        return;
      }
      let resolved: ReturnType<typeof resolveQuizAssignment>;
      try {
        const contents = await loadBankContentsForQuiz(data);
        resolved = resolveQuizAssignment(data, contents);
      } catch (err) {
        if (err instanceof BankSlotResolutionError) {
          fail(err.problems.map((p) => p.message).join(' '));
        } else {
          logError('QuizWidget.assignment.resolveBanks', err, {
            quizId: meta.id,
          });
          fail(
            err instanceof Error
              ? err.message
              : 'Could not load the question banks for this quiz.'
          );
        }
        return;
      }
      try {
        resolvedDriveFileId = await saveDriveSnapshot({
          ...data,
          questions: resolved.questions,
          stimuli: resolved.stimuli,
          bankSlots: undefined,
          order: undefined,
        });
      } catch (err) {
        logError('QuizWidget.assignment.saveDriveSnapshot', err, {
          quizId: meta.id,
        });
        fail(
          'Could not save the assignment copy to Google Drive. Check your Drive connection and try again.'
        );
        return;
      }
      assignQuestions = resolved.questions;
      assignStimuli = resolved.stimuli;
      assignDriveFileId = resolvedDriveFileId;
      sessionBankSlots = resolved.sessionSlots;
    }

    // Hidden option ids resolve to option text here so they never reach a student-readable pointer doc.
    const {
      warnings: hiddenOptionWarnings,
      mixedTargeting,
      resolvedTargeting,
    } = resolveAssignTargeting({
      questions: data.questions,
      assignQuestions,
      targeting,
      stepperClasses: stepper?.classes,
      rosters,
      rosterIds,
    });
    for (const warning of hiddenOptionWarnings) {
      addToast(warning, 'warning');
    }

    // Languages the targeted students need are translated before publish, so nobody waits on a teacher step.
    const translationIndex =
      stepper?.audience === 'staff'
        ? meta.translations
        : await autoTranslateTargetedLocales(
            meta,
            data,
            resolvedTargeting.overridesByKey
          );

    // `classIds` feeds the student SSO gate via Firestore rules.
    const { derived, periodGate, sessionPeriodAccess } =
      buildAssignSessionTargets({
        mode,
        rosters,
        rosterIds,
        periodPlan: targeting.periodPlan,
        sharedWindow: resolvedTargeting,
        bellWindow: assignPeriodCtx?.bellWindow,
        manualStart: stepper?.manualStart,
      });
    // Only a class-gated quiz can hold its questions back, so a password without one would leave it open.
    if (
      stepper?.passwords &&
      hasAssignPasswords(stepper.passwords) &&
      !sessionPeriodAccess
    )
      fail(
        'A quiz password works only for a self-paced quiz with a class. Select a class or turn off Require a password.'
      );

    // PLC link only (D2): results pool server-side, no sheet is created here.
    const selectedPlc =
      plcOptions.plcMode && plcOptions.plcId
        ? plcs.find((p) => p.id === plcOptions.plcId)
        : undefined;
    // Cold load: the PLC list may not have arrived, so the assign goes out unshared.
    if (plcOptions.plcMode && plcOptions.plcId && user && !selectedPlc) {
      addToast(
        "PLC info wasn't ready yet — the assignment was created without PLC sharing. Try again in a moment.",
        'warning'
      );
    }
    const { plcLinkage, plcPoolSyncGroupId, plcTemplateSyncGroupId } =
      await resolveQuizPlcLinkageForAssign({
        plc: user ? selectedPlc : undefined,
        uid: user?.uid ?? '',
        meta,
        data,
        plcLibrary: plcOptions.plcLibrary ?? [],
        canPromote: !isDistrictCopy(meta),
        attachSyncLinkage,
        loadSyncedTranslations,
        logScope: 'QuizWidget.assignment',
      });

    let paperWritten: {
      batchId: string;
      questionIds: string[];
      seats: number;
    } | null = null;
    let printWritten: (() => void) | null = null;
    let saveBoxSetup: (() => Promise<void>) | null = null;
    if (stepper?.writtenOnPaper && user && writtenOnPaperOn) {
      const { boxSizes, boxStyles } = changedPaperBoxSetup(
        data.questions,
        stepper.writtenOnPaper.boxSizes,
        stepper.writtenOnPaper.boxStyles
      );
      if (
        Object.keys(boxSizes).length > 0 ||
        Object.keys(boxStyles).length > 0
      ) {
        assignQuestions = withPaperBoxStyles(
          withPaperBoxSizes({ questions: assignQuestions }, boxSizes),
          boxStyles
        ).questions;
        // Saved after the assignment, so a failure never leaves the quiz changed; a District copy is read-only.
        if (!isDistrictCopy(meta)) {
          saveBoxSetup = async () => {
            try {
              await saveQuiz(
                withPaperBoxStyles(
                  withPaperBoxSizes({ ...data }, boxSizes),
                  boxStyles
                ),
                meta.driveFileId
              );
            } catch (err) {
              if (err instanceof SyncedQuizVersionConflictError) {
                addToast(
                  'Another teacher published an update to this quiz, so your answer-sheet changes were not saved to it. The sheets still print.',
                  'warning'
                );
              } else {
                logError('QuizWidget.assignment.writtenBoxSetup', err, {
                  quizId: meta.id,
                });
                addToast(
                  'The answer-sheet changes were not saved to the quiz. The sheets still print.',
                  'warning'
                );
              }
            }
          };
        }
      }
      const plan = planHybridWrittenBatch({
        quiz: { ...data, questions: assignQuestions },
        classes: stepper.classes,
        rosters,
        spareCount: stepper.writtenOnPaper.spares,
        scoreBubbles: canAccessFeature(PAPER_SCORE_BUBBLES_FEATURE),
        rubricPages: canAccessFeature(PAPER_RUBRIC_PAGES_FEATURE),
        batchId: crypto.randomUUID(),
        now: Date.now(),
      });
      if (!plan.ok && plan.reason === 'too-many-pages') {
        fail(
          `This sheet needs ${plan.pageCount} pages. The most one sheet can print is ${MAX_SHEET_PAGE}.`
        );
        return;
      }
      if (!plan.ok) {
        fail(
          'None of the assigned questions are written. Choose On the device for written answers.'
        );
        return;
      }
      const boxImages = hybridBoxImages(assignQuestions, plan.questionIds);
      const writtenImages: Record<string, string> = {};
      let releaseImages: (() => void) | null = null;
      if (boxImages.size > 0) {
        const images = await resolveStimulusImages(
          [...boxImages.values()],
          browserStimulusImageDeps(
            async (fileId) => (await getDriveFileAsBlob(fileId))?.blob ?? null
          )
        );
        if (images.failed.length > 0) {
          images.release();
          fail(stimulusLoadErrorMessage(images.failed));
          return;
        }
        releaseImages = images.release;
        for (const [id, image] of boxImages) {
          const src = images.src[image.id];
          if (src) writtenImages[id] = src;
        }
      }
      try {
        await savePaperBatch(user.uid, plan.batch);
      } catch (err) {
        releaseImages?.();
        logError('QuizWidget.assignment.writtenOnPaper', err, {
          quizId: meta.id,
        });
        fail('Could not save the written response sheets. Try again.');
        return;
      }
      paperWritten = {
        batchId: plan.batch.id,
        questionIds: plan.questionIds,
        seats: Object.keys(plan.batch.seats).length,
      };
      const release = releaseImages;
      printWritten = () =>
        printPaperSheets({
          ...hybridPrintJob(
            { ...data, questions: assignQuestions },
            plan.batch,
            plan.sheets,
            writtenImages
          ),
          ...(release ? { onImagesReady: release } : {}),
        });
    }

    // Frozen after the box setup, so a reprint from the copy matches the printed sheets.
    const frozenDriveFileId = resolvedDriveFileId
      ? undefined
      : await freezeForAssign({ ...data, questions: assignQuestions });

    const assignNow = Date.now();
    let assignmentSaved = false;
    try {
      const createOptions = buildAssignCreateOptions({
        widgetKind: kindTag.widgetKind,
        assignmentMode: quizAssignmentMode,
        mode,
        now: assignNow,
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
        districtCopy: isDistrictCopy(meta),
        translationIndex,
        studentTimes: targeting.periodPlan?.studentTimes === true,
      });
      const { id: assignmentId, code } = await createAssignment(
        buildAssignQuizRef({
          meta,
          data,
          driveFileId: assignDriveFileId,
          questions: assignQuestions,
          stimuli: assignStimuli,
        }),
        buildAssignSettings({
          mode,
          sessionOptions,
          attemptLimit,
          dueAt,
          dueAtByRosterId,
          plcOptions,
          plcLinkage,
          resolvedDriveFileId,
          frozenDriveFileId,
        }),
        createOptions
      );
      assignmentSaved = true;
      if (stepper?.passwords) {
        // The session already carries passwordAll, so a failed save keeps the quiz shut.
        await saveQuizPasswords(
          assignPasswordsRequest(assignmentId, stepper.passwords)
        ).catch((err: unknown) => {
          console.warn('[QuizWidget] quiz password not saved:', err);
          addToast(
            'The quiz password was not saved. Open the quiz settings and set it again.',
            'error'
          );
        });
      }
      printWritten?.();
      await saveBoxSetup?.();
      if (printedVersionsOn && stepper?.printedGroups?.length) {
        // Neither the plan write nor the translation load holds up the rest of assign.
        if (user?.uid)
          void savePrintedCopyPlan(
            user.uid,
            assignmentId,
            stepper.printedGroups.map(printedCopyPlan)
          ).catch((err: unknown) =>
            console.warn('[QuizWidget] printed group plan not saved:', err)
          );
        // Bank pulls print from the pools this assignment froze, like its students' draws.
        void queuePrintedGroups(
          assignmentId,
          sessionBankSlots ? data : { ...data, questions: assignQuestions },
          stepper.printedGroups,
          translationIndex,
          undefined,
          sessionBankSlots
            ? resolvedFromSession(
                assignQuestions,
                assignStimuli ?? [],
                sessionBankSlots
              )
            : null
        ).catch((err: unknown) =>
          console.warn('[QuizWidget] printed groups not queued:', err)
        );
      }
      if (user?.uid)
        saveAssignFinalScore({
          uid: user.uid,
          assignmentId,
          behavior: { finalScore: behavior.finalScore, attemptLimit },
          logScope: 'QuizWidget.assignment',
        });
      if (assessmentAssign) {
        saveLastAssignSettings({
          sessionMode: mode,
          sessionOptions,
          attemptLimit,
        });
      }

      // M17 B3 acceptance criterion: class-wide (`targetMode: 'class'`)
      // assignments never invoke the CF — zero behavior change from
      // today. Individual targeting fans the pick-list out to
      // `/student_assignments` pointer docs; skipped refs are surfaced,
      // never silently dropped.
      const targetsResult = await applyAssignTargetsCall({
        targetsCall: buildAssignTargetsCall({
          assignmentId,
          mixedTargeting,
          resolvedTargeting,
        }),
        setAssignmentTargets,
        setAssignmentTargetSkippedCount,
        notify: addToast,
        logScope: 'QuizWidget.assignment',
      });
      if (targetsResult && targetsResult.skipped.length > 0) {
        setAssignSkippedByAssignmentId((prev) => ({
          ...prev,
          [assignmentId]: targetsResult.skipped,
        }));
      }

      // Persist the teacher's last-used rosters per quiz so
      // re-launching the same quiz pre-selects the same classes.
      updateWidget(
        widgetId,
        {
          config: buildAssignedWidgetConfig({
            config,
            meta,
            assignmentId,
            plcOptions,
            rosterIds,
          }),
        },
        { pickItem: true }
      );
      const url = `${window.location.origin}/quiz?code=${code}`;
      const start = {
        initialStatus: createOptions.initialStatus,
        periodAccess: createOptions.periodAccess,
        openAt: resolvedTargeting.openAt,
      };
      const toastFor = (link: 'copied' | 'failed' | 'none') =>
        addToast(
          assignCreatedToast(start, link, assignNow),
          link === 'failed' ? 'info' : 'success'
        );
      if (quizAssignmentMode !== 'view-only' && !joinCodeAllowed) {
        toastFor('none');
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        void navigator.clipboard
          .writeText(url)
          .then(() => toastFor('copied'))
          .catch(() => toastFor('failed'));
      } else {
        toastFor('failed');
      }
    } catch (err) {
      // Drop the written-sheet batch when its assignment never saved.
      if (paperWritten && !assignmentSaved && user) {
        void deletePaperBatch(user.uid, paperWritten.batchId).catch(
          () => undefined
        );
      }
      const message =
        err instanceof Error ? err.message : 'Failed to start session';
      // Once saved, the assignment exists, so the stepper closes as before.
      if (assignmentSaved) addToast(message, 'error');
      else fail(message);
    }
  };

  return { onAssign };
};
