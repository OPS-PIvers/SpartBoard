import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { withIssuedClassIds } from '@/utils/sessionClassIds';
import { issuedClassEdit } from '@/utils/assignmentClassEdit';
import { wellFormedQuizResponse } from '@/utils/quizResponseShape';
import {
  QUIZ_TIME_LIMIT_FEATURE,
  clampQuizTimeLimitMinutes,
} from '@/utils/quizTimeLimit';
import { useState, useEffect, useCallback, useContext, useRef } from 'react';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  onSnapshot,
  getDoc,
  getDocs,
  addDoc,
  query,
  runTransaction,
  where,
  orderBy,
  serverTimestamp,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, isAuthBypass } from '@/config/firebase';
import { QuizDriveService } from '@/utils/quizDriveService';
import { MockQuizDriveService } from '@/utils/mockQuizDriveService';
import { audienceSessionFields } from '@/utils/staffAudience';
import type { TranslationLoader } from '@/utils/quizTranslationPublish';
import {
  enforceSessionSizeBudget,
  estimateReadAloudManifestBytes,
  estimateReadAloudPartCount,
  loadTranslationsForPublish,
  targetedLocaleCounts,
  SESSION_DOC_BYTE_BUDGET,
} from '@/utils/quizTranslationPublish';
import {
  collectLocalizedFibAnswers,
  keepTeacherAccepted,
  lenientLocalesFor,
} from '@/utils/quizFibAnswers';
import { tabAwaySessionFields } from '@/utils/tabAwayLimit';
import {
  PAGE_PROTECTIONS_FEATURE,
  SCHOOL_PROFILE_FEATURE,
  pageProtectionSessionFields,
  schoolProfileSessionField,
} from '@/utils/pageProtections';
import { readAllDocsPaged } from '@/utils/firestorePaging';
import { INPUT_SIGNALS_FEATURE } from '@/utils/inputSignals';
import {
  addJoinCodeOwnerToBatch,
  addJoinCodePointerToBatch,
  deleteJoinCodePointerFromBatch,
} from '@/utils/quizJoinCodes';
import { invalidateSessionViewCount } from './useSessionViewCount';
import { mirrorPlcAssignmentStatus } from './usePlcAssignmentIndex';
import { writePlcAssignmentTemplate } from './usePlcAssignments';
import type {
  PlcLinkage,
  QuizAssignment,
  QuizAssignmentSettings,
  QuizAssignmentStatus,
  QuizAssignmentSyncLinkage,
  QuizData,
  QuizPublicQuestion,
  QuizQuestion,
  QuizResponse,
  QuizResultsOverride,
  QuizSession,
  QuizSessionMode,
  QuizSessionOptions,
  ResultsProtection,
  SharedQuizAssignment,
  AssignmentWindowFields,
} from '@/types';
import { buildRevealedExplanations } from '@/utils/quizExplanations';
import { sessionTotalQuestions } from '@/utils/quizBankDraw';
import { sessionSectionsFor } from '@/utils/quizSections';
import { deleteLiveLog } from '@/utils/quizLiveViewStore';
import {
  QUIZ_CONTENT_COLLECTION,
  QUIZ_CONTENT_DOC,
  QUIZ_READ_ALOUD_DOC,
  type QuizSessionContent,
} from '@/utils/quizSessionContent';
import * as syncPoints from '@/hooks/quizAssignments/syncPoints';
import * as modifiedLevels from '@/hooks/quizAssignments/modifiedLevelWrites';
import {
  normalizeQuizQuestions,
  normalizeSharedRubricSnapshots,
} from '@/utils/quizQuestionNormalize';
import { quizHasBankSlots } from '@/utils/questionBanks';
import {
  buildSharedQuizContent,
  restoreSharedQuizContent,
} from '@/utils/quizShareContent';
import {
  projectSessionStimuli,
  readAloudTextByStimulusId,
} from '@/utils/quizStimuli';
import { dedupeQuestionsById } from '@/utils/quizMaxPoints';
import {
  QUIZ_SESSIONS_COLLECTION,
  RESPONSES_COLLECTION,
  toPublicQuestion,
} from './useQuizSession';
import {
  callJoinSyncedQuizGroup,
  callLeaveSyncedQuizGroup,
  createSyncedQuizGroup,
  isSyncedQuizGroupParticipant,
  pullSyncedQuizContent,
} from './useSyncedQuizGroups';
import { logError } from '@/utils/logError';
import { resolveAllowAnonymousJoin } from '@/utils/anonymousJoinStamp';
import { migrateQuizMetadataShape } from '@/utils/quizSyncMigration';
import { responseHasArtifacts } from '@/utils/responseArtifacts';
import { AuthContext } from '@/context/AuthContextValue';
import {
  readQuizHandRaiseMode,
  resolveGateBuildingIds,
  resolveQuizHandRaiseEnabled,
} from '@/utils/quizHandRaise';
import { getPlcMemberEmails, importedPlcLinkage } from '@/utils/plc';
import { prepareQuizReadAloudInBackground } from '@/utils/quizReadAloudApi';
import { readAloudTranslationLocales } from '@/config/quizReadAloud';
import { assertAskable, keepOrder } from '@/utils/quizSessionQuestions';
import { freshQuestionIdsByLocale } from '@/utils/quizTranslationIndex';
import {
  buildScoreOnSubmitKey,
  mergeScoreOnSubmitKey,
  quizNeedsManualGrading,
  SCORE_ON_SUBMIT_KEY_DOC,
} from '@/utils/quizScoreOnSubmit';
import { viewAsDirectSave } from '@/utils/viewAsAudit';
import {
  answersWithoutVerdicts,
  visibilityShowsResponses,
} from '@/utils/quizResultsVisibility';
import {
  assignmentFrozenFileId,
  hasEveryCurrentAnswerKey,
  resolveQuizAssignContent,
} from '@/utils/quizAssignBankDraw';
import {
  nextRemovedClasses,
  withLinkedSections,
} from '@/utils/sessionClassFilter';
import {
  batchUpdateWithPaths,
  periodAccessWrites,
} from '@/utils/periodAccessWrites';
import {
  syncedQuizContentFields,
  type SyncedQuizContentFields,
} from '@/utils/syncedQuizContent';
import { useSandboxedQuizAssignments } from './useTourSandboxed';
import { useSetAssignmentTargets } from './useSetAssignmentTargets';
import {
  EMPTY_ASSIGN_TARGETING_VALUE,
  hasStudentPointers,
} from '@/utils/studentTargetRef';
import {
  buildAssignCreateOptions,
  buildAssignQuizRef,
} from '@/hooks/quizAssign/builders';
import { QUIZ_WHITEBOARD_FEATURE_ID } from '@/utils/quizMediaAccess';
import {
  deriveRunState,
  type AssignmentLifecycleEvent,
} from '@/utils/sessionLifecycle';
import {
  furthestQuestionIndex,
  reopenSessionPatch,
} from '@/utils/quizSessionPhase';
import { liftExpiredQuizClose } from './quizAssignments/liftExpiredClose';
import { isReviewGame } from '@/utils/quizWidgetKind';
import {
  END_TURN_IN_DELAY_MS,
  finalizeOpenQuizResponses,
} from '@/utils/quizFinalizeOpenResponses';
import {
  responsesAnsweringRemoved,
  shouldCheckSyncRemovals,
} from '@/utils/districtLibraryOrigin';
import { withVerifiedClassesRetry } from '@/utils/verifiedClassesRefresh';

import {
  buildResponseGradingContext,
  buildRevealedAnswers,
  buildRevealedRubricExamples,
  buildRevealedRubrics,
  classPublishPatch,
  classPublishWriter,
  gradeResponseForPublish,
  hiddenResultsPatch,
  holdsAnswerKey,
  limitKeyToServed,
  revealedRubricsFor,
  publishScoreFields,
  selectQuestionTranslations,
  servedModificationLevel,
  withCalcRevealed,
  type QuizTranslationsByLocale,
  type ResponseGradingContext,
} from './quizAssignments/publishGrading';

import {
  migrateLegacyAssignmentShape,
  migrateSyncLinkageShape,
  sanitizeClassPeriodByClassId,
  type LegacyPlcShape,
  type LegacySyncLinkageShape,
} from './quizAssignments/legacyShape';

import {
  countPendingPaperTranscripts,
  HAND_RAISE_GATE_TIMEOUT_MS,
  hasPaperWrittenAnswer,
  isHandRaiseGatePending,
  previousAnswersSessionFields,
  sessionOptionsToSessionPatch,
  submitProtectionField,
  submitProtectionEdit,
  publishSubmitLevelWrites,
} from './quizAssignments/sessionPatch';

import {
  buildPublishedKey,
  publishedKeyRef,
  refreshPublishedKey,
} from './quizAssignments/publishedKey';
import { commitReopen } from './quizAssignments/reopenFields';
import { convertQuizToPerClass } from './quizAssignments/perClassConversion';
import { quizGradeDoc, quizGradeRef } from './quizAssignments/gradeDocs';
import {
  allocateJoinCode,
  applyGradeWrite,
  commitPaperWrittenPatches,
  commitQuizLifecycle,
  commitResponsePatches,
  QUIZ_ASSIGNMENTS_COLLECTION,
  readPublishSession,
  type ResponsePatch,
  type ResponseWrite,
} from './quizAssignments/writers';

export {
  buildResponseGradingContext,
  buildRevealedAnswers,
  buildRevealedRubricExamples,
  buildRevealedRubrics,
  classPublishPatch,
  gradeResponseForPublish,
  hiddenResultsPatch,
  hasVerdicts,
  publishScoreFields,
  refreshedKeyFields,
  rescoreReveals,
  selectQuestionTranslations,
  verdictsPatch,
} from './quizAssignments/publishGrading';
export { countPendingPaperTranscripts } from './quizAssignments/sessionPatch';
import type {
  SharedAssignmentImportMode,
  UseQuizAssignmentsResult,
} from './quizAssignments/types';

export type {
  AssignmentQuizRef,
  QuizAssignmentSettingsPatch,
  SharedAssignmentImportMode,
  UseQuizAssignmentsResult,
} from './quizAssignments/types';
import { librarySharePath } from '@/utils/shareRoutes';

const SHARED_ASSIGNMENTS_COLLECTION = 'shared_assignments';

const scoreKeyRef = (userId: string, assignmentId: string) =>
  doc(
    db,
    'users',
    userId,
    QUIZ_ASSIGNMENTS_COLLECTION,
    assignmentId,
    'key',
    SCORE_ON_SUBMIT_KEY_DOC
  );

