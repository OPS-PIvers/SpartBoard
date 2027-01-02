import { useAssignmentPageIntent } from '@/components/libraryPage/assignmentPageIntent';
import { useReopenedForAutoEnd } from '@/hooks/useReopenedForAutoEnd';
import { useState, useCallback, useMemo, useRef } from 'react';
import {
  WidgetData,
  QuizConfig,
  QuizMetadata,
  QuizData,
  QuizBehaviorSettings,
  QuizWidgetKind,
} from '@/types';
import { withLiveTabWarnings } from '../utils/liveTabWarnings';
import { dueLockAt } from '@/utils/periodAccess';
import { addToOpenAssignment } from '@/utils/openAssignmentClasses';
import { getAssignmentWidgetKind } from '@/utils/quizWidgetKind';
import { PAPER_HANDWRITTEN_FEATURE } from '@/utils/paperWritten';
import { useDashboard } from '@/context/useDashboard';
import { type SharedBoardLocal } from '@/components/sharedBoard/SharedBoardItemGate';
import { useSharedBoardItemPublisher } from '@/hooks/useSharedBoardItem';
import { sharedBoardQuizPayload } from '@/utils/sharedBoardItems';
import { useAuth } from '@/context/useAuth';
import { useGradeFromMonitor } from '../useGradeFromMonitor';
import { useDialog } from '@/context/useDialog';
import { useQuiz } from '@/hooks/useQuiz';
import { assignmentFrozenFileId } from '@/utils/quizAssignBankDraw';
import { useQuizSessionTeacher } from '@/hooks/useQuizSession';
import { useQuizGradedResponses } from '@/hooks/useQuizGradedResponses';
import { useQuizAssignments } from '@/hooks/useQuizAssignments';
import { useQuizReorder } from '@/hooks/useQuizReorder';
import { useQuizDelete } from '@/hooks/useQuizDelete';
import { useQuizPlcShare } from '@/hooks/useQuizPlcShare';
import { useQuizPublish } from '@/hooks/useQuizPublish';
import { useQuizLinkShare } from '@/hooks/useQuizLinkShare';
import { canShowJoinCode } from '@/utils/anonymousJoin';
import { useQuizAssign } from '@/hooks/useQuizAssign';
import { useQuizPaperRewordSync } from '@/hooks/useQuizPaperRewordSync';
import { useQuizAutoTranslate } from '@/hooks/useQuizAutoTranslate';
import { useQuizPaperPrint } from '@/hooks/useQuizPaperPrint';
import { useQuizPaperAssign } from '@/hooks/useQuizPaperAssign';
import { useQuizLoader } from '@/hooks/useQuizLoader';
import { useQuizArchiveActions } from '@/hooks/useQuizArchiveActions';
import { useQuizSyncActions } from '@/hooks/useQuizSyncActions';
import { useQuizResultsActions } from '@/hooks/useQuizResultsActions';
import { useQuizAssignmentSettingsSave } from '@/hooks/useQuizAssignmentSettingsSave';
import { useQuizEditorSave } from '@/hooks/useQuizEditorSave';
import { useLibraryDuplicate } from '@/components/common/library/useLibraryDuplicate';
import { useFolders } from '@/hooks/useFolders';
import { useQuizDocumentImportGate } from '@/hooks/useQuizDocumentImportGate';
import { useQuizCapabilities } from '@/hooks/useQuizCapabilities';
import { useSyncedQuizGroupsByIds } from '@/hooks/useSyncedQuizGroups';
import { useTranslation } from 'react-i18next';
import { useAssignmentDetailActions } from '@/hooks/useAssignmentDetailActions';
import { useViewAsDriveStatus } from '@/hooks/useViewAsDriveStatus';
import { type StudentViewVersion } from '@/utils/quizStudentViewVersions';
import type { AssignedStudentView } from '@/utils/quizStudentViewSession';
import {
  CLASSROOM_ASSIGN_ENABLED,
  CLASSROOM_ASSIGN_ADMIN_ONLY,
} from '@/config/constants';
import { type QuizAssignment } from '@/types';
import { useQuizExport } from '../useQuizExport';
import { usePaperAnswerSheetsGate } from '@/hooks/usePaperAnswerSheetsGate';
import { PAPER_WRITTEN_HYBRID_FEATURE } from '@/utils/paperWrittenHybrid';
import { usePaperRosterIds } from '../usePaperRosterIds';
import { usePlcs } from '@/hooks/usePlcs';
import { useLastQuizAssignSettings } from '@/hooks/useLastQuizAssignSettings';
import {
  useSetAssignmentTargets,
  type SkipReason,
} from '@/hooks/useSetAssignmentTargets';
import type { StudentTargetRef } from '@/types';
import { useAssignPeriodAccess } from '@/hooks/useTeacherBellPeriods';
import { useClaudeReview } from '@/hooks/useClaudeReview';
import { useTourMaterialEditor } from '@/components/tours/tourMaterials';