export const useQuizAssignments = (
  userId: string | undefined
): UseQuizAssignmentsResult => {
  const [assignments, setAssignments] = useState<QuizAssignment[]>([]);
  const [loading, setLoading] = useState<boolean>(!!userId);
  const [error, setError] = useState<string | null>(null);

  const assignmentsRef = useRef<QuizAssignment[]>(assignments);
  useEffect(() => {
    assignmentsRef.current = assignments;
  }, [assignments]);
  const { setAssignmentTargets } = useSetAssignmentTargets();

  const authContext = useContext(AuthContext);
  const googleAccessToken = authContext?.googleAccessToken ?? null;
  const refreshGoogleToken = authContext?.refreshGoogleToken;
  const orgId = authContext?.orgId ?? null;
  const translationLoader = useCallback((): TranslationLoader | null => {
    if (isAuthBypass) return userId ? new MockQuizDriveService(userId) : null;
    return googleAccessToken
      ? new QuizDriveService(googleAccessToken, refreshGoogleToken)
      : null;
  }, [googleAccessToken, refreshGoogleToken, userId]);
  const mediaResponseGranted =
    authContext?.canAccessQuizMediaResponse?.() === true;
  const whiteboardResponseGranted =
    mediaResponseGranted &&
    authContext?.canAccessFeature?.(QUIZ_WHITEBOARD_FEATURE_ID) === true;
  const tabAwayTimerOn =
    authContext?.canAccessFeature?.('tab-away-timer') === true;
  const scoreOnSubmitOn =
    authContext?.canAccessFeature?.('quiz-score-on-submit') === true;
  const submitPublishOn = scoreOnSubmitOn;
  const timeLimitOn =
    authContext?.canAccessFeature?.(QUIZ_TIME_LIMIT_FEATURE) === true;
  const stimulusQuotesOn =
    authContext?.canAccessFeature?.('quiz-stimulus-quotes') === true;
  const passageToolsOn =
    authContext?.canAccessFeature?.('quiz-passage-tools') === true;
  const inputSignalsOn =
    authContext?.canAccessFeature?.(INPUT_SIGNALS_FEATURE) === true;
  const pageProtectionsOn =
    authContext?.canAccessFeature?.(PAGE_PROTECTIONS_FEATURE) === true;
  const schoolProfileOn =
    authContext?.canAccessFeature?.(SCHOOL_PROFILE_FEATURE) === true;
  const authRef = useRef(authContext);
  useEffect(() => {
    authRef.current = authContext;
  }, [authContext]);
  const resolveHandRaiseMode = useCallback(async (): Promise<
    ReturnType<typeof readQuizHandRaiseMode>
  > => {
    const deadline = Date.now() + HAND_RAISE_GATE_TIMEOUT_MS;
    while (isHandRaiseGatePending(authRef.current) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const ctx = authRef.current;
    return readQuizHandRaiseMode(
      ctx?.featurePermissions,
      resolveGateBuildingIds(ctx?.buildingIds, ctx?.selectedBuildings)
    );
  }, []);

  const toGatedPublicQuestion = useCallback(
    (
      question: QuizQuestion,
      translations?: QuizTranslationsByLocale,
      freshQuestionIdsByLocale?: Record<string, ReadonlySet<string>>
    ): QuizPublicQuestion => {
      const projected = toPublicQuestion(
        question,
        selectQuestionTranslations(
          question.id,
          translations,
          freshQuestionIdsByLocale,
          question
        )
      );
      const keepRecording =
        mediaResponseGranted &&
        (projected.recording?.mode !== 'whiteboard' ||
          whiteboardResponseGranted);
      if (keepRecording || !projected.recording) return projected;
      const { recording: _stripped, ...rest } = projected;
      return rest;
    },
    [mediaResponseGranted, whiteboardResponseGranted]
  );

  const projectPublicQuestionForMode = useCallback(
    (
      question: QuizQuestion,
      mode: QuizSessionMode,
      showLearningTargets?: boolean,
      translations?: QuizTranslationsByLocale,
      freshQuestionIdsByLocale?: Record<string, ReadonlySet<string>>
    ): QuizPublicQuestion => {
      const gated = toGatedPublicQuestion(
        question,
        translations,
        freshQuestionIdsByLocale
      );
      const { targets: _targets, ...withoutTargets } = gated;
      const projected = showLearningTargets ? gated : withoutTargets;
      if (mode === 'student' || !projected.recording) return projected;
      const { recording: _stripped, ...rest } = projected;
      return rest;
    },
    [toGatedPublicQuestion]
  );

  const [prevUserId, setPrevUserId] = useState(userId);
  if (userId !== prevUserId) {
    setPrevUserId(userId);
    if (!userId) {
      setAssignments([]);
      setLoading(false);
      setError(null);
    } else {
      setLoading(true);
    }
  }

  useEffect(() => {
    if (!userId) return;

    const q = query(
      collection(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION),
      orderBy('createdAt', 'desc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setAssignments(
          snap.docs.map((d) => {
            const raw = { ...d.data(), id: d.id } as QuizAssignment &
              LegacyPlcShape &
              LegacySyncLinkageShape;
            const assignment: QuizAssignment = migrateSyncLinkageShape(
              migrateLegacyAssignmentShape(raw)
            );
            return assignment;
          })
        );
        setLoading(false);
      },
      (err) => {
        console.error('[useQuizAssignments] Firestore error:', err);
        setError('Failed to load assignments');
        setLoading(false);
      }
    );
    return unsub;
  }, [userId]);

  const createAssignment = useCallback<
    UseQuizAssignmentsResult['createAssignment']
  >(
    async (quiz, settings, options) => {
      const {
        initialStatus = 'active',
        classIds,
        rosterIds,
        classPeriodByClassId,
        dueAtByClassId,
        syncedFrom,
        mode: assignmentMode = 'submissions',
        skipPlcTemplateWrite = false,
        plcTemplateSyncGroupId,
        plcPoolSyncGroupId,
        targetMode,
        targetGroupIds,
        overridesBySourcedId,
        openAt,
        closeAt,
        workKind,
        bankSlots,
        translationIndex,
        lenientTranslatedFib,
        accessMode,
        periodAccess,
        widgetKind,
        gameDurationMs,
        paperBatchId,
        paperWritten,
        manualLate,
        studentTimes,
        passwordAll,
      } = await withIssuedClassIds(options ?? {});
      if (!userId) throw new Error('Not authenticated');
      const perPeriod =
        !!accessMode && !!periodAccess && Object.keys(periodAccess).length > 0;
      const dueLocks =
        perPeriod &&
        accessMode === 'assessment' &&
        closeAt != null &&
        closeAt === settings.dueAt;
      const dueLockField = dueLocks
        ? { dueLocks: true }
        : perPeriod &&
            accessMode === 'assessment' &&
            closeAt == null &&
            settings.dueAt != null &&
            manualLate === true
          ? { dueLocks: false }
          : {};
      const studentTimesField =
        perPeriod && studentTimes ? { studentTimes: true as const } : {};
      const hasBankSlots = !!bankSlots && bankSlots.length > 0;
      if (
        hasBankSlots &&
        settings.sessionMode !== 'student' &&
        settings.sessionMode !== 'game'
      ) {
        throw new Error('Random bank draws need Assessment Mode');
      }
      const targetClassIds = (classIds ?? []).filter(
        (id): id is string => typeof id === 'string' && id.length > 0
      );
      const targetRosterIds = (rosterIds ?? []).filter(
        (id): id is string => typeof id === 'string' && id.length > 0
      );
      const targetClassPeriodByClassId = sanitizeClassPeriodByClassId(
        classPeriodByClassId,
        targetClassIds
      );

      const assignmentId = crypto.randomUUID();
      const code = await allocateJoinCode();
      const now = Date.now();
      const isViewOnlyShare = assignmentMode === 'view-only';
      const handRaiseMode = isViewOnlyShare
        ? 'force-off'
        : await resolveHandRaiseMode();
      const allowAnonymousJoin = await resolveAllowAnonymousJoin(
        () => authRef.current,
        userId,
        targetRosterIds
      );
      assertAskable(quiz.questions, isViewOnlyShare);
      const sessionQuestions = dedupeQuestionsById(quiz.questions);
      const questionSnapshot = sessionQuestions.flatMap((question) =>
        (question.targets?.length ?? 0) > 0 || question.dok != null
          ? [
              {
                id: question.id,
                ...(question.targets?.length
                  ? { targets: question.targets }
                  : {}),
                ...(question.dok != null ? { dok: question.dok } : {}),
              },
            ]
          : []
      );

      const assignment: QuizAssignment = {
        id: assignmentId,
        ...(widgetKind ? { widgetKind } : {}),
        ...(submitPublishOn ? { answerPoints: true } : {}),
        extraPickScoring: true,
        quizId: quiz.id,
        quizTitle: quiz.title,
        quizDriveFileId: quiz.driveFileId,
        ...(questionSnapshot.length > 0 ? { questionSnapshot } : {}),
        teacherUid: userId,
        code,
        status: initialStatus,
        createdAt: now,
        updatedAt: now,
        className: settings.className,
        sessionMode: settings.sessionMode,
        sessionOptions: settings.sessionOptions,
        ...(settings.plc ? { plc: settings.plc } : {}),
        teacherName: settings.teacherName,
        periodName: settings.periodName,
        periodNames: settings.periodNames,
        ...(settings.dueAt != null ? { dueAt: settings.dueAt } : {}),
        ...(settings.dueAtHasTime
          ? { dueAtHasTime: settings.dueAtHasTime }
          : {}),
        ...(settings.dueAtByRosterId &&
        Object.keys(settings.dueAtByRosterId).length > 0
          ? { dueAtByRosterId: settings.dueAtByRosterId }
          : {}),
        attemptLimit: settings.attemptLimit ?? null,
        ...(targetRosterIds.length > 0 ? { rosterIds: targetRosterIds } : {}),
        ...syncPoints.syncedFromFields(syncedFrom, sessionQuestions),
        mode: assignmentMode,
        ...(targetMode ? { targetMode } : {}),
        ...(targetGroupIds && targetGroupIds.length > 0
          ? { targetGroupIds }
          : {}),
        ...(overridesBySourcedId && Object.keys(overridesBySourcedId).length > 0
          ? { overridesBySourcedId }
          : {}),
        ...(openAt != null && !perPeriod ? { openAt } : {}),
        ...(closeAt != null && !perPeriod ? { closeAt } : {}),
        ...dueLockField,
        ...studentTimesField,
        ...(settings.resolvedDriveFileId
          ? { resolvedDriveFileId: settings.resolvedDriveFileId }
          : {}),
        ...(settings.frozenDriveFileId
          ? { frozenDriveFileId: settings.frozenDriveFileId }
          : {}),
        ...(perPeriod ? { accessMode, periodAccess } : {}),
        ...(paperBatchId ? { paper: true as const, paperBatchId } : {}),
        ...(paperWritten && !paperBatchId
          ? {
              writtenOnPaper: true as const,
              paperBatchId: paperWritten.batchId,
              paperWrittenQuestionIds: paperWritten.questionIds,
              paperWrittenSeats: paperWritten.seats,
            }
          : {}),
        ...audienceSessionFields(options?.audience),
      };

      const mode = settings.sessionMode;
      const reviewGame = isReviewGame({
        widgetKind,
        sessionMode: mode,
        mode: assignmentMode,
      });
      const opts = settings.sessionOptions;
      const readAloudAll =
        opts.readAloudAll === true && options?.audience !== 'staff';
      const sessionTimeLimit = clampQuizTimeLimitMinutes(opts.timeLimitMinutes);
      const sessionReadAloudText = readAloudTextByStimulusId({
        questions: sessionQuestions,
        stimuli: quiz.stimuli,
      });
      const sessionStimuli = projectSessionStimuli({
        questions: sessionQuestions,
        stimuli: quiz.stimuli,
      });
      const sessionStatus: QuizSession['status'] =
        initialStatus === 'paused'
          ? 'paused'
          : initialStatus === 'inactive'
            ? 'ended'
            : mode === 'student'
              ? 'active'
              : 'waiting';

      const targetedLocaleCountByCode = hasBankSlots
        ? {}
        : targetedLocaleCounts(overridesBySourcedId);
      const translations = await loadTranslationsForPublish(
        translationLoader(),
        translationIndex,
        Object.keys(targetedLocaleCountByCode),
        sessionQuestions
      );
      const localizedFibAnswers = collectLocalizedFibAnswers(
        sessionQuestions,
        translations.byLocale,
        translations.freshQuestionIdsByLocale
      );
      if (Object.keys(localizedFibAnswers).length > 0)
        assignment.localizedFibAnswers = localizedFibAnswers;
      const lenientFibLocales = lenientTranslatedFib
        ? lenientLocalesFor(localizedFibAnswers, quiz.language)
        : [];
      if (lenientFibLocales.length > 0)
        assignment.lenientFibLocales = lenientFibLocales;
      const sessionPublicQuestions = sessionQuestions.map((q) =>
        projectPublicQuestionForMode(
          q,
          mode,
          opts.showLearningTargets,
          translations.byLocale,
          translations.freshQuestionIdsByLocale
        )
      );
      const sessionHasRecording = sessionPublicQuestions.some(
        (q) => !!q.recording
      );
      const sessionHasWhiteboard = sessionPublicQuestions.some(
        (q) => q.recording?.mode === 'whiteboard'
      );
      const sessionSections = sessionSectionsFor(
        {
          questions: sessionQuestions,
          order: quiz.order,
          sections: quiz.sections,
        },
        bankSlots ?? []
      );

      const session: QuizSession = {
        id: assignmentId,
        ...(widgetKind ? { widgetKind } : {}),
        assignmentId,
        quizId: quiz.id,
        quizTitle: quiz.title,
        teacherUid: userId,
        status: sessionStatus,
        sessionMode: mode,
        currentQuestionIndex: mode === 'student' ? 0 : -1,
        startedAt: mode === 'student' ? now : null,
        endedAt: null,
        code,
        allowAnonymousJoin,
        ...audienceSessionFields(options?.audience),
        totalQuestions: hasBankSlots
          ? sessionTotalQuestions(
              sessionQuestions.map((q) => q.id),
              bankSlots
            )
          : sessionQuestions.length,
        ...modifiedLevels.newSessionQuestionFields(sessionPublicQuestions),
        ...(hasBankSlots ? { bankSlots } : {}),
        ...(sessionSections.length > 0 ? { sections: sessionSections } : {}),
        ...(mode === 'game' && gameDurationMs ? { gameDurationMs } : {}),
        completenessModel: 1,
        ...(sessionHasRecording ? { mediaResponseEnabled: true } : {}),
        ...(sessionHasWhiteboard ? { whiteboardResponseEnabled: true } : {}),
        ...(sessionStimuli.length > 0 ? { stimuli: sessionStimuli } : {}),
        ...(readAloudAll ? { readAloudAll: true } : {}),
        ...(resolveQuizHandRaiseEnabled(handRaiseMode, opts.handRaiseEnabled)
          ? { handRaiseEnabled: true }
          : {}),
        ...(quiz.language ? { language: quiz.language } : {}),
        ...(Object.keys(translations.titleByLocale).length > 0
          ? { quizTitleLocalized: { ...translations.titleByLocale } }
          : {}),
        ...(Object.keys(sessionReadAloudText).length > 0
          ? { readAloudTextByStimulusId: sessionReadAloudText }
          : {}),
        tabWarningsEnabled: opts.tabWarningsEnabled ?? true,
        ...(opts.tabWarningThreshold !== undefined
          ? { tabWarningThreshold: opts.tabWarningThreshold }
          : {}),
        ...tabAwaySessionFields(tabAwayTimerOn, opts),
        blockCopyPaste: opts.blockCopyPaste ?? false,
        ...pageProtectionSessionFields(pageProtectionsOn, opts),
        ...(stimulusQuotesOn
          ? { allowStimulusQuotes: opts.allowStimulusQuotes ?? true }
          : {}),
        allowCrossOut: true,
        ...(passageToolsOn
          ? { allowStimulusHighlights: true, allowLineReader: true }
          : {}),
        recapAllOptions: true,
        ...(submitPublishOn ? { answerPoints: true } : {}),
        extraPickScoring: true,
        ...(inputSignalsOn ? { inputSignals: true } : {}),
        ...schoolProfileSessionField(schoolProfileOn),
        orderingList: true,
        stimulusTabs: true,
        ...(mode === 'student' ? { reviewStep: true } : {}),
        showResultToStudent: opts.showResultToStudent ?? false,
        showCorrectAnswerToStudent:
          (opts.showResultToStudent ?? false) &&
          (opts.showCorrectAnswerToStudent ?? false),
        showCorrectOnBoard: opts.showCorrectOnBoard ?? false,
        showLearningTargets: opts.showLearningTargets ?? false,
        ...(opts.showExplanations ? { showExplanations: true } : {}),
        ...(scoreOnSubmitOn &&
        opts.showScoreOnSubmit &&
        !quizNeedsManualGrading(sessionQuestions)
          ? {
              showScoreOnSubmit: true,
              ...(opts.showRightWrongOnSubmit
                ? { showRightWrongOnSubmit: true }
                : {}),
              ...(submitPublishOn ? submitProtectionField(opts) : {}),
            }
          : {}),
        ...previousAnswersSessionFields(
          mode === 'student',
          opts,
          settings.attemptLimit
        ),
        ...(timeLimitOn && mode === 'student' && sessionTimeLimit != null
          ? { timeLimitMinutes: sessionTimeLimit }
          : {}),
        revealedAnswers: {},
        speedBonusEnabled: reviewGame && (opts.speedBonusEnabled ?? false),
        streakBonusEnabled: reviewGame && (opts.streakBonusEnabled ?? false),
        showPodiumBetweenQuestions:
          reviewGame && (opts.showPodiumBetweenQuestions ?? false),
        ...(opts.boardRankLimit ? { boardRankLimit: opts.boardRankLimit } : {}),
        soundEffectsEnabled: reviewGame && (opts.soundEffectsEnabled ?? false),
        shuffleQuestions: opts.shuffleQuestions ?? false,
        shuffleAnswerOptions: opts.shuffleAnswerOptions ?? true,
        questionPhase: 'answering',
        periodNames: settings.periodNames,
        ...(targetClassIds.length > 0
          ? { classIds: targetClassIds, classId: targetClassIds[0] }
          : {}),
        ...(targetRosterIds.length > 0 ? { rosterIds: targetRosterIds } : {}),
        ...(Object.keys(targetClassPeriodByClassId).length > 0
          ? { classPeriodByClassId: targetClassPeriodByClassId }
          : {}),
        attemptLimit: settings.attemptLimit ?? null,
        mode: assignmentMode,
        ...(openAt != null && !perPeriod ? { openAt } : {}),
        ...(closeAt != null && !perPeriod ? { closeAt } : {}),
        ...dueLockField,
        ...(options?.manualDue && !perPeriod ? { manualDue: true } : {}),
        ...studentTimesField,
        ...(passwordAll && perPeriod ? { passwordAll: true } : {}),
        ...(workKind ? { workKind } : {}),
        ...(paperWritten && !paperBatchId
          ? { paperWrittenQuestionIds: paperWritten.questionIds }
          : {}),
        ...(settings.dueAt != null ? { dueAt: settings.dueAt } : {}),
        ...(dueAtByClassId && Object.keys(dueAtByClassId).length > 0
          ? { dueAtByClassId }
          : {}),
        ...(settings.plc
          ? {
              plcId: settings.plc.id,
              syncGroupId:
                plcPoolSyncGroupId ??
                plcTemplateSyncGroupId ??
                syncedFrom?.groupId ??
                quiz.id,
              plcLinkedAt: now,
            }
          : {}),
      };

      const readAloudLocales = readAloudTranslationLocales(
        overridesBySourcedId ?? {},
        readAloudAll
      );
      const readAloudPlanned =
        readAloudAll ||
        Object.values(overridesBySourcedId ?? {}).some(
          (o) => o?.readAloud === true
        );
      if (Object.keys(translations.byLocale).length > 0) {
        enforceSessionSizeBudget(
          perPeriod
            ? {
                publicQuestions: session.publicQuestions,
                stimuli: session.stimuli,
                readAloudTextByStimulusId: session.readAloudTextByStimulusId,
              }
            : session,
          targetedLocaleCountByCode,
          SESSION_DOC_BYTE_BUDGET,
          readAloudPlanned && !perPeriod
            ? estimateReadAloudManifestBytes(
                estimateReadAloudPartCount(session.publicQuestions),
                readAloudLocales.length
              )
            : 0
        );
      }

      let sessionDoc: QuizSession = session;
      let sessionContent: QuizSessionContent | null = null;
      if (perPeriod) {
        const {
          publicQuestions: hiddenQuestions,
          stimuli: hiddenStimuli,
          readAloudTextByStimulusId: hiddenReadAloud,
          ...rest
        } = session;
        sessionDoc = {
          ...rest,
          publicQuestions: [],
          accessMode,
          periodAccess,
          questionsInContent: true,
        };
        sessionContent = {
          publicQuestions: hiddenQuestions,
          ...(hiddenStimuli ? { stimuli: hiddenStimuli } : {}),
          ...(hiddenReadAloud
            ? { readAloudTextByStimulusId: hiddenReadAloud }
            : {}),
        };
      }

      const district = await sessionDistrictStamp();
      const commitCreate = () => {
        const batch = writeBatch(db);
        modifiedLevels.setNewModifiedLevels(
          batch,
          assignmentId,
          sessionPublicQuestions
        );
        batch.set(
          doc(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId),
          sessionHasRecording
            ? { ...assignment, mediaResponseEnabled: true }
            : assignment
        );
        batch.set(doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId), {
          ...sessionDoc,
          ...district,
        });
        if (scoreOnSubmitOn || mode === 'game') {
          batch.set(scoreKeyRef(userId, assignmentId), {
            questions: buildScoreOnSubmitKey(sessionQuestions),
          });
        }
        if (sessionContent) {
          batch.set(
            doc(
              db,
              QUIZ_SESSIONS_COLLECTION,
              assignmentId,
              QUIZ_CONTENT_COLLECTION,
              QUIZ_CONTENT_DOC
            ),
            sessionContent
          );
        }
        addJoinCodeOwnerToBatch(batch, code, userId, now);
        addJoinCodePointerToBatch(batch, code, assignmentId, userId, now);
        return batch.commit();
      };
      await withVerifiedClassesRetry(
        userId,
        targetClassIds.length > 0,
        commitCreate
      );

      if (readAloudPlanned) {
        prepareQuizReadAloudInBackground(assignmentId, readAloudLocales);
      }

      if (settings.plc) {
        const current = auth.currentUser;
        const ownerName = current?.displayName ?? '';
        const ownerEmail = (current?.email ?? '').toLowerCase();

        const resolvedSyncGroupId =
          plcTemplateSyncGroupId ?? syncedFrom?.groupId;
        if (!skipPlcTemplateWrite && resolvedSyncGroupId) {
          void writePlcAssignmentTemplate(settings.plc.id, userId, {
            plcAssignmentId: crypto.randomUUID(),
            quizId: quiz.id,
            quizTitle: quiz.title,
            syncGroupId: resolvedSyncGroupId,
            sessionMode: settings.sessionMode,
            sessionOptions: settings.sessionOptions,
            attemptLimit: settings.attemptLimit ?? null,
            sharedByName: ownerName,
            sharedByEmail: ownerEmail,
          });
        }
      }

      return { id: assignmentId, code };
    },
    [
      userId,
      projectPublicQuestionForMode,
      translationLoader,
      resolveHandRaiseMode,
      tabAwayTimerOn,
      scoreOnSubmitOn,
      submitPublishOn,
      timeLimitOn,
      stimulusQuotesOn,
      passageToolsOn,
      inputSignalsOn,
      pageProtectionsOn,
      schoolProfileOn,
    ]
  );

  const setStatus = useCallback(
    async (
      assignmentId: string,
      event: Exclude<AssignmentLifecycleEvent, { type: 'reopen' }>
    ): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const written = await commitQuizLifecycle(userId, assignmentId, event);
      if (!written) return;
      const assignmentStatus: QuizAssignmentStatus = written.assignmentStatus;

      const live = assignmentsRef.current.find((a) => a.id === assignmentId);
      if (live?.plc?.id) {
        void mirrorPlcAssignmentStatus(
          live.plc.id,
          assignmentId,
          assignmentStatus
        );
      }
    },
    [userId]
  );

  const pauseAssignment = useCallback<
    UseQuizAssignmentsResult['pauseAssignment']
  >(
    async (assignmentId) => {
      await setStatus(assignmentId, { type: 'pause' });
    },
    [setStatus]
  );

  const resumeAssignment = useCallback<
    UseQuizAssignmentsResult['resumeAssignment']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');
      const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId);
      const session = await runTransaction(
        db,
        async (tx) =>
          (await tx.get(sessionRef)).data() as QuizSession | undefined
      );
      if (session && deriveRunState('quiz', session)?.phase === 'ended') {
        return;
      }
      const neverStarted =
        !!session &&
        (session.startedAt == null || session.currentQuestionIndex < 0);

      const IDLE_REFRESH_CUTOFF_MS = 5 * 60 * 1000;
      const refreshCutoff = Timestamp.fromMillis(
        Date.now() - IDLE_REFRESH_CUTOFF_MS
      );
      const responsesSnap = await getDocs(
        query(
          collection(
            db,
            QUIZ_SESSIONS_COLLECTION,
            assignmentId,
            RESPONSES_COLLECTION
          ),
          where('status', 'in', ['joined', 'in-progress']),
          where('lastWriteAt', '<', refreshCutoff)
        )
      );
      if (!responsesSnap.empty) {
        const BATCH_LIMIT = 450;
        let batch = writeBatch(db);
        let opsInBatch = 0;
        for (const respSnap of responsesSnap.docs) {
          batch.update(respSnap.ref, { lastWriteAt: serverTimestamp() });
          opsInBatch++;
          if (opsInBatch >= BATCH_LIMIT) {
            await batch.commit();
            batch = writeBatch(db);
            opsInBatch = 0;
          }
        }
        if (opsInBatch > 0) await batch.commit();
      }

      await setStatus(assignmentId, {
        type: 'resume',
        to: neverStarted ? 'waiting' : 'active',
      });
    },
    [userId, setStatus]
  );

  const deactivateAssignment = useCallback<
    UseQuizAssignmentsResult['deactivateAssignment']
  >(
    async (assignmentId) => {
      await setStatus(assignmentId, { type: 'end' });
      setTimeout(() => {
        finalizeOpenQuizResponses(assignmentId).catch((err: unknown) =>
          console.error('[useQuizAssignments] End turn-in failed:', err)
        );
      }, END_TURN_IN_DELAY_MS);
    },
    [setStatus]
  );

  const reopenAssignment = useCallback<
    UseQuizAssignmentsResult['reopenAssignment']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');
      const written = await commitQuizLifecycle(
        userId,
        assignmentId,
        { type: 'reopen' },
        reopenSessionPatch
      );
      if (!written) return;
      invalidateSessionViewCount('quiz_sessions', assignmentId);

      const live = assignmentsRef.current.find((a) => a.id === assignmentId);
      if (live?.plc?.id) {
        void mirrorPlcAssignmentStatus(
          live.plc.id,
          assignmentId,
          written.assignmentStatus
        );
      }
    },
    [userId]
  );

  const reopenForStudents = useCallback<
    UseQuizAssignmentsResult['reopenForStudents']
  >(
    async (assignmentId, { uids, letInUids, until, rosters = [] }) => {
      if (!userId) throw new Error('Not authenticated');
      const live = assignmentsRef.current.find((a) => a.id === assignmentId);
      const periodAccess =
        live?.periodAccess ??
        (await convertQuizToPerClass(userId, assignmentId, rosters, orgId));
      if (!periodAccess) throw new Error('Could not reopen for these students');
      await liftExpiredQuizClose(userId, assignmentId, setAssignmentTargets);
      await commitReopen(userId, assignmentId, live, periodAccess, {
        uids,
        letInUids,
        until,
      });
      await resumeAssignment(assignmentId);
    },
    [userId, resumeAssignment, setAssignmentTargets, orgId]
  );

  const deleteAssignment = useCallback<
    UseQuizAssignmentsResult['deleteAssignment']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');

      const responseDocs = await readAllDocsPaged(
        collection(
          db,
          QUIZ_SESSIONS_COLLECTION,
          assignmentId,
          RESPONSES_COLLECTION
        )
      );
      const BATCH_LIMIT = 160;
      for (let i = 0; i < responseDocs.length; i += BATCH_LIMIT) {
        const batch = writeBatch(db);
        responseDocs.slice(i, i + BATCH_LIMIT).forEach((d) => {
          batch.delete(quizGradeRef(assignmentId, d.id));
          batch.delete(
            doc(
              db,
              QUIZ_SESSIONS_COLLECTION,
              assignmentId,
              RESPONSES_COLLECTION,
              d.id,
              'live',
              'state'
            )
          );
          batch.delete(d.ref);
        });
        await batch.commit();
      }

      const sessionSnap = await getDoc(
        doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId)
      ).catch(() => null);
      const sessionCodeField: unknown = sessionSnap?.data()?.code;
      const sessionCode =
        typeof sessionCodeField === 'string' ? sessionCodeField : '';
      await modifiedLevels.removeSessionParts(
        assignmentId,
        sessionSnap?.data()
      );
      if (sessionSnap?.data()?.questionsInContent === true) {
        await deleteDoc(
          doc(
            db,
            QUIZ_SESSIONS_COLLECTION,
            assignmentId,
            QUIZ_CONTENT_COLLECTION,
            QUIZ_READ_ALOUD_DOC
          )
        );
        await deleteDoc(
          doc(
            db,
            QUIZ_SESSIONS_COLLECTION,
            assignmentId,
            QUIZ_CONTENT_COLLECTION,
            QUIZ_CONTENT_DOC
          )
        );
      }

      await deleteLiveLog(userId, assignmentId).catch((err: unknown) =>
        console.error('[deleteAssignment] live log cleanup failed:', err)
      );

      const batch = writeBatch(db);
      batch.delete(doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId));
      deleteJoinCodePointerFromBatch(batch, sessionCode, assignmentId);
      batch.delete(
        doc(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId)
      );
      batch.delete(scoreKeyRef(userId, assignmentId));
      batch.delete(publishedKeyRef(userId, assignmentId));
      await batch.commit();
    },
    [userId]
  );

  const updateAssignmentSettings = useCallback<
    UseQuizAssignmentsResult['updateAssignmentSettings']
  >(
    async (assignmentId, patch, dueAtByClassId) => {
      if (!userId) throw new Error('Not authenticated');
      const now = Date.now();
      const {
        periodAccessEdits,
        periodAccessRows,
        sessionOptionEdits,
        ...settings
      } = patch;
      const rowWrites = periodAccessWrites(periodAccessRows, periodAccessEdits);
      const assignmentPatch: Record<string, unknown> = {
        ...settings,
        ...Object.fromEntries(
          Object.entries(sessionOptionEdits ?? {}).map(([key, value]) => [
            `sessionOptions.${key}`,
            value === undefined ? deleteField() : value,
          ])
        ),
        updatedAt: now,
      };
      const clearingPlc =
        Object.prototype.hasOwnProperty.call(patch, 'plc') &&
        patch.plc === undefined;
      if (clearingPlc) {
        assignmentPatch.plc = deleteField();
      }
      const clearingPerClassDue =
        Object.prototype.hasOwnProperty.call(patch, 'dueAtByRosterId') &&
        patch.dueAtByRosterId === undefined;
      if (clearingPerClassDue) {
        assignmentPatch.dueAtByRosterId = deleteField();
      }
      const priorRow = assignmentsRef.current.find(
        (a) => a.id === assignmentId
      );
      const protectionWrite = submitProtectionEdit(
        priorRow,
        sessionOptionEdits,
        submitPublishOn
      );
      if (protectionWrite !== undefined)
        assignmentPatch.protection = protectionWrite;
      const batch = writeBatch(db);
      const assignmentRef = doc(
        db,
        'users',
        userId,
        QUIZ_ASSIGNMENTS_COLLECTION,
        assignmentId
      );
      batchUpdateWithPaths(batch, assignmentRef, assignmentPatch, rowWrites);
      const sessionPatch: Record<string, unknown> = {};
      if ('periodNames' in patch) sessionPatch.periodNames = patch.periodNames;
      if ('periodName' in patch) sessionPatch.periodName = patch.periodName;
      if ('attemptLimit' in patch)
        sessionPatch.attemptLimit = patch.attemptLimit ?? null;
      if ('dueAt' in patch) sessionPatch.dueAt = patch.dueAt ?? null;
      if ('openAt' in patch) sessionPatch.openAt = patch.openAt ?? null;
      if ('closeAt' in patch) sessionPatch.closeAt = patch.closeAt ?? null;
      if (clearingPerClassDue) sessionPatch.dueAtByClassId = deleteField();
      else if (dueAtByClassId)
        sessionPatch.dueAtByClassId = (
          await withIssuedClassIds({ dueAtByClassId })
        ).dueAtByClassId;
      if (sessionOptionEdits && Object.keys(sessionOptionEdits).length > 0) {
        const editedRow = assignmentsRef.current.find(
          (a) => a.id === assignmentId
        );
        Object.assign(
          sessionPatch,
          sessionOptionsToSessionPatch(
            sessionOptionEdits as QuizSessionOptions,
            {
              timeLimitOn,
              scoreOnSubmitOn,
              stimulusQuotesOn,
              pageProtectionsOn,
              reviewGame: editedRow ? isReviewGame(editedRow) : true,
            },
            true
          )
        );
        if (protectionWrite !== undefined)
          sessionPatch.protection = protectionWrite;
      }
      if (clearingPlc) {
        sessionPatch.plcId = deleteField();
        sessionPatch.syncGroupId = deleteField();
        sessionPatch.plcLinkedAt = deleteField();
      }
      if (Object.keys(sessionPatch).length > 0 || rowWrites.length > 0) {
        batchUpdateWithPaths(
          batch,
          doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId),
          sessionPatch,
          rowWrites
        );
      }
      await viewAsDirectSave(
        assignmentRef,
        [
          ...Object.keys(assignmentPatch),
          ...(rowWrites.length > 0 ? ['periodAccess'] : []),
        ],
        () => batch.commit()
      );
      if (
        sessionOptionEdits?.readAloudAll === true &&
        priorRow?.sessionOptions?.readAloudAll !== true
      )
        prepareQuizReadAloudInBackground(
          assignmentId,
          readAloudTranslationLocales(
            priorRow?.overridesBySourcedId ?? {},
            true
          )
        );
      const pointerWindow: AssignmentWindowFields = {};
      if ('openAt' in patch) pointerWindow.openAt = patch.openAt ?? null;
      if ('closeAt' in patch) pointerWindow.closeAt = patch.closeAt ?? null;
      if ('dueAt' in patch) pointerWindow.dueAt = patch.dueAt ?? null;
      const stored = assignmentsRef.current.find((a) => a.id === assignmentId);
      if (
        Object.keys(pointerWindow).length > 0 &&
        stored &&
        hasStudentPointers(stored)
      ) {
        await setAssignmentTargets({
          assignmentId,
          kind: 'quiz',
          sessionId: assignmentId,
          targetMode: stored.targetMode,
          add: [],
          remove: [],
          overridesBySourcedId: {},
          window: pointerWindow,
        });
      }
    },
    [
      userId,
      timeLimitOn,
      scoreOnSubmitOn,
      submitPublishOn,
      stimulusQuotesOn,
      pageProtectionsOn,
      setAssignmentTargets,
    ]
  );

  const setAssignmentRosters = useCallback<
    UseQuizAssignmentsResult['setAssignmentRosters']
  >(
    async (
      assignmentId,
      pickedTargets,
      pickedPeriodAccessRows,
      removedRosterNames,
      removedClassIds,
      removedIssuerOrgId
    ) => {
      if (!userId) throw new Error('Not authenticated');
      const now = Date.now();
      const currentSession = (
        await getDoc(doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId))
      ).data() as QuizSession | undefined;
      const { periodAccessRows, issuerOrgId, ...targets } =
        await issuedClassEdit(
          {
            ...pickedTargets,
            periodAccessRows: pickedPeriodAccessRows,
            issuerOrgId: removedIssuerOrgId ?? undefined,
          },
          currentSession
        );
      const rowWrites = periodAccessWrites(periodAccessRows);
      const cleanedRosterIds = targets.rosterIds.filter(
        (id): id is string => typeof id === 'string' && id.length > 0
      );
      const pickedClassIds = targets.classIds.filter(
        (id): id is string => typeof id === 'string' && id.length > 0
      );
      const pickedPeriodNames = targets.periodNames.filter(
        (n): n is string => typeof n === 'string' && n.length > 0
      );
      const carried = withLinkedSections(currentSession, {
        classIds: pickedClassIds,
        periodNames: pickedPeriodNames,
        classPeriodByClassId: sanitizeClassPeriodByClassId(
          targets.classPeriodByClassId,
          pickedClassIds
        ),
      });
      const cleanedClassIds = carried.classIds;
      const cleanedPeriodNames = carried.periodNames;

      const assignmentPatch: Record<string, unknown> = {
        updatedAt: now,
        rosterIds: cleanedRosterIds,
        periodNames: cleanedPeriodNames,
        periodName: cleanedPeriodNames[0] ?? '',
      };

      const cleanedClassPeriodByClassId = carried.classPeriodByClassId;
      const nextRowKeys = new Set(
        Object.keys(currentSession?.periodAccess ?? {})
      );
      for (const [key, row] of Object.entries(periodAccessRows ?? {})) {
        if (row) nextRowKeys.add(key);
        else nextRowKeys.delete(key);
      }
      const removedClasses = nextRemovedClasses(
        currentSession,
        {
          classIds: cleanedClassIds,
          periodNames: cleanedPeriodNames,
          periodAccessKeys: [...nextRowKeys],
        },
        removedRosterNames ?? [],
        removedClassIds ?? [],
        issuerOrgId ?? null
      );
      const sessionPatch: Record<string, unknown> = {
        removedClasses,
        rosterIds: cleanedRosterIds,
        classIds: cleanedClassIds,
        classId: cleanedClassIds[0] ?? '',
        periodNames: cleanedPeriodNames,
        classPeriodByClassId: cleanedClassPeriodByClassId,
      };

      const assignmentRef = doc(
        db,
        'users',
        userId,
        QUIZ_ASSIGNMENTS_COLLECTION,
        assignmentId
      );
      const commitEdit = () => {
        const batch = writeBatch(db);
        batchUpdateWithPaths(batch, assignmentRef, assignmentPatch, rowWrites);
        batchUpdateWithPaths(
          batch,
          doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId),
          sessionPatch,
          rowWrites
        );
        return batch.commit();
      };
      await viewAsDirectSave(
        assignmentRef,
        [
          ...Object.keys(assignmentPatch),
          ...(rowWrites.length > 0 ? ['periodAccess'] : []),
        ],
        () =>
          withVerifiedClassesRetry(
            userId,
            cleanedClassIds.length > 0,
            commitEdit
          )
      );
    },
    [userId]
  );

  const setAssignmentExportUrl = useCallback<
    UseQuizAssignmentsResult['setAssignmentExportUrl']
  >(
    async (assignmentId, url) => {
      if (!userId) throw new Error('Not authenticated');
      await updateDoc(
        doc(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId),
        { exportUrl: url, updatedAt: Date.now() }
      );
    },
    [userId]
  );

  const setAssignmentTargetSkippedCount = useCallback<
    UseQuizAssignmentsResult['setAssignmentTargetSkippedCount']
  >(
    async (assignmentId, count) => {
      if (!userId) throw new Error('Not authenticated');
      await updateDoc(
        doc(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId),
        { targetSkippedCount: count, updatedAt: Date.now() }
      );
    },
    [userId]
  );

  const setAssignmentExportedResponseIds = useCallback<
    UseQuizAssignmentsResult['setAssignmentExportedResponseIds']
  >(
    async (assignmentId, responseIds, attempts) => {
      if (!userId) throw new Error('Not authenticated');
      await updateDoc(
        doc(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId),
        {
          exportedResponseIds: responseIds as string[],
          ...(attempts ? { exportedAttempts: attempts } : {}),
          updatedAt: Date.now(),
        }
      );
    },
    [userId]
  );

  const peekSharedAssignment = useCallback<
    UseQuizAssignmentsResult['peekSharedAssignment']
  >(async (shareId) => {
    const snap = await getDoc(doc(db, SHARED_ASSIGNMENTS_COLLECTION, shareId));
    if (!snap.exists()) {
      throw new Error('Shared assignment not found.');
    }
    const data = snap.data() as SharedQuizAssignment;
    const settings: QuizAssignmentSettings = migrateLegacyAssignmentShape(
      data.assignmentSettings as QuizAssignmentSettings & LegacyPlcShape
    );
    const offerSync =
      !!data.syncGroupId &&
      (await isSyncedQuizGroupParticipant(
        data.syncGroupId,
        data.originalAuthor
      ));
    return {
      title: data.title,
      originalAuthor: data.originalAuthor,
      ...(offerSync ? { syncGroupId: data.syncGroupId } : {}),
      ...(settings.plc ? { plc: settings.plc } : {}),
    };
  }, []);

  const shareAssignment = useCallback<
    UseQuizAssignmentsResult['shareAssignment']
  >(
    async (assignmentId, quizData, loadBankContents, districtOrigin) => {
      if (!userId) throw new Error('Not authenticated');
      const content = await buildSharedQuizContent(
        quizData,
        loadBankContents,
        districtOrigin
      );
      const snap = await getDoc(
        doc(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId)
      );
      if (!snap.exists()) throw new Error('Assignment not found');
      const assignment: QuizAssignment = migrateSyncLinkageShape(
        migrateLegacyAssignmentShape(
          snap.data() as QuizAssignment &
            LegacyPlcShape &
            LegacySyncLinkageShape
        )
      );

      const quizMetaRef = doc(
        db,
        'users',
        userId,
        'quizzes',
        assignment.quizId
      );
      const quizMetaSnap = await getDoc(quizMetaRef);
      if (!quizMetaSnap.exists()) {
        throw new Error(
          'Source quiz is missing from your library — cannot share.'
        );
      }
      const existingQuizMeta = migrateQuizMetadataShape(quizMetaSnap.data());
      let syncGroupId = existingQuizMeta.sync?.groupId;
      let shareSyncGroupId: string | undefined = syncGroupId;
      if (
        syncGroupId &&
        !(await isSyncedQuizGroupParticipant(syncGroupId, userId))
      ) {
        shareSyncGroupId = undefined;
      }
      if (!syncGroupId) {
        syncGroupId = crypto.randomUUID();
        shareSyncGroupId = syncGroupId;
        await createSyncedQuizGroup({
          groupId: syncGroupId,
          uid: userId,
          title: quizData.title,
          questions: quizData.questions,
          ...syncedQuizContentFields(quizData),
          ...(assignment.plc?.id ? { plcId: assignment.plc.id } : {}),
        });
        await updateDoc(quizMetaRef, {
          sync: { groupId: syncGroupId, lastSyncedVersion: 1 },
        });
      }

      const payload: Omit<SharedQuizAssignment, 'id'> = {
        ...content,
        createdAt: quizData.createdAt,
        updatedAt: quizData.updatedAt,
        assignmentSettings: {
          className: assignment.className,
          sessionMode: assignment.sessionMode,
          sessionOptions: assignment.sessionOptions,
          ...(assignment.plc ? { plc: assignment.plc } : {}),
          teacherName: assignment.teacherName,
          periodName: assignment.periodName,
          periodNames: assignment.periodNames,
        },
        originalAuthor: userId,
        sharedAt: Date.now(),
        ...(shareSyncGroupId ? { syncGroupId: shareSyncGroupId } : {}),
      };
      const ref = await addDoc(collection(db, SHARED_ASSIGNMENTS_COLLECTION), {
        ...payload,
        ...(await sessionDistrictStamp()),
      });
      return `${window.location.origin}${librarySharePath('assignment', ref.id)}`;
    },
    [userId]
  );

  const importSharedAssignment = useCallback<
    UseQuizAssignmentsResult['importSharedAssignment']
  >(
    async (shareId, saveQuiz, rollbackQuiz, plcHandling, options) => {
      if (!userId) throw new Error('Not authenticated');

      const snap = await getDoc(
        doc(db, SHARED_ASSIGNMENTS_COLLECTION, shareId)
      );
      if (!snap.exists()) throw new Error('Shared assignment not found');
      const sharedRaw = snap.data() as SharedQuizAssignment;
      const shared: SharedQuizAssignment = {
        ...sharedRaw,
        assignmentSettings: migrateLegacyAssignmentShape(
          sharedRaw.assignmentSettings as QuizAssignmentSettings &
            LegacyPlcShape
        ),
      };

      const requestedMode: SharedAssignmentImportMode = options?.mode ?? 'copy';
      const effectiveMode: SharedAssignmentImportMode =
        requestedMode === 'sync' && shared.syncGroupId ? 'sync' : 'copy';

      const restored =
        effectiveMode === 'copy'
          ? await restoreSharedQuizContent(shared, options?.saveBank)
          : null;
      let initialQuestions = normalizeSharedRubricSnapshots(
        normalizeQuizQuestions(
          restored?.content.questions ?? shared.questions ?? []
        )
      );
      let initialTitle = shared.title;
      let initialStimuli = restored?.content.stimuli ?? shared.stimuli;
      let initialLanguage = shared.language;
      let canonicalFields: SyncedQuizContentFields | undefined;
      let canonicalVersion: number | undefined = undefined;
      if (effectiveMode === 'sync' && shared.syncGroupId) {
        const canonical = await pullSyncedQuizContent(shared.syncGroupId);
        initialTitle = canonical.title;
        initialQuestions = normalizeSharedRubricSnapshots(canonical.questions);
        initialStimuli = canonical.stimuli;
        initialLanguage = canonical.language;
        canonicalVersion = canonical.version;
        canonicalFields = syncedQuizContentFields(canonical);
        const pre = shared.assignmentSettings.plc;
        const preMember =
          !!pre && !!plcHandling && plcHandling.isMember(pre.id);
        if (!preMember && canonicalFields.bankSlots) {
          canonicalFields = {
            ...canonicalFields,
            bankSlots: canonicalFields.bankSlots.map((slot) => {
              if (slot.districtItemId) {
                const { syncOwnerUid: _p, ...district } = slot;
                return district;
              }
              const { syncGroupId: _g, syncOwnerUid: _o, ...unbound } = slot;
              return unbound;
            }),
          };
        }
      }

      const now = Date.now();
      const newQuiz: QuizData = {
        ...restored?.content,
        ...canonicalFields,
        id: crypto.randomUUID(),
        title: initialTitle,
        questions: initialQuestions,
        ...(initialStimuli && initialStimuli.length > 0
          ? { stimuli: initialStimuli }
          : {}),
        ...(initialLanguage ? { language: initialLanguage } : {}),
        createdAt: now,
        updatedAt: now,
      };
      const savedMeta = await saveQuiz(newQuiz);

      let assignmentSyncedFrom: QuizAssignmentSyncLinkage | undefined =
        undefined;
      let joinedGroupId: string | null = null;
      const rollback = async (phase: 'sync-join' | 'assignment-create') => {
        if (joinedGroupId) {
          try {
            await callLeaveSyncedQuizGroup(joinedGroupId);
          } catch (leaveErr) {
            logError(
              'useQuizAssignments.importSharedAssignment.rollbackLeave',
              leaveErr,
              { phase, groupId: joinedGroupId, shareId }
            );
          }
        }
        if (rollbackQuiz) {
          try {
            await rollbackQuiz(savedMeta);
          } catch (rollbackErr) {
            logError(
              'useQuizAssignments.importSharedAssignment.rollbackQuiz',
              rollbackErr,
              {
                phase,
                quizId: savedMeta.id,
                driveFileId: savedMeta.driveFileId,
              }
            );
          }
        }
      };
      if (effectiveMode === 'sync' && shared.syncGroupId) {
        try {
          const joinResult = await callJoinSyncedQuizGroup(shareId);
          if (!joinResult.alreadyJoined) joinedGroupId = joinResult.groupId;
          const liveVersion = Math.max(
            canonicalVersion ?? 0,
            joinResult.version
          );
          if (options?.attachSyncLinkage) {
            await options.attachSyncLinkage(savedMeta.id, {
              groupId: joinResult.groupId,
              lastSyncedVersion: liveVersion,
            });
          }
          assignmentSyncedFrom = {
            groupId: joinResult.groupId,
            syncedVersion: liveVersion,
          };
        } catch (err) {
          await rollback('sync-join');
          throw err;
        }
      }

      const sharedPlc = shared.assignmentSettings.plc;
      const importerIsPlcMember =
        !!sharedPlc && !!plcHandling && plcHandling.isMember(sharedPlc.id);

      const livePlc =
        sharedPlc && importerIsPlcMember
          ? plcHandling?.liveLinkage?.(sharedPlc.id)
          : undefined;
      const importedSettings: QuizAssignmentSettings = {
        ...shared.assignmentSettings,
        className: undefined,
        teacherName: undefined,
        periodName: undefined,
        periodNames: undefined,
        plc: livePlc ? importedPlcLinkage(livePlc, sharedPlc) : undefined,
      };

      if (sharedPlc && !importerIsPlcMember && plcHandling) {
        try {
          plcHandling.onNonMember({
            plcId: sharedPlc.id,
            plcName: sharedPlc.name,
          });
        } catch (cbErr) {
          logError(
            'useQuizAssignments.importSharedAssignment.onNonMember',
            cbErr,
            { plcId: sharedPlc.id }
          );
        }
      }
      let created: { id: string; code: string };
      try {
        const restoredBanks = restored?.banks;
        const content =
          restoredBanks &&
          quizHasBankSlots(newQuiz) &&
          (importedSettings.sessionMode === 'student' ||
            importedSettings.sessionMode === 'game') &&
          options?.saveDriveSnapshot
            ? await resolveQuizAssignContent(newQuiz, savedMeta.driveFileId, {
                loadBankContentsForQuiz: () => Promise.resolve(restoredBanks),
                saveDriveSnapshot: options.saveDriveSnapshot,
              })
            : {
                questions: newQuiz.questions,
                stimuli: newQuiz.stimuli,
                driveFileId: savedMeta.driveFileId,
              };
        created = await createAssignment(
          buildAssignQuizRef({
            meta: { id: savedMeta.id, title: newQuiz.title },
            data: newQuiz,
            driveFileId: content.driveFileId,
            questions: content.questions,
            stimuli: content.stimuli,
          }),
          {
            ...importedSettings,
            ...(content.resolvedDriveFileId
              ? { resolvedDriveFileId: content.resolvedDriveFileId }
              : {}),
          },
          buildAssignCreateOptions({
            mode: importedSettings.sessionMode,
            now: Date.now(),
            stepper: undefined,
            rosters: [],
            rosterIds: [],
            derived: { classIds: [], rosterIds: [], classPeriodByClassId: {} },
            periodGate: undefined,
            sessionPeriodAccess: null,
            resolvedTargeting: EMPTY_ASSIGN_TARGETING_VALUE,
            dueAt: null,
            dueAtByRosterId: undefined,
            sessionBankSlots: content.bankSlots,
            paperWritten: null,
            plcLinkage: undefined,
            plcPoolSyncGroupId: undefined,
            plcTemplateSyncGroupId: undefined,
            districtCopy: false,
            translationIndex: undefined,
            syncedFrom: assignmentSyncedFrom ?? undefined,
          })
        );
      } catch (err) {
        await rollback('assignment-create');
        throw err;
      }
      return created.id;
    },
    [userId, createAssignment]
  );

  const previewSyncRemovals = useCallback<
    UseQuizAssignmentsResult['previewSyncRemovals']
  >(
    async (assignmentId, { linkedCopy }) => {
      const none = { removed: [], responseCount: 0 };
      if (!userId || !linkedCopy) return none;
      const assignmentSnap = await getDoc(
        doc(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId)
      );
      if (!assignmentSnap.exists()) return none;
      const assignment = migrateSyncLinkageShape(
        migrateLegacyAssignmentShape(
          assignmentSnap.data() as QuizAssignment &
            LegacyPlcShape &
            LegacySyncLinkageShape
        )
      );
      if (!assignment.sync) return none;
      const canonical = await pullSyncedQuizContent(assignment.sync.groupId);
      if (
        !shouldCheckSyncRemovals({
          linkedCopy,
          assignmentDrewFromBanks: !!assignment.resolvedDriveFileId,
          canonicalHasDraws: quizHasBankSlots(canonical),
        })
      ) {
        return none;
      }
      const sessionSnap = await getDoc(
        doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId)
      );
      const session = sessionSnap.data() as QuizSession | undefined;
      const served =
        session?.questionsInContent === true
          ? ((
              await getDoc(
                doc(
                  db,
                  QUIZ_SESSIONS_COLLECTION,
                  assignmentId,
                  QUIZ_CONTENT_COLLECTION,
                  QUIZ_CONTENT_DOC
                )
              )
            ).data() as QuizSessionContent | undefined)
          : session;
      const previousIds = (served?.publicQuestions ?? []).map((pq) => pq.id);
      const nextIds = canonical.questions.map((q) => q.id);
      if (previousIds.every((id) => nextIds.includes(id))) return none;
      const responsesSnap = await getDocs(
        collection(
          db,
          QUIZ_SESSIONS_COLLECTION,
          assignmentId,
          RESPONSES_COLLECTION
        )
      );
      return responsesAnsweringRemoved(
        previousIds,
        nextIds,
        responsesSnap.docs.map((d) =>
          wellFormedQuizResponse(d.data() as QuizResponse)
        )
      );
    },
    [userId]
  );

  const syncAssignmentToLatest = useCallback<
    UseQuizAssignmentsResult['syncAssignmentToLatest']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');
      const assignmentRef = doc(
        db,
        'users',
        userId,
        QUIZ_ASSIGNMENTS_COLLECTION,
        assignmentId
      );
      const assignmentSnap = await getDoc(assignmentRef);
      if (!assignmentSnap.exists()) {
        throw new Error('Assignment not found.');
      }
      const assignment: QuizAssignment = migrateSyncLinkageShape(
        migrateLegacyAssignmentShape(
          assignmentSnap.data() as QuizAssignment &
            LegacyPlcShape &
            LegacySyncLinkageShape
        )
      );
      if (!assignment.sync) {
        return { updated: false, version: 0, taggedResponseCount: 0 };
      }
      if (assignment.resolvedDriveFileId) {
        throw new Error(
          'This assignment was built from question-bank draws; re-assign the quiz to pick up bank changes'
        );
      }
      const sessionSnap = await getDoc(
        doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId)
      );
      const rawSessionData = sessionSnap?.data() as
        (QuizSession & { mediaResponseEnabled?: boolean }) | undefined;
      const contentRef = doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        assignmentId,
        QUIZ_CONTENT_COLLECTION,
        QUIZ_CONTENT_DOC
      );
      const inContent = rawSessionData?.questionsInContent === true;
      const sessionData =
        rawSessionData && inContent
          ? {
              ...rawSessionData,
              ...((await getDoc(contentRef)).data() as
                QuizSessionContent | undefined),
            }
          : rawSessionData;
      const servedLocales = new Set<string>(
        Object.keys(sessionData?.quizTitleLocalized ?? {})
      );
      for (const pq of sessionData?.publicQuestions ?? []) {
        for (const locale of Object.keys(pq.localized ?? {}))
          servedLocales.add(locale);
      }
      const previousById = new Map(
        (sessionData?.publicQuestions ?? []).map((pq) => [pq.id, pq])
      );

      const canonical = await pullSyncedQuizContent(assignment.sync.groupId);
      const previousSyncedVersion = assignment.sync.syncedVersion;
      if (canonical.version <= previousSyncedVersion) {
        return {
          updated: false,
          version: canonical.version,
          taggedResponseCount: 0,
        };
      }
      if (quizHasBankSlots(canonical)) {
        throw new Error(
          'This quiz now draws from a question bank; re-assign the quiz to pick up the changes'
        );
      }
      const tagValue = Math.max(previousSyncedVersion, 1);

      const behavior =
        assignment.status === 'paused' ? canonical.behavior : undefined;
      const sessionMode = behavior?.sessionMode ?? assignment.sessionMode;
      const modeChanged = sessionMode !== assignment.sessionMode;

      const canonicalQuestions = dedupeQuestionsById(canonical.questions);
      const servedTranslations: QuizTranslationsByLocale = {};
      for (const [locale, payload] of Object.entries(
        canonical.translations ?? {}
      )) {
        if (servedLocales.has(locale)) servedTranslations[locale] = payload;
      }
      const missingServed = [...servedLocales].filter(
        (locale) => !servedTranslations[locale]
      );
      if (missingServed.length > 0) {
        throw new Error(
          'This assignment carries translated questions the synced quiz no longer has; syncing would drop them. Re-assign the quiz to pick up changes.'
        );
      }
      const hasServedTranslations = Object.keys(servedTranslations).length > 0;
      const freshByLocale = hasServedTranslations
        ? await freshQuestionIdsByLocale(canonicalQuestions, servedTranslations)
        : undefined;
      const publicQuestions = canonicalQuestions.map((q) => {
        const projected = projectPublicQuestionForMode(
          q,
          sessionMode,
          (behavior?.sessionOptions ?? assignment.sessionOptions)
            ?.showLearningTargets,
          hasServedTranslations ? servedTranslations : undefined,
          freshByLocale
        );
        return keepOrder(projected, previousById.get(q.id), servedLocales);
      });
      const quizTitleLocalized: Record<string, string> = {};
      for (const [locale, payload] of Object.entries(servedTranslations)) {
        if (payload.title) quizTitleLocalized[locale] = payload.title;
      }
      const syncHasRecording = publicQuestions.some((q) => !!q.recording);
      const syncHasWhiteboard = publicQuestions.some(
        (q) => q.recording?.mode === 'whiteboard'
      );
      const canonicalStimuli = projectSessionStimuli({
        questions: canonicalQuestions,
        stimuli: canonical.stimuli,
      });
      const canonicalReadAloudText = readAloudTextByStimulusId({
        questions: canonicalQuestions,
        stimuli: canonical.stimuli,
      });

      const responsesSnap = await getDocs(
        query(
          collection(
            db,
            QUIZ_SESSIONS_COLLECTION,
            assignmentId,
            RESPONSES_COLLECTION
          ),
          where('preSyncVersion', '==', 0)
        )
      );
      let stickyMediaMarker = false;
      if (!syncHasRecording && assignment.mediaResponseEnabled !== false) {
        let shouldScanArtifacts = assignment.mediaResponseEnabled === true;
        if (assignment.mediaResponseEnabled === undefined) {
          shouldScanArtifacts =
            shouldScanArtifacts || !!sessionData?.mediaResponseEnabled;
        }
        if (shouldScanArtifacts) {
          const allResponses = await getDocs(
            collection(
              db,
              QUIZ_SESSIONS_COLLECTION,
              assignmentId,
              RESPONSES_COLLECTION
            )
          );
          stickyMediaMarker = (allResponses?.docs ?? []).some((d) =>
            responseHasArtifacts(d.data())
          );
        }
      }
      const now = Date.now();
      const responsesToTag = syncPoints.taggedBefore(
        assignment,
        canonical.version
      )
        ? []
        : responsesSnap.docs;

      const MAX_BATCH_WRITES = 400;

      const syncedFibAnswers = keepTeacherAccepted(
        collectLocalizedFibAnswers(
          canonicalQuestions,
          servedTranslations,
          freshByLocale
        ),
        assignment.localizedFibAnswers,
        new Set(canonicalQuestions.map((q) => q.id))
      );
      const firstBatch = writeBatch(db);
      const points = syncPoints.startPointsSync(firstBatch, assignmentRef, {
        sessionId: assignmentId,
        assignment,
        previous: assignment.sync,
        version: canonical.version,
        served: previousById,
        content: { ...canonical, questions: canonicalQuestions },
        tagged: responsesToTag.length <= MAX_BATCH_WRITES - 5,
      });
      const servedPublicQuestions = modifiedLevels.setSyncedModifiedLevels(
        firstBatch,
        assignmentId,
        publicQuestions,
        sessionData
      );
      firstBatch.update(assignmentRef, {
        localizedFibAnswers:
          Object.keys(syncedFibAnswers).length > 0
            ? syncedFibAnswers
            : deleteField(),
        sync: points.sync,
        mediaResponseEnabled:
          syncHasRecording || stickyMediaMarker ? true : deleteField(),
        updatedAt: now,
        ...(behavior
          ? {
              sessionMode: behavior.sessionMode,
              sessionOptions: behavior.sessionOptions,
              attemptLimit: behavior.attemptLimit,
            }
          : {}),
      });
      firstBatch.update(doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId), {
        ...(behavior
          ? {
              sessionMode: behavior.sessionMode,
              attemptLimit: behavior.attemptLimit,
              ...sessionOptionsToSessionPatch(behavior.sessionOptions, {
                timeLimitOn,
                scoreOnSubmitOn,
                stimulusQuotesOn,
                pageProtectionsOn,
                reviewGame: isReviewGame({
                  ...assignment,
                  sessionMode: behavior.sessionMode,
                }),
              }),
              ...(modeChanged
                ? {
                    currentQuestionIndex: sessionMode === 'student' ? 0 : -1,
                    questionPhase: 'answering',
                    ...(rawSessionData
                      ? {
                          reachedQuestionIndex:
                            furthestQuestionIndex(rawSessionData),
                        }
                      : {}),
                  }
                : {}),
            }
          : {}),
        ...(inContent ? {} : { publicQuestions: servedPublicQuestions }),
        totalQuestions: canonicalQuestions.length,
        ...(servedLocales.size > 0
          ? {
              quizTitleLocalized:
                Object.keys(quizTitleLocalized).length > 0
                  ? quizTitleLocalized
                  : deleteField(),
            }
          : {}),
        ...(inContent
          ? {}
          : {
              stimuli:
                canonicalStimuli.length > 0 ? canonicalStimuli : deleteField(),
              readAloudTextByStimulusId:
                Object.keys(canonicalReadAloudText).length > 0
                  ? canonicalReadAloudText
                  : deleteField(),
            }),
        language: canonical.language ?? deleteField(),
        mediaResponseEnabled:
          syncHasRecording || stickyMediaMarker ? true : deleteField(),
        whiteboardResponseEnabled: syncHasWhiteboard ? true : deleteField(),
      });
      if (inContent) {
        const syncedContent: QuizSessionContent = {
          publicQuestions: servedPublicQuestions,
          ...(canonicalStimuli.length > 0 ? { stimuli: canonicalStimuli } : {}),
          ...(Object.keys(canonicalReadAloudText).length > 0
            ? { readAloudTextByStimulusId: canonicalReadAloudText }
            : {}),
        };
        firstBatch.set(contentRef, syncedContent);
      }
      if (scoreOnSubmitOn) {
        firstBatch.set(scoreKeyRef(userId, assignmentId), {
          questions: buildScoreOnSubmitKey(canonicalQuestions),
        });
      } else {
        firstBatch.delete(scoreKeyRef(userId, assignmentId));
      }
      const syncReadAloud =
        (behavior?.sessionOptions ?? assignment.sessionOptions)
          ?.readAloudAll === true ||
        Object.values(assignment.overridesBySourcedId ?? {}).some(
          (o) => o?.readAloud === true
        );
      const firstChunkSize = Math.min(
        responsesToTag.length,
        MAX_BATCH_WRITES - (inContent ? 5 : 4)
      );
      for (let i = 0; i < firstChunkSize; i++) {
        firstBatch.update(responsesToTag[i].ref, { preSyncVersion: tagValue });
      }
      await firstBatch.commit();
      if (syncReadAloud)
        prepareQuizReadAloudInBackground(
          assignmentId,
          readAloudTranslationLocales(
            assignment.overridesBySourcedId ?? {},
            (behavior?.sessionOptions ?? assignment.sessionOptions)
              ?.readAloudAll === true
          )
        );

      for (
        let cursor = firstChunkSize;
        cursor < responsesToTag.length;
        cursor += MAX_BATCH_WRITES
      ) {
        const chunk = responsesToTag.slice(cursor, cursor + MAX_BATCH_WRITES);
        const chunkBatch = writeBatch(db);
        for (const d of chunk) {
          chunkBatch.update(d.ref, { preSyncVersion: tagValue });
        }
        await chunkBatch.commit();
      }
      await points.finish();

      return {
        updated: true,
        version: canonical.version,
        taggedResponseCount: responsesToTag.length,
      };
    },
    [
      userId,
      projectPublicQuestionForMode,
      scoreOnSubmitOn,
      timeLimitOn,
      stimulusQuotesOn,
      pageProtectionsOn,
    ]
  );

  const unpublishAssignmentScores = useCallback<
    UseQuizAssignmentsResult['unpublishAssignmentScores']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');
      const now = Date.now();
      const assignmentRef = doc(
        db,
        'users',
        userId,
        QUIZ_ASSIGNMENTS_COLLECTION,
        assignmentId
      );
      const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId);
      const unpublishLevel = publishSubmitLevelWrites(
        'none',
        undefined,
        submitPublishOn
      );
      const batch = writeBatch(db);
      batch.update(assignmentRef, {
        scoreVisibility: deleteField(),
        scorePublishedAt: deleteField(),
        protection: deleteField(),
        writtenReturnMode: deleteField(),
        ...unpublishLevel.assignment,
        updatedAt: now,
      });
      batch.update(sessionRef, {
        scoreVisibility: deleteField(),
        scorePublishedAt: deleteField(),
        revealedAnswers: deleteField(),
        protection: deleteField(),
        writtenReturnMode: deleteField(),
        ...unpublishLevel.session,
      });
      const responseDocs = await readAllDocsPaged(
        collection(
          db,
          QUIZ_SESSIONS_COLLECTION,
          assignmentId,
          RESPONSES_COLLECTION
        )
      );
      const keyed = (data: QuizResponse) =>
        data.revealedAnswers != null ||
        data.revealedRubricExamples != null ||
        data.revealedExplanations != null ||
        data.revealedRubrics != null;
      try {
        await commitResponsePatches(
          batch,
          2,
          responseDocs.map((d) => ({
            ref: d.ref,
            patch: keyed(d.data() as QuizResponse)
              ? {
                  revealedAnswers: deleteField(),
                  revealedRubricExamples: deleteField(),
                  revealedExplanations: deleteField(),
                  revealedRubrics: deleteField(),
                }
              : null,
            grade: {
              ref: quizGradeRef(assignmentId, d.id),
              data: quizGradeDoc(d.data() as QuizResponse, null, 'none', now),
            },
          }))
        );
      } catch (err) {
        logError('useQuizAssignments.unpublishAssignmentScores', err, {
          assignmentId,
        });
        throw err;
      }
    },
    [userId, submitPublishOn]
  );

  const countPendingPaperTranscriptsFor = useCallback<
    UseQuizAssignmentsResult['countPendingPaperTranscripts']
  >(async (assignmentId) => {
    const docs = await readAllDocsPaged(
      collection(
        db,
        QUIZ_SESSIONS_COLLECTION,
        assignmentId,
        RESPONSES_COLLECTION
      )
    );
    return countPendingPaperTranscripts(
      docs.map((d) => wellFormedQuizResponse(d.data() as QuizResponse))
    );
  }, []);

  const publishAssignmentScores = useCallback<
    UseQuizAssignmentsResult['publishAssignmentScores']
  >(
    async (
      assignmentId,
      quizData,
      visibility,
      protection,
      writtenReturnMode
    ) => {
      if (!userId) throw new Error('Not authenticated');
      if ((visibility as string) === 'none') {
        throw new Error(
          'publishAssignmentScores: visibility "none" is not allowed — use unpublishAssignmentScores instead.'
        );
      }

      const now = Date.now();
      const assignmentRef = doc(
        db,
        'users',
        userId,
        QUIZ_ASSIGNMENTS_COLLECTION,
        assignmentId
      );
      const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId);

      const [assignmentSnap, { session, sections }] = await Promise.all([
        getDoc(assignmentRef),
        readPublishSession(assignmentId),
      ]);
      const ctx: ResponseGradingContext = {
        ...buildResponseGradingContext(quizData, assignmentSnap.data()),
        sections,
      };
      if (submitPublishOn) ctx.answerPoints = true;
      const serverKey =
        typeof assignmentFrozenFileId(assignmentSnap.data()) === 'string' &&
        hasEveryCurrentAnswerKey(quizData)
          ? await getDoc(scoreKeyRef(userId, assignmentId))
          : null;
      const refreshedServerKey = serverKey?.exists()
        ? mergeScoreOnSubmitKey(serverKey.data()?.questions, quizData.questions)
        : null;
      const refreshServerKey = refreshedServerKey !== null;
      const responseDocs = await readAllDocsPaged(
        collection(
          db,
          QUIZ_SESSIONS_COLLECTION,
          assignmentId,
          RESPONSES_COLLECTION
        )
      );

      const buildPublishWrite = classPublishWriter(quizData, ctx, {
        visibility,
        now,
        session,
        showExplanations:
          (
            assignmentSnap.data() as
              { sessionOptions?: QuizSessionOptions } | undefined
          )?.sessionOptions?.showExplanations === true,
      });
      const updates: ResponsePatch[] = [];
      const paperWrittenRefs: ReturnType<typeof doc>[] = [];
      let paperResponses = 0;
      for (const d of responseDocs) {
        const data = d.data() as QuizResponse;
        if (typeof data.paperBatchId === 'string') paperResponses += 1;
        if (hasPaperWrittenAnswer(data)) {
          paperWrittenRefs.push(d.ref);
          continue;
        }
        const write = buildPublishWrite(data, d.id);
        updates.push({
          ref: d.ref,
          patch: write.patch,
          grade: { ref: quizGradeRef(assignmentId, d.id), data: write.grade },
        });
      }
      if (paperWrittenRefs.length > 0) {
        try {
          await commitPaperWrittenPatches(paperWrittenRefs, (data, key) => {
            const write = buildPublishWrite(data, key);
            return {
              patch: write.patch,
              grade: {
                ref: quizGradeRef(assignmentId, key),
                data: write.grade,
              },
            };
          });
        } catch (err) {
          logError('useQuizAssignments.publishAssignmentScores.paper', err, {
            assignmentId,
            count: paperWrittenRefs.length,
          });
          throw err;
        }
      }

      const MAX_BATCH_WRITES = 400;
      const firstBatch = writeBatch(db);
      const protectionWrite:
        ResultsProtection | ReturnType<typeof deleteField> =
        protection ?? deleteField();
      const modeWrite = writtenReturnMode ? { writtenReturnMode } : {};
      const submitLevel = publishSubmitLevelWrites(
        visibility,
        protection,
        submitPublishOn && !quizNeedsManualGrading(quizData.questions)
      );
      firstBatch.update(assignmentRef, {
        scoreVisibility: visibility,
        scorePublishedAt: now,
        protection: protectionWrite,
        ...modeWrite,
        ...submitLevel.assignment,
        ...(submitPublishOn ? { answerPoints: true } : {}),
        updatedAt: now,
      });
      const sessionPatch: Record<string, unknown> = {
        scoreVisibility: visibility,
        scorePublishedAt: now,
        protection: protectionWrite,
        ...modeWrite,
        ...submitLevel.session,
      };
      sessionPatch.revealedAnswers = deleteField();
      sessionPatch.recapAllOptions = true;
      if (submitPublishOn) sessionPatch.answerPoints = true;
      firstBatch.update(sessionRef, sessionPatch);
      if (refreshServerKey) {
        firstBatch.set(scoreKeyRef(userId, assignmentId), {
          questions: refreshedServerKey,
        });
      }

      if (visibility === 'score-responses-and-answers')
        firstBatch.set(
          publishedKeyRef(userId, assignmentId),
          buildPublishedKey(quizData)
        );

      const RESPONSES_PER_BATCH = MAX_BATCH_WRITES / 2;
      const firstChunkSize = Math.min(
        updates.length,
        Math.floor((MAX_BATCH_WRITES - (refreshServerKey ? 4 : 3)) / 2)
      );
      const writeUpdate = (
        target: ReturnType<typeof writeBatch>,
        u: ResponsePatch
      ) => {
        if (u.patch) target.update(u.ref, u.patch);
        if (u.grade) applyGradeWrite(target, u.grade);
      };
      for (let i = 0; i < firstChunkSize; i++) {
        writeUpdate(firstBatch, updates[i]);
      }
      try {
        await firstBatch.commit();
      } catch (err) {
        logError('useQuizAssignments.publishAssignmentScores.firstBatch', err, {
          assignmentId,
          visibility,
          totalResponses: updates.length,
          firstChunkSize,
        });
        throw err;
      }
      let responsesCommitted = firstChunkSize;

      try {
        for (
          let cursor = firstChunkSize;
          cursor < updates.length;
          cursor += RESPONSES_PER_BATCH
        ) {
          const chunk = updates.slice(cursor, cursor + RESPONSES_PER_BATCH);
          const chunkBatch = writeBatch(db);
          for (const u of chunk) {
            writeUpdate(chunkBatch, u);
          }
          await chunkBatch.commit();
          responsesCommitted += chunk.length;
        }
      } catch (err) {
        logError('useQuizAssignments.publishAssignmentScores.chunkLoop', err, {
          assignmentId,
          visibility,
          responsesCommitted,
          totalResponses: updates.length,
        });
        const cause = err instanceof Error ? err.message : String(err);
        throw new Error(
          `Partial publish: ${responsesCommitted} of ${updates.length} student responses graded. Re-run "Publish scores" to finish. (${cause})`,
          { cause: err }
        );
      }

      return {
        responsesUpdated: updates.length + paperWrittenRefs.length,
        paperResponses,
      };
    },
    [userId, submitPublishOn]
  );

  const publishResultsForStudents = useCallback<
    UseQuizAssignmentsResult['publishResultsForStudents']
  >(
    async (
      assignmentId,
      quizData,
      responseKeys,
      visibility,
      expiresAt,
      protection
    ) => {
      if (!userId) throw new Error('Not authenticated');
      if ((visibility as string) === 'none') {
        throw new Error(
          'publishResultsForStudents: use hideResultsForStudents to hide results.'
        );
      }
      const keys = Array.from(new Set(responseKeys));
      if (keys.length === 0) return { responsesUpdated: 0, skipped: 0 };
      const now = Date.now();
      const [assignmentSnap, sessionSnap] = await Promise.all([
        getDoc(
          doc(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId)
        ),
        getDoc(doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId)),
      ]);
      const session = sessionSnap.data() as QuizSession | undefined;
      const ctx: ResponseGradingContext = {
        ...buildResponseGradingContext(quizData, assignmentSnap.data()),
        sections: session?.sections?.length ? session.sections : undefined,
      };
      const keepVerdicts =
        visibilityShowsResponses(visibility) ||
        visibilityShowsResponses(session?.scoreVisibility);
      const revealedAnswers =
        visibility === 'score-responses-and-answers'
          ? buildRevealedAnswers(quizData)
          : undefined;
      const revealedRubricExamples =
        visibility === 'score-responses-and-answers'
          ? buildRevealedRubricExamples(quizData)
          : null;
      const revealedRubrics = visibilityShowsResponses(visibility)
        ? buildRevealedRubrics(quizData)
        : null;
      const revealedExplanations =
        visibility === 'score-responses-and-answers' &&
        (
          assignmentSnap.data() as
            { sessionOptions?: QuizSessionOptions } | undefined
        )?.sessionOptions?.showExplanations === true
          ? buildRevealedExplanations(quizData)
          : null;
      const snaps = await Promise.all(
        keys.map((key) =>
          getDoc(
            doc(
              db,
              QUIZ_SESSIONS_COLLECTION,
              assignmentId,
              RESPONSES_COLLECTION,
              key
            )
          )
        )
      );
      const buildStudentPatch = (data: QuizResponse, responseKey: string) => {
        const graded = gradeResponseForPublish(data, ctx, responseKey);
        const held = holdsAnswerKey(session, data);
        const answersForStudent = limitKeyToServed(
          withCalcRevealed(
            revealedAnswers ?? null,
            ctx.questionsById.values(),
            responseKey,
            data,
            servedModificationLevel(ctx, data)
          ),
          graded.servedIds
        );
        const examplesForStudent = limitKeyToServed(
          revealedRubricExamples,
          graded.servedIds
        );
        const explanationsForStudent = limitKeyToServed(
          revealedExplanations,
          graded.servedIds
        );
        const rubricsForStudent = limitKeyToServed(
          revealedRubricsFor(
            revealedRubrics,
            servedModificationLevel(ctx, data)
          ),
          graded.servedIds
        );
        const resultsOverride: QuizResultsOverride = {
          mode: 'shown',
          visibility,
          publishedAt: now,
          expiresAt,
          ...(answersForStudent && !held
            ? { revealedAnswers: answersForStudent }
            : {}),
          ...(examplesForStudent && !held
            ? { revealedRubricExamples: examplesForStudent }
            : {}),
          ...(explanationsForStudent && !held
            ? { revealedExplanations: explanationsForStudent }
            : {}),
          ...(rubricsForStudent ? { revealedRubrics: rubricsForStudent } : {}),
          ...(protection ? { protection } : {}),
        };
        return {
          graded,
          resultsOverride,
          patch: {
            ...publishScoreFields(graded),
            answers: keepVerdicts
              ? graded.answers
              : answersWithoutVerdicts(graded.answers),
            resultsOverride,
          },
        };
      };
      const buildStudentWrite = (
        data: QuizResponse,
        responseKey: string
      ): ResponseWrite => {
        const built = buildStudentPatch(data, responseKey);
        return {
          patch: built.patch,
          grade: {
            ref: quizGradeRef(assignmentId, responseKey),
            data: quizGradeDoc(
              {
                ...data,
                resultsOverride: built.resultsOverride,
                answers: built.patch.answers,
              },
              built.graded,
              session?.scoreVisibility,
              now
            ),
          },
        };
      };
      const patches: ResponsePatch[] = [];
      const paperWrittenRefs: ReturnType<typeof doc>[] = [];
      let skipped = 0;
      for (const snap of snaps) {
        const data = snap.exists() ? (snap.data() as QuizResponse) : null;
        if (!data || data.status !== 'completed') {
          skipped += 1;
          continue;
        }
        if (hasPaperWrittenAnswer(data)) {
          paperWrittenRefs.push(snap.ref);
          continue;
        }
        patches.push({ ref: snap.ref, ...buildStudentWrite(data, snap.id) });
      }
      if (patches.length === 0 && paperWrittenRefs.length === 0) {
        return { responsesUpdated: 0, skipped };
      }
      let paperWritten = 0;
      try {
        if (visibility === 'score-responses-and-answers')
          await refreshPublishedKey(userId, assignmentId, quizData);
        if (paperWrittenRefs.length > 0) {
          paperWritten = await commitPaperWrittenPatches(
            paperWrittenRefs,
            (data, responseKey) =>
              data.status === 'completed'
                ? buildStudentWrite(data, responseKey)
                : null
          );
          skipped += paperWrittenRefs.length - paperWritten;
        }
        if (patches.length > 0) {
          await commitResponsePatches(writeBatch(db), 0, patches);
        }
        if (session && session.recapAllOptions !== true) {
          await updateDoc(sessionSnap.ref, { recapAllOptions: true });
        }
      } catch (err) {
        logError('useQuizAssignments.publishResultsForStudents', err, {
          assignmentId,
          visibility,
          count: patches.length + paperWrittenRefs.length,
        });
        throw err;
      }
      return { responsesUpdated: patches.length + paperWritten, skipped };
    },
    [userId]
  );

  const writeResultsOverride = useCallback(
    async (
      assignmentId: string,
      responseKeys: string[],
      value: Record<string, unknown> | ReturnType<typeof deleteField>,
      context: string
    ) => {
      if (!userId) throw new Error('Not authenticated');
      const patches: ResponsePatch[] = Array.from(new Set(responseKeys)).map(
        (key) => ({
          ref: doc(
            db,
            QUIZ_SESSIONS_COLLECTION,
            assignmentId,
            RESPONSES_COLLECTION,
            key
          ),
          patch: { resultsOverride: value },
          grade: {
            ref: quizGradeRef(assignmentId, key),
            clearPublished: true,
          },
        })
      );
      if (patches.length === 0) return;
      try {
        await commitResponsePatches(writeBatch(db), 0, patches);
      } catch (err) {
        logError(context, err, { assignmentId, count: patches.length });
        throw err;
      }
    },
    [userId]
  );

  const patchChosenResponses = useCallback(
    async (
      assignmentId: string,
      responseKeys: string[],
      buildPatch: (data: QuizResponse, responseKey: string) => ResponseWrite,
      context: string
    ) => {
      if (!userId) throw new Error('Not authenticated');
      const refs = Array.from(new Set(responseKeys)).map((key) =>
        doc(
          db,
          QUIZ_SESSIONS_COLLECTION,
          assignmentId,
          RESPONSES_COLLECTION,
          key
        )
      );
      try {
        await commitPaperWrittenPatches(refs, buildPatch);
      } catch (err) {
        logError(context, err, { assignmentId, count: refs.length });
        throw err;
      }
    },
    [userId]
  );

  const hideResultsForStudents = useCallback<
    UseQuizAssignmentsResult['hideResultsForStudents']
  >(
    (assignmentId, responseKeys) => {
      const override = { mode: 'hidden', publishedAt: Date.now() };
      return patchChosenResponses(
        assignmentId,
        responseKeys,
        (data, responseKey) => ({
          patch: hiddenResultsPatch(data, override),
          grade: {
            ref: quizGradeRef(assignmentId, responseKey),
            clearPublished: true,
          },
        }),
        'useQuizAssignments.hideResultsForStudents'
      );
    },
    [patchChosenResponses]
  );

  const clearResultsOverride = useCallback<
    UseQuizAssignmentsResult['clearResultsOverride']
  >(
    async (assignmentId, responseKeys, quizData) => {
      const session = quizData
        ? (await getDoc(doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId))).data()
        : undefined;
      const visibility = (session as QuizSession | undefined)?.scoreVisibility;
      if (!quizData || !visibility || visibility === 'none') {
        return writeResultsOverride(
          assignmentId,
          responseKeys,
          deleteField(),
          'useQuizAssignments.clearResultsOverride'
        );
      }
      if (!userId) throw new Error('Not authenticated');
      const assignmentSnap = await getDoc(
        doc(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId)
      );
      const sections = (session as QuizSession).sections;
      const ctx: ResponseGradingContext = {
        ...buildResponseGradingContext(quizData, assignmentSnap.data()),
        sections: sections?.length ? sections : undefined,
      };
      const withKey = visibility === 'score-responses-and-answers';
      if (withKey) await refreshPublishedKey(userId, assignmentId, quizData);
      const opts = {
        visibility,
        session: session as QuizSession,
        now: Date.now(),
        answerKey: withKey ? buildRevealedAnswers(quizData) : null,
        rubricExamples: withKey ? buildRevealedRubricExamples(quizData) : null,
        rubrics: visibilityShowsResponses(visibility)
          ? buildRevealedRubrics(quizData)
          : null,
        explanations:
          withKey &&
          (
            assignmentSnap.data() as
              { sessionOptions?: QuizSessionOptions } | undefined
          )?.sessionOptions?.showExplanations === true
            ? buildRevealedExplanations(quizData)
            : null,
      };
      return patchChosenResponses(
        assignmentId,
        responseKeys,
        (data, responseKey) => {
          const cleared = { ...data, resultsOverride: undefined };
          const graded = gradeResponseForPublish(cleared, ctx, responseKey);
          const patch = {
            ...classPublishPatch(cleared, graded, {
              ...opts,
              answerKey: withCalcRevealed(
                opts.answerKey,
                ctx.questionsById.values(),
                responseKey,
                cleared,
                servedModificationLevel(ctx, cleared)
              ),
              rubrics: revealedRubricsFor(
                opts.rubrics,
                servedModificationLevel(ctx, cleared)
              ),
            }),
            resultsOverride: deleteField(),
          };
          return {
            patch,
            grade: {
              ref: quizGradeRef(assignmentId, responseKey),
              data: quizGradeDoc(
                { ...cleared, answers: patch.answers },
                graded,
                visibility,
                opts.now
              ),
            },
          };
        },
        'useQuizAssignments.clearResultsOverride'
      );
    },
    [userId, writeResultsOverride, patchChosenResponses]
  );

  const shareAssignmentWithPlc = useCallback<
    UseQuizAssignmentsResult['shareAssignmentWithPlc']
  >(
    async (assignmentId, { plc, poolSyncGroupId }) => {
      if (!userId) throw new Error('Not authenticated');
      if (!poolSyncGroupId) throw new Error('A pool key is required');
      const now = Date.now();
      const linkage: PlcLinkage = {
        id: plc.id,
        name: plc.name,
        memberEmails: getPlcMemberEmails(plc),
      };
      const batch = writeBatch(db);
      batch.update(doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId), {
        plcId: plc.id,
        syncGroupId: poolSyncGroupId,
        plcLinkedAt: now,
      });
      batch.update(
        doc(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId),
        { plc: linkage, updatedAt: now }
      );
      await batch.commit();
    },
    [userId]
  );

  const stopSharingAssignmentWithPlc = useCallback<
    UseQuizAssignmentsResult['stopSharingAssignmentWithPlc']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');
      const batch = writeBatch(db);
      batch.update(doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId), {
        plcId: deleteField(),
        syncGroupId: deleteField(),
        plcLinkedAt: deleteField(),
      });
      batch.update(
        doc(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId),
        { plc: deleteField(), updatedAt: Date.now() }
      );
      await batch.commit();
    },
    [userId]
  );

  return useSandboxedQuizAssignments({
    assignments,
    loading,
    error,
    createAssignment,
    pauseAssignment,
    resumeAssignment,
    deactivateAssignment,
    reopenAssignment,
    reopenForStudents,
    deleteAssignment,
    updateAssignmentSettings,
    setAssignmentRosters,
    setAssignmentExportUrl,
    setAssignmentTargetSkippedCount,
    setAssignmentExportedResponseIds,
    shareAssignment,
    peekSharedAssignment,
    importSharedAssignment,
    previewSyncRemovals,
    syncAssignmentToLatest,
    publishAssignmentScores,
    unpublishAssignmentScores,
    countPendingPaperTranscripts: countPendingPaperTranscriptsFor,
    publishResultsForStudents,
    hideResultsForStudents,
    clearResultsOverride,
    shareAssignmentWithPlc,
    stopSharingAssignmentWithPlc,
  });
};