import { useQuizPickers } from './useQuizPickers';
import { useQuizBankLibrary } from './useQuizBankLibrary';
import { useQuizImports } from './useQuizImports';
import { useQuizDistrict } from './useQuizDistrict';
import { loadHasAttemptsLeft } from '@/hooks/quizAssignments/attemptsLeft';
import { useQuizPublishState } from './useQuizPublishState';
import { useQuizSyncConflicts } from './useQuizSyncConflicts';
import { useQuizReviewStart } from './useQuizReviewStart';
import { useAssignedQuizLoaders } from '../components/assignedGradingQuiz';
import { useQuizChooseCounts } from './useQuizChooseCounts';
import { useQuizMerge } from './useQuizMerge';
import { useQuizPendingOpens } from './useQuizPendingOpens';
import { useQuizLiveQuiz } from './useQuizLiveQuiz';
import { useQuizPublishedSync } from './useQuizPublishedSync';
import { useSyncedPointsReload } from './useSyncedPointsReload';
import { useQuizScoreboardLink } from './useQuizScoreboardLink';
import { useQuizAutoReveal } from './useQuizAutoReveal';
import { useResultsClass } from '@/components/common/library/assigned/resultsClass';
import { normalizeQuizView } from '@/utils/quizView';

interface ClassPick {
  assignmentId: string;
  classKey: string | null;
}

export interface QuizWidgetControllerArgs {
  widget: WidgetData;
  variant?: QuizWidgetKind;
  local?: SharedBoardLocal;
  page?: { backLabel: string };
}

export function quizItemView(config: QuizConfig): string | null {
  return config.view === 'preview' ||
    config.view === 'results' ||
    config.view === 'monitor'
    ? config.selectedQuizId
    : null;
}

export const useQuizWidgetController = ({
  widget,
  variant = 'quiz',
  local,
  page,
}: QuizWidgetControllerArgs) => {
  const {
    updateWidget,
    addWidget,
    addToast,
    rosters,
    updateRoster,
    activeDashboard,
    pendingAssignmentSetupId,
    clearPendingAssignmentSetup,
    pendingAssignmentEditId,
    clearPendingAssignmentEdit,
    pendingQuizReveal,
    clearPendingQuizReveal,
  } = useDashboard();
  const { t } = useTranslation();
  const { saveEdit: saveTargetingEdit } = useAssignmentDetailActions();
  const {
    user,
    isAdmin,
    googleAccessToken,
    refreshGoogleToken,
    ensureGoogleScope,
    orgId,
    canAccessFeature,
    getAssignmentMode,
    appSettings,
    updateAppSettings,
    selectedBuildings,
    gradesTaught,
    globalPermissions,
  } = useAuth();
  const { districtLibraryOn, canUseQuizAi, canImportFromSchoology } =
    useQuizCapabilities();
  const viewAsDrive = useViewAsDriveStatus();
  const assignPeriodCtx = useAssignPeriodAccess(updateRoster);
  const quizAssignmentMode = getAssignmentMode('quiz');
  const { showConfirm } = useDialog();
  const canImportDocuments = useQuizDocumentImportGate();
  const claudeReview = useClaudeReview('quizzes');
  const canUseAiReader =
    canImportDocuments &&
    canAccessFeature('quiz-document-ai-reader') &&
    canUseQuizAi;
  const config = widget.config as QuizConfig;
  const isReview = variant === 'review';
  const quizDropsScoreboard = !isReview;
  const assessmentAssign = !isReview;
  const kindTag = { widgetKind: variant };
  const { save: saveLastAssignSettings } = useLastQuizAssignSettings(
    user?.uid,
    assessmentAssign
  );

  const pickers = useQuizPickers({ ensureGoogleScope, addToast });
  const { getDriveFileAsBlob } = pickers;

  const quizLibrary = useQuiz(user?.uid);
  const {
    quizzes,
    loading: quizzesLoading,
    saveQuiz,
    loadQuizData,
    loadSyncedTranslations,
    saveDriveSnapshot,
    deleteQuiz,
    duplicateQuiz,
    shareQuiz,
    pullSyncedQuiz,
    detachSyncedQuiz,
    attachSyncLinkage,
    detachSyncLinkage,
    isDriveConnected,
  } = quizLibrary;
  const boardQuiz =
    variant === 'quiz' && !local && quizItemView(config)
      ? quizzes.find((q) => q.id === config.selectedQuizId)
      : undefined;
  useSharedBoardItemPublisher({
    kind: 'quiz',
    itemId: boardQuiz?.id,
    title: boardQuiz?.title ?? '',
    version: boardQuiz ? String(boardQuiz.updatedAt) : null,
    build: async () => {
      if (!boardQuiz) throw new Error('quiz left the board');
      return sharedBoardQuizPayload(await loadQuizData(boardQuiz.driveFileId));
    },
    stampedOwnerUid: config.selectedQuizOwnerUid,
    stampOwner: (uid) =>
      updateWidget(widget.id, { config: { selectedQuizOwnerUid: uid } }),
  });
  const bankLibrary = useQuizBankLibrary({
    user,
    districtLibraryOn,
    bankLinksOn: canAccessFeature('question-bank-links'),
    addToast,
  });
  const {
    bankSources,
    bankSourcesLoading,
    loadBankContentsForQuiz,
    loadBankContent,
    banks,
    saveBank,
    moveBankToLibraryFolder,
    shareBankWithPlc,
    sharedBankSources,
    bankCopyLink,
  } = bankLibrary;

  const bankAiAllowed = canAccessFeature('question-bank-ai') && canUseQuizAi;
  const [reopenPickFor, setReopenPickFor] = useState<ClassPick | null>(null);
  const resultsClass = useResultsClass();
  const takesSchoologyReview =
    canImportFromSchoology &&
    variant === 'quiz' &&
    !local &&
    !!activeDashboard?.widgets.some((w) => w.id === widget.id);

  const assignmentsApi = useQuizAssignments(user?.uid);
  const liveSessionApi = useQuizSessionTeacher(
    config.activeAssignmentId,
    assignmentsApi.assignments.find((a) => a.id === config.activeAssignmentId)
      ?.overridesByStudentUid
  );
  const {
    session: liveSession,
    loading: liveSessionLoading,
    responses,
    endQuizSession,
    reopenStudentAttempt,
    revealAnswer,
  } = liveSessionApi;
  const gradedResponses = useQuizGradedResponses(liveSession?.id, responses);

  const activeAssignmentLockedCount = useMemo(
    () => responses.filter((r) => r.resultsLockedOut === true).length,
    [responses]
  );

  const {
    assignments,
    loading: assignmentsLoading,
    error: assignmentsError,
    createAssignment,
    pauseAssignment,
    resumeAssignment,
    deactivateAssignment,
    reopenAssignment,
    deleteAssignment,
    updateAssignmentSettings,
    setAssignmentRosters,
    setAssignmentTargetSkippedCount,
    shareAssignment,
    publishAssignmentScores,
    unpublishAssignmentScores,
    countPendingPaperTranscripts,
    previewSyncRemovals,
    syncAssignmentToLatest,
    shareAssignmentWithPlc,
    stopSharingAssignmentWithPlc,
  } = assignmentsApi;
  const assignedTabLifecycle = useMemo(
    () => ({
      pauseAssignment,
      resumeAssignment,
      deactivateAssignment,
      reopenAssignment,
    }),
    [pauseAssignment, resumeAssignment, deactivateAssignment, reopenAssignment]
  );

  const { setAssignmentTargets } = useSetAssignmentTargets();
  const [assignSkippedByAssignmentId, setAssignSkippedByAssignmentId] =
    useState<Record<string, { ref: StudentTargetRef; reason: SkipReason }[]>>(
      {}
    );

  const {
    folders: quizFolders,
    moveItem: moveQuizItem,
    createFolder: createQuizFolder,
  } = useFolders(user?.uid, 'quiz');

  const imports = useQuizImports({
    widgetId: widget.id,
    user,
    canImportFromSchoology,
    takesSchoologyReview,
    saveQuiz,
    saveBank,
    moveBankToLibraryFolder,
    createQuizFolder,
    moveQuizItem,
  });

  const { plcs } = usePlcs();

  const syncGroupIds = useMemo(() => {
    const ids = new Set<string>();
    for (const q of quizzes) {
      if (q.sync) ids.add(q.sync.groupId);
    }
    for (const a of assignments) {
      if (a.sync) ids.add(a.sync.groupId);
    }
    return Array.from(ids);
  }, [quizzes, assignments]);
  const { groups: syncedGroups } = useSyncedQuizGroupsByIds(syncGroupIds);
  const district = useQuizDistrict({
    user,
    variant,
    districtLibraryOn,
    selectedBuildings,
    gradesTaught,
    syncedGroups,
    bankSources,
  });
  const { isDistrictCopy } = district;

  const kindAssignments = useMemo(
    () => assignments.filter((a) => getAssignmentWidgetKind(a) === variant),
    [assignments, variant]
  );

  const [sharePlcResultsTarget, setSharePlcResultsTarget] =
    useState<QuizAssignment | null>(null);
  const [editingAssignment, setEditingAssignment] =
    useState<QuizAssignment | null>(null);
  const [inlineSettingsRev, setInlineSettingsRev] = useState(0);
  const publishState = useQuizPublishState({
    countPendingPaperTranscripts,
    loadHasAttemptsLeft,
  });
  const {
    publishingAssignment,
    setPublishingAssignment,
    publishEndsAssignment,
    bulkPublishing,
    bulkPublish,
  } = publishState;

  const [assigningToClassroom, setAssigningToClassroom] = useState<{
    id: string;
    code: string;
    title: string;
    dueAt: number | null;
    dueAtHasTime?: boolean;
    classlinkClassIds?: string[];
  } | null>(null);
  const canAssignToClassroom =
    CLASSROOM_ASSIGN_ENABLED &&
    (!CLASSROOM_ASSIGN_ADMIN_ONLY || isAdmin === true) &&
    canAccessFeature('google-classroom');

  const [studentView, setStudentView] = useState<
    | ((
        | { quiz: QuizData; behavior: QuizBehaviorSettings }
        | { assigned: AssignedStudentView }
      ) & { versions?: StudentViewVersion[]; initialVersionId?: string })
    | null
  >(null);

  const quizDuplicate = useLibraryDuplicate({
    duplicate: duplicateQuiz,
    addToast,
  });

  const [resultsEnterToken, setResultsEnterToken] = useState(0);
  const gradeFlow = useGradeFromMonitor(config.view, isReview, (view) =>
    updateWidget(widget.id, { config: { ...config, view } })
  );
  const [prevView, setPrevView] = useState(config.view);
  if (config.view !== prevView) {
    setPrevView(config.view);
    if (config.view === 'results') {
      setResultsEnterToken((n) => n + 1);
    }
  }

  const [editingQuiz, setEditingQuiz] = useState<QuizData | null>(null);
  const [editingMeta, setEditingMeta] = useState<QuizMetadata | null>(null);
  const paperSheets = { enabled: usePaperAnswerSheetsGate() };

  const paperUid = paperSheets.enabled && !isReview ? user?.uid : undefined;
  const latestSavedQuiz = useRef<QuizData | null>(null);
  const writtenOnPaperOn =
    !!paperUid &&
    canAccessFeature(PAPER_HANDWRITTEN_FEATURE) &&
    canAccessFeature(PAPER_WRITTEN_HYBRID_FEATURE);
  const printedVersionsOn = !!paperUid;
  const paperRosterIds = usePaperRosterIds(user?.uid, config, assignments);
  const studentCopyOn = !!paperUid;
  const paperCopiesMenuOn = !!paperUid;

  const [paperOcr, setPaperOcr] = useState<{
    quiz: QuizData;
    meta: QuizMetadata;
  } | null>(null);
  const [answerKeyFill, setAnswerKeyFill] = useState<{
    quiz: QuizData;
    meta: QuizMetadata;
  } | null>(null);
  const [savingQuizId, setSavingQuizId] = useState<string | null>(null);

  const { syncConflicts, resolveSyncConflict } = useQuizSyncConflicts({
    quizzes,
    syncedGroups,
    editingMeta,
    savingQuizId,
    isDriveConnected,
    pullSyncedQuiz,
    attachSyncLinkage,
    isDistrictCopy,
    addToast,
  });

  const plcShare = useQuizPlcShare({
    user,
    plcs,
    banks,
    shareBankWithPlc,
    sharedBankSources,
    loadQuizData,
    saveQuiz,
    attachSyncLinkage,
    detachSyncLinkage,
    loadSyncedTranslations,
    addToast,
    showConfirm,
    shareAssignmentWithPlc,
    stopSharingAssignmentWithPlc,
    setSharePlcResultsTarget,
    shareQuiz,
    loadBankContentsForQuiz,
    bankCopyLink,
  });

  const setView = useCallback(
    (view: QuizConfig['view']) => {
      updateWidget(widget.id, { config: { ...config, view } });
    },
    [updateWidget, widget.id, config]
  );

  const assignedLoaders = useAssignedQuizLoaders(
    user?.uid,
    loadQuizData,
    bankLibrary.loadBankData
  );
  const loader = useQuizLoader({
    quizzes,
    loadQuizData,
    saveDriveSnapshot,
    loadBankContent,
    loadBankContentsForQuiz,
    setView,
    addToast,
  });
  const {
    loadedQuizData,
    setLoadedQuizData,
    loadedQuizFileId,
    setLoadedQuizFileId,
    loadingQuizData,
    loadQuiz,
    withSampleBankDraw,
    freezeForAssign,
    loadAnswerKeyQuiz,
    loadAnswerKeyQuizQuietly,
    loadQuizQuietly,
    loadKeyQuizFor,
  } = loader;

  useTourMaterialEditor(widget.id, 'quiz', editingQuiz?.id, (itemId) => {
    const meta = quizzes.find((q) => q.id === itemId);
    if (!meta) return;
    void loadQuiz(meta).then((data) => {
      if (!data) return;
      setEditingQuiz(data);
      setEditingMeta(meta);
    });
  });

  const quizExport = useQuizExport(loadQuiz);

  const syncPaperRewords = useQuizPaperRewordSync({
    paperSheets,
    canAccessFeature,
    assignments,
    addToast,
  });
  const { translationLoader, autoTranslateTargetedLocales } =
    useQuizAutoTranslate({
      user,
      googleAccessToken,
      refreshGoogleToken,
      canAccessFeature,
      isDistrictCopy,
      addToast,
    });
  const paperPrint = useQuizPaperPrint({
    user,
    quizzes,
    assignments,
    rosters,
    addToast,
    loadQuiz,
    loadAnswerKeyQuiz,
    translationLoader,
  });
  const { queuePrintedGroups } = paperPrint;
  const paperAssign = useQuizPaperAssign({
    user,
    paperUid,
    plcs,
    syncedGroups,
    assignments,
    kindTag,
    addToast,
    loadQuiz,
    loadBankContentsForQuiz,
    isDistrictCopy,
    freezeForAssign,
    saveQuiz,
    saveDriveSnapshot,
    createAssignment,
    deactivateAssignment,
    paperAssignmentMeta: paperPrint.paperAssignmentMeta,
    loadPaperQuizUsed: paperPrint.loadPaperQuizUsed,
    warnLibraryFallback: paperPrint.warnLibraryFallback,
  });

  const { reviewLaunch } = useQuizReviewStart({
    widgetId: widget.id,
    config,
    rosters,
    loadQuizQuietly,
    loadBankContentsForQuiz,
    saveDriveSnapshot,
    createAssignment,
    loadAnswerKeyQuiz,
    addToast,
    updateWidget,
  });

  const { offerChooseCountUpdate } = useQuizChooseCounts({
    assignments,
    showConfirm,
    loadQuizData,
    loadBankContentsForQuiz,
    addToast,
  });

  const { handleMergeQuizzes } = useQuizMerge({
    loadQuizData,
    saveQuiz,
    showConfirm,
    addToast,
    setEditingQuiz,
    setEditingMeta,
  });

  const { openQuizEditor } = useQuizPendingOpens({
    widget,
    config,
    isReview,
    quizzes,
    quizzesLoading,
    assignments,
    kindAssignments,
    assignmentsLoading,
    clearPendingAssignmentSetup,
    clearPendingAssignmentEdit,
    pendingAssignmentEditId,
    pendingQuizReveal,
    clearPendingQuizReveal,
    setEditingAssignment,
    setEditingQuiz,
    setEditingMeta,
    updateWidget,
    loadQuiz,
    loadAnswerKeyQuiz,
    withSampleBankDraw,
    setLoadedQuizFileId,
    setLoadedQuizData,
    isDistrictCopy,
    setView,
    claudeReview,
  });

  const { liveQuizData, reopenWithCurrentKey } = useQuizLiveQuiz({
    user,
    quizzes,
    quizzesLoading,
    assignments,
    assignmentsLoading,
    bankSourcesLoading,
    liveSession,
    endQuizSession,
    reopenStudentAttempt,
    loadedQuizData,
    loadedQuizFileId,
    loadingQuizData,
    loadAnswerKeyQuiz,
    loadAnswerKeyQuizQuietly,
    setView,
  });

  useSyncedPointsReload({
    config,
    assignments,
    loadKeyQuizFor,
    setLoadedQuizData,
  });

  const { syncPublishedAssignmentsOf, refreshPublishedScores } =
    useQuizPublishedSync({
      user,
      config,
      quizzes,
      assignments,
      editingQuiz,
      responses,
      loadKeyQuizFor,
    });

  const scoreboard = useQuizScoreboardLink({
    widget,
    config,
    isReview,
    quizDropsScoreboard,
    orgId,
    activeDashboard,
    rosters,
    assignments,
    liveSession,
    liveSessionLoading,
    responses: gradedResponses,
    liveQuizData,
    updateWidget,
    addWidget,
  });

  useQuizAutoReveal({ liveSession, liveQuizData, revealAnswer });

  useReopenedForAutoEnd(assignments, deactivateAssignment);

  const handleReorderQuizzes = useQuizReorder(user, addToast);
  const quizDelete = useQuizDelete({
    quizzes,
    user,
    assignments,
    assignmentsLoading,
    assignmentsError,
    addToast,
    deleteQuiz,
  });
  const publish = useQuizPublish({
    user,
    quizzes,
    addToast,
    orgId,
    canAssignToClassroom,
    paperSheets,
    updateAppSettings,
    loadAnswerKeyQuizQuietly,
    deactivateAssignment,
    publishAssignmentScores,
    unpublishAssignmentScores,
    publishingAssignment,
    setPublishingAssignment,
    bulkPublishing,
    settleBulkPublish: bulkPublish.settle,
    publishEndsAssignment,
  });

  const linkShare = useQuizLinkShare({
    quizzes,
    addToast,
    shareQuiz,
    loadBankContentsForQuiz,
    loadQuizQuietly,
    createAssignment,
    shareAssignment,
    kindTag,
  });

  const quizAssign = useQuizAssign({
    user,
    widgetId: widget.id,
    config,
    rosters,
    addToast,
    updateWidget,
    canAccessFeature,
    joinCodeAllowed: canShowJoinCode({
      canAccessFeature,
      globalPermissions,
      selectedBuildings,
    }),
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
  });

  const archiveActions = useQuizArchiveActions({
    widgetId: widget.id,
    config,
    quizzes,
    kindAssignments,
    addToast,
    updateWidget,
    showConfirm,
    loadAnswerKeyQuiz,
    pauseAssignment,
    resumeAssignment,
    deactivateAssignment,
    reopenAssignment,
    deleteAssignment,
    setEditingAssignment,
  });
  const { openArchiveMonitor, openArchiveResults } = archiveActions;

  const syncActions = useQuizSyncActions({
    quizzes,
    isDistrictCopy,
    addToast,
    showConfirm,
    pullSyncedQuiz,
    detachSyncedQuiz,
    previewSyncRemovals,
    syncAssignmentToLatest,
    refreshPublishedScores,
  });
  const resultsActions = useQuizResultsActions({
    user,
    widgetId: widget.id,
    config,
    quizzes,
    assignments,
    addToast,
    updateWidget,
    loadQuizData,
    saveQuiz,
    saveDriveSnapshot,
    banks,
    editBankQuestions: bankLibrary.editBankQuestions,
    loadBankContentsForQuiz,
    updateAssignmentSettings,
    setLoadedQuizData,
  });
  const liveTabWarnings = (a: QuizAssignment): QuizAssignment =>
    withLiveTabWarnings(a, liveSession);
  const saveAssignmentSettings = useQuizAssignmentSettingsSave({
    user,
    orgId,
    rosters,
    assignments,
    addToast,
    t,
    liveTabWarnings,
    updateAssignmentSettings,
    setAssignmentRosters,
    saveTargetingEdit,
    setEditingAssignment,
  });
  const saveEditedQuiz = useQuizEditorSave({
    editingMeta,
    plcs,
    addToast,
    saveQuiz,
    pullSyncedQuiz,
    latestSavedQuiz,
    setSavingQuizId,
    setEditingQuiz,
    setEditingMeta,
    setLoadedQuizData,
    setLoadedQuizFileId,
  });

  useAssignmentPageIntent({
    assignments,
    loading: assignmentsLoading || quizzesLoading,
    open: (a, results) =>
      results ? openArchiveResults(a) : openArchiveMonitor(a),
    onPage: config.view === 'monitor' || config.view === 'results',
  });

  const closeQuizEditor = () => {
    const saved = latestSavedQuiz.current;
    const finished = saved ?? editingQuiz;
    latestSavedQuiz.current = null;
    if (saved && editingMeta) syncPublishedAssignmentsOf(editingMeta.id);
    if (finished) void syncPaperRewords(finished);
    if (finished && editingMeta) {
      void offerChooseCountUpdate(editingQuiz, finished, editingMeta);
    }
    setEditingQuiz(null);
    setEditingMeta(null);
  };

  const backToLibrary = () => {
    const liveMeta =
      liveSession && liveSession.status !== 'ended'
        ? quizzes.find((q) => q.id === liveSession.quizId)
        : undefined;
    const frozenId = assignmentFrozenFileId(
      assignments.find((a) => a.id === liveSession?.assignmentId)
    );
    const sameAsLive =
      !!liveMeta &&
      !!loadedQuizData &&
      (frozenId && frozenId !== liveMeta.driveFileId
        ? loadedQuizFileId === frozenId
        : loadedQuizData.id === liveMeta.id);
    if (!sameAsLive) {
      setLoadedQuizData(null);
      setLoadedQuizFileId(null);
    }
    setView('manager');
  };

  const addClassesToAssignment = (
    assignmentId: string,
    addRosterIds: string[]
  ): Promise<boolean> => {
    const target = assignments.find((a) => a.id === assignmentId);
    return addToOpenAssignment({
      assignments,
      assignmentId,
      rosters,
      addRosterIds,
      dueLockAt: target ? dueLockAt(target) : null,
      save: (a, edit) =>
        setAssignmentRosters(a.id, edit, edit.periodAccessRows, [], []),
      toast: addToast,
    });
  };

  const pageAssignment = config.activeAssignmentId
    ? assignments.find((a) => a.id === config.activeAssignmentId)
    : undefined;
  const pageFor =
    !isReview &&
    canAccessFeature('assignment-page') &&
    pageAssignment &&
    getAssignmentWidgetKind(pageAssignment) === 'quiz' &&
    pageAssignment.mode !== 'view-only'
      ? pageAssignment
      : null;

  return {
    widget,
    view: normalizeQuizView(config.view),
    variant,
    local,
    page,
    config,
    isReview,
    updateWidget,
    addToast,
    setView,
    user,
    isAdmin,
    googleAccessToken,
    viewAsDrive,
    canAccessFeature,
    appSettings,
    ensureGoogleScope,
    rosters,
    plcs,
    syncedGroups,
    assignPeriodCtx,
    quizAssignmentMode,
    can: {
      canUseQuizAi,
      canImportFromSchoology,
      canImportDocuments,
      canUseAiReader,
      bankAiAllowed,
      canAssignToClassroom,
    },
    paperGates: {
      paperSheets,
      paperUid,
      writtenOnPaperOn,
      printedVersionsOn,
      studentCopyOn,
      paperCopiesMenuOn,
    },
    quizLibrary,
    quizFolders: { quizFolders, moveQuizItem, createQuizFolder },
    loader,
    assignedLoaders,
    pickers,
    imports,
    bankLibrary,
    district,
    assignmentsApi,
    assignedTabLifecycle,
    kindAssignments,
    activeAssignmentLockedCount,
    assignSkippedByAssignmentId,
    settings: {
      editingAssignment,
      setEditingAssignment,
      inlineSettingsRev,
      setInlineSettingsRev,
      pendingAssignmentSetupId,
      clearPendingAssignmentSetup,
      saveAssignmentSettings,
      liveTabWarnings,
    },
    live: {
      ...liveSessionApi,
      responses: gradedResponses,
      reopenWithCurrentKey,
      reopenPickFor,
      setReopenPickFor,
      resultsClass,
      quizDropsScoreboard,
      paperRosterIds,
      resultsEnterToken,
      gradeFlow,
    },
    scoreboard,
    publish: { ...publishState, ...publish },
    plcShare: { ...plcShare, sharePlcResultsTarget, setSharePlcResultsTarget },
    syncConflict: { syncConflicts, resolveSyncConflict },
    editor: {
      editingQuiz,
      setEditingQuiz,
      editingMeta,
      setEditingMeta,
      openQuizEditor,
      saveEditedQuiz,
      closeQuizEditor,
    },
    paperTools: {
      paperOcr,
      setPaperOcr,
      answerKeyFill,
      setAnswerKeyFill,
      syncPaperRewords,
    },
    paperPrint,
    paperAssign,
    classroom: { assigningToClassroom, setAssigningToClassroom },
    studentPreview: { studentView, setStudentView },
    actions: {
      linkShare,
      quizAssign,
      archiveActions,
      syncActions,
      resultsActions,
      quizDelete,
      quizDuplicate,
      quizExport,
      reviewLaunch,
      handleReorderQuizzes,
      handleMergeQuizzes,
    },
    backToLibrary,
    addClassesToAssignment,
    pageFor,
  };
};

export type QuizWidgetController = ReturnType<typeof useQuizWidgetController>;
