import { Button } from '@/components/common/Button';
import { useAssignmentPageIntent } from '@/components/libraryPage/assignmentPageIntent';
import { useReopenedForAutoEnd } from '@/hooks/useReopenedForAutoEnd';
import React, {
  lazy,
  Suspense,
  useState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import {
  WidgetData,
  QuizConfig,
  QuizMetadata,
  QuizData,
  QuizQuestion,
  ScoreboardConfig,
  QuizBehaviorSettings,
  QuizWidgetKind,
} from '@/types';
import { withLiveTabWarnings } from './utils/liveTabWarnings';
import { dueLockAt } from '@/utils/periodAccess';
import { addToOpenAssignment } from '@/utils/openAssignmentClasses';
import { getAssignmentWidgetKind } from '@/utils/quizWidgetKind';
import { normalizeQuizView } from '@/utils/quizView';
import { useReviewLaunch } from './useReviewLaunch';
import { useLiveSessionQuiz } from './useLiveSessionQuiz';
import { useLiveScoreboardSync } from './useLiveScoreboardSync';
import { quizQuestionDedupeKey } from '@/utils/quizSearchText';
import {
  PAPER_HANDWRITING_AI_FEATURE,
  PAPER_HANDWRITTEN_FEATURE,
  PAPER_KEPT_PAGES_FEATURE,
} from '@/utils/paperWritten';
import { useDashboard } from '@/context/useDashboard';
import { useConnectionsEnabled } from '@/hooks/useConnectionsEnabled';
import { followingScoreboard, followLeaderId } from '@/utils/connectionEngine';
import { hasConnectionTab } from '@/components/connections/connectionSummary';
import { openConnectionEditor } from '@/context/connectionsUiStore';
import { useConnectionWidgetTitle } from '@/hooks/useConnectionWidgetTitle';
import { useInSubShare } from '@/hooks/useShareContent';
import { SubShareQuizWidget } from './SubShareWidget';
import {
  SharedBoardQuizUnavailable,
  SharedBoardQuizView,
} from './SharedBoardQuizView';
import {
  SharedBoardItemGate,
  type SharedBoardLocal,
} from '@/components/sharedBoard/SharedBoardItemGate';
import { useSharedBoardItemPublisher } from '@/hooks/useSharedBoardItem';
import {
  sharedBoardQuizPayload,
  type SharedBoardQuizPayload,
} from '@/utils/sharedBoardItems';
import { useAuth } from '@/context/useAuth';
import { useGradeFromMonitor } from './useGradeFromMonitor';
import { useDialog } from '@/context/useDialog';
import { useQuiz } from '@/hooks/useQuiz';
import { useBankSources, type BankSource } from '@/hooks/useBankSources';
import { loadCatalogCodes } from '@/hooks/useStandardsCatalog';
import { useQuestionBanks } from '@/hooks/useQuestionBanks';
import {
  assignmentFrozenFileId,
  unfrozenAssignmentCount,
  withCurrentAnswerKeys,
  keyFixOptionsFor,
} from '@/utils/quizAssignBankDraw';
import { BankEditorModal } from './components/BankEditorModal';
import type { QuestionBankData, QuestionBankMetadata } from '@/types';
import { logError } from '@/utils/logError';
import {
  refreshScoreOnSubmitKey,
  useReopenWithCurrentKey,
} from '@/hooks/quizAssignments/refreshScoreKey';
import {
  quizPublishedSource,
  syncPublishedQuizScores,
  usePublishedScoreSync,
} from '@/hooks/quizAssignments/publishedScoreSync';
import { useQuizSessionTeacher } from '@/hooks/useQuizSession';
import { useQuizAssignments } from '@/hooks/useQuizAssignments';
import { useQuizReorder } from '@/hooks/useQuizReorder';
import { useQuizDelete } from '@/hooks/useQuizDelete';
import { useQuizPlcShare } from '@/hooks/useQuizPlcShare';
import { useQuizPublish } from '@/hooks/useQuizPublish';
import { useBulkPublishRequest } from '@/hooks/useBulkPublishRequest';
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
import { useLibraryDelete } from '@/components/common/library/useLibraryDelete';
import { LIBRARY_ITEM_NOUNS } from '@/components/common/library/useLibraryDeleteConfirm';
import { useFolders } from '@/hooks/useFolders';
import { useGooglePicker } from '@/hooks/useGooglePicker';
import { useQuizDocumentImportGate } from '@/hooks/useQuizDocumentImportGate';
import { useQuizCapabilities } from '@/hooks/useQuizCapabilities';
import {
  attachDocumentImages as attachImagesToQuiz,
  driveStimulusUploader,
  type ExtractedImage,
} from '@/utils/quizDocumentImport';
import { needsWordExport } from '@/utils/quizDocumentImport/limits';
import { readTestAndKey } from '@/utils/quizDocumentImport/readTestAndKey';
import { fetchImageThroughServer } from '@/utils/quizDocumentImport/remoteImageFetcher';
import { CartridgeBankImportModal } from './components/CartridgeBankImportModal';
import { SchoologyInboxModal } from './components/SchoologyInboxModal';
import { useSchoologyInbox } from '@/hooks/useSchoologyInbox';
import {
  completeImportHandoff,
  takeImportHandoff,
  useImportHandoff,
} from '@/components/import/importHandoff';
import {
  claimSchoologyReview,
  subscribeSchoologyReview,
} from '@/utils/schoologyInbox';
import { useSyncedQuizGroupsByIds } from '@/hooks/useSyncedQuizGroups';
import { usePlcAutoPullSync } from '@/hooks/usePlcAutoPullSync';
import { PlcSyncConflictPrompt } from '@/components/plc/sync/PlcSyncConflictPrompt';
import { PlcShareTargetModal } from '@/components/plc/PlcShareTargetModal';
import { QuizManager } from './components/QuizManager';
import { ImportWizard } from '@/components/common/library/importer';
import { SchoologyExportGuide } from '@/components/common/library/importer/SchoologyExportGuide';
import { createQuizImportAdapter } from './adapters/quizImportAdapter';
import {
  extractQuizFromDocument,
  extractTestSetFromDocument,
} from '@/utils/quizDocumentImport/aiReaderApi';
import {
  SHUFFLED_BEHAVIOR,
  type VersionImportBuild,
} from '@/utils/quizDocumentImport/versionPlan';
import { saveRubricDoc } from '@/hooks/useRubrics';
import { QuizEditorModal } from './components/QuizEditorModal';
import { QuizPreview } from './components/QuizPreview';
import { QuizResults } from './components/QuizResults';
import { QuizAssignmentSettingsModal } from './components/QuizAssignmentSettingsModal';
import { useTranslation } from 'react-i18next';
import { useAssignmentDetailActions } from '@/hooks/useAssignmentDetailActions';
import { loadServedLocales, servedLocalesOf } from '@/utils/quizServedLocales';
import { SharePlcResultsModal } from './components/SharePlcResultsModal';
import { QuizAssignmentImportSetupModal } from '@/components/quiz/QuizAssignmentImportSetupModal';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { ViewAsDriveEmptyState } from '@/components/viewAs/ViewAsDriveEmptyState';
import { useViewAsDriveStatus } from '@/hooks/useViewAsDriveStatus';
import { PublishScoresModal } from '@/components/common/library/PublishScoresModal';
import { sharedSubmitResults } from '@/utils/submitResultsLevel';
import { sharedVisibility } from '@/components/common/library/assigned/bulkPublish';
import { PublishInProgressDialog } from '@/components/common/library/PublishInProgressDialog';
import { AssignToClassroomModal } from '@/components/classroomAddon/AssignToClassroomModal';
import { loadAssignedStudentView } from '@/utils/quizAssignedStudentViewLoad';
import { languageDisplayLabel } from '@/utils/languageDisplayLabel';
import { QUIZ_TIME_LIMIT_FEATURE } from '@/utils/quizTimeLimit';
import {
  versionsFromOverrides,
  versionsWithOptionText,
  type StudentViewVersion,
} from '@/utils/quizStudentViewVersions';
import type { AssignedStudentView } from '@/utils/quizStudentViewSession';
import { functions, storage } from '@/config/firebase';
import { ref as storageRef, uploadBytes } from 'firebase/storage';
import {
  CLASSROOM_ASSIGN_ENABLED,
  CLASSROOM_ASSIGN_ADMIN_ONLY,
} from '@/config/constants';
import { fibGradingFromAssignment } from '@/utils/quizFibAnswers';
import {
  autoRevealCount,
  sessionQuestionAt,
  sessionQuestionCount,
} from '@/utils/quizSessionPhase';
import {
  applySectionCounts,
  chooseCountChanges,
  sessionNeedsCounts,
} from '@/hooks/quizCountedChoicesWrite';
import { RESULTS_PROTECTION_DEFAULTS, type QuizAssignment } from '@/types';
import { useAssignmentPseudonymsMulti } from '@/hooks/useAssignmentPseudonyms';
import { releasePaperRow } from '@/hooks/quizSession/joinHelpers';
import { QuizLiveMonitor } from './components/QuizLiveMonitor';
import {
  PaperPrintModal,
  type PaperCopyStudent,
} from './components/PaperPrintModal';
import {
  PaperImportModal,
  type PaperImportRequestExtra,
  type PaperImportWrittenResult,
} from './components/PaperImportModal';
import { PaperReprintModal } from './components/PaperReprintModal';
import { PaperGroupReprintModal } from './components/PaperGroupReprintModal';
import {
  firestoreDocData,
  readPaperImportQuota,
} from '@/utils/paperImportQuota';
import { PaperQuestionTextModal } from './components/PaperQuestionTextModal';
import { usePendingQuizPreview } from './usePendingQuizPreview';
import { useQuizExport } from './useQuizExport';
import { AnswerKeyFillModal } from './components/AnswerKeyFill';
import { httpsCallable } from 'firebase/functions';
import type {
  ImportPaperResponsesResult,
  ImportPaperSheetPayload,
} from '@/utils/paperImportPlan';
import { usePaperAnswerSheetsGate } from '@/hooks/usePaperAnswerSheetsGate';
import { PAPER_WRITTEN_HYBRID_FEATURE } from '@/utils/paperWrittenHybrid';
import { savePaperBatch, savePendingReview } from '@/utils/paperBatchStore';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { usePaperRosterIds } from './usePaperRosterIds';
import {
  AlertTriangle,
  LogIn,
  Gamepad2,
  EyeOff,
  Send,
  Settings as SettingsIcon,
  Share2,
  Trash2,
  Users2,
} from 'lucide-react';
import {
  AssignmentPageViews,
  type AssignmentPageView,
} from '@/components/common/library/assigned';
import type { LibraryMenuAction } from '@/components/common/library/types';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';
import { usePlcs } from '@/hooks/usePlcs';
import { getQuizBehavior } from '@/utils/quizBehavior';
import { useLastQuizAssignSettings } from '@/hooks/useLastQuizAssignSettings';
import {
  useSetAssignmentTargets,
  type SkipReason,
} from '@/hooks/useSetAssignmentTargets';
import type { StudentTargetRef } from '@/types';
import { useAssignPeriodAccess } from '@/hooks/useTeacherBellPeriods';
import { revealValueFor } from '@/utils/quizFibAlternates';
import { useClaudeReview } from '@/hooks/useClaudeReview';
import { useTourMaterialEditor } from '@/components/tours/tourMaterials';
import { isDistrictLinkedCopy } from '@/utils/districtLibraryOrigin';
import {
  addDistrictBank,
  removeDistrictBank,
  moveDistrictBank,
  useDistrictLibraryForTeacher,
} from '@/hooks/useDistrictLibrary';
import { DistrictLibraryModal } from './components/DistrictLibraryModal';
import { useDistrictFolders } from '@/hooks/useDistrictLibraryFolders';
import { Spinner } from '@/components/common/Spinner';

const QuizStudentView = lazy(() =>
  import('@/components/quiz/QuizStudentView').then((m) => ({
    default: m.QuizStudentView,
  }))
);

const LibraryPageFrame: React.FC<{
  on: boolean;
  children: React.ReactNode;
}> = ({ on, children }) =>
  on ? (
    <div
      className="fixed inset-0 z-modal flex flex-col bg-white"
      role="dialog"
      aria-modal="true"
    >
      {children}
    </div>
  ) : (
    <>{children}</>
  );

const TeacherQuizWidget: React.FC<{
  widget: WidgetData;
  variant?: QuizWidgetKind;
  local?: SharedBoardLocal;
  page?: { backLabel: string };
}> = ({ widget, variant = 'quiz', local, page }) => {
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
  const titleOf = useConnectionWidgetTitle();
  const assignPeriodCtx = useAssignPeriodAccess(updateRoster);
  const quizAssignmentMode = getAssignmentMode('quiz');
  const { showConfirm } = useDialog();
  const { openPicker } = useGooglePicker();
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

  const pickSheet = useCallback(async (): Promise<{ url: string } | null> => {
    const token = await ensureGoogleScope('drive.file', { interactive: true });
    if (!token) {
      throw new Error('Google Drive access is required. Please sign in again.');
    }
    const picked = await openPicker({ mode: 'sheets', token });
    if (!picked) return null;
    return { url: `https://docs.google.com/spreadsheets/d/${picked.id}/edit` };
  }, [ensureGoogleScope, openPicker]);

  const { getDriveFileAsBlob, getDriveDocumentAsBlob, driveService } =
    useGoogleDrive();
  const pickScanFromDrive = useCallback(async (): Promise<File | null> => {
    const token = await ensureGoogleScope('drive.file', { interactive: true });
    if (!token) {
      throw new Error('Google Drive access is required. Please sign in again.');
    }
    const picked = await openPicker({ mode: 'scans', token });
    if (!picked) return null;
    const downloaded = await getDriveFileAsBlob(picked.id);
    if (!downloaded)
      throw new Error('Could not download that file from Drive.');
    return new File([downloaded.blob], downloaded.name || picked.name, {
      type: downloaded.mimeType || picked.mimeType,
    });
  }, [ensureGoogleScope, openPicker, getDriveFileAsBlob]);

  const pickDocument = useCallback(async (): Promise<{
    file: Blob;
    fileName: string;
  } | null> => {
    const token = await ensureGoogleScope('drive.file', { interactive: true });
    if (!token) {
      throw new Error('Google Drive access is required. Please sign in again.');
    }
    const picked = await openPicker({ mode: 'documents', token });
    if (!picked) return null;
    let downloaded = await getDriveDocumentAsBlob(picked.id, 'pdf');
    if (
      downloaded?.mimeType === 'application/pdf' &&
      picked.mimeType !== 'application/pdf'
    ) {
      const { pdfPageCount } =
        await import('@/utils/quizDocumentImport/pdfBrowserDeps');
      const { blob } = downloaded;
      if (await needsWordExport(() => pdfPageCount(blob))) {
        downloaded =
          (await getDriveDocumentAsBlob(picked.id, 'docx').catch(() => null)) ??
          downloaded;
      }
    }
    if (!downloaded)
      throw new Error('Could not download that file from Drive.');
    return {
      file: downloaded.blob,
      fileName: downloaded.name || picked.name,
    };
  }, [ensureGoogleScope, openPicker, getDriveDocumentAsBlob]);

  const documentImagesRef = useRef<readonly ExtractedImage[]>([]);

  const stimulusUploader = useMemo(
    () => driveStimulusUploader(driveService),
    [driveService]
  );

  const attachDocumentImages = useCallback(
    async (quiz: QuizData): Promise<QuizData> => {
      const images = documentImagesRef.current;
      const uploader = stimulusUploader;

      const skip = () => attachImagesToQuiz(quiz, [], uploader);
      if (images.length === 0) return skip();

      if (!driveService) {
        addToast(
          'Connect Google Drive to bring in the pictures. The quiz was created without them.',
          'warning'
        );
        return skip();
      }

      return attachImagesToQuiz(quiz, images, uploader);
    },
    [driveService, stimulusUploader, addToast]
  );

  const {
    quizzes,
    loading: quizzesLoading,
    error: quizzesError,
    saveQuiz,
    loadQuizData,
    loadSyncedTranslations,
    saveDriveSnapshot,
    deleteQuiz,
    duplicateQuiz,
    addLinkedDistrictQuiz,
    importFromSheet,
    importFromCSV,
    createQuizTemplate,
    shareQuiz,
    pullSyncedQuiz,
    detachSyncedQuiz,
    attachSyncLinkage,
    detachSyncLinkage,
    isDriveConnected,
  } = useQuiz(user?.uid);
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
  const {
    sources: bankSources,
    loading: bankSourcesLoading,
    loadBankContent,
    loadBankContentsForQuiz,
  } = useBankSources(user?.uid, { districtLibrary: districtLibraryOn });
  const {
    banks,
    loading: banksLoading,
    saveBank,
    loadBankData,
    deleteBank,
    duplicateBank,
    reorderBanks,
    moveBankToLibraryFolder,
    shareBankWithPlc,
    unshareBankFromPlc,
    appendQuestionsToBank,
  } = useQuestionBanks(user?.uid);
  const sharedBankSources = useMemo(
    () => bankSources.filter((s) => s.kind === 'plc'),
    [bankSources]
  );
  const districtBankSources = useMemo(
    () => bankSources.filter((s) => s.kind === 'district'),
    [bankSources]
  );
  const removeDistrictSource = useCallback(
    async (source: BankSource) => {
      if (!user?.uid) return;
      await removeDistrictBank(user.uid, source.bankId);
    },
    [user]
  );
  const bankApi = useMemo(
    () => ({
      sources: bankSources,
      loadBankContent,
      appendQuestionsToBank,
      removeDistrictSource,
    }),
    [bankSources, loadBankContent, appendQuestionsToBank, removeDistrictSource]
  );
  const bankAiAllowed = canAccessFeature('question-bank-ai') && canUseQuizAi;
  const {
    folders: bankFolders,
    moveItem: moveBankItem,
    createFolder: createBankFolder,
  } = useFolders(user?.uid, 'question_bank');
  const [editingBank, setEditingBank] = useState<QuestionBankData | null>(null);
  const [reopenPickFor, setReopenPickFor] = useState<string | null>(null);
  const [bankImportOpen, setBankImportOpen] = useState(false);
  const pendingHandoff = useImportHandoff(widget.id);
  const [bankCartridge, setBankCartridge] = useState<File | null>(null);
  const [quizCartridge, setQuizCartridge] = useState<File | null>(null);
  const savedCartridgeQuizzes = useRef(new Map<string, string>());
  const schoologyInbox = useSchoologyInbox(user?.uid, canImportFromSchoology);
  const [schoologyReviewOpen, setSchoologyReviewOpen] = useState(false);
  const takesSchoologyReview =
    canImportFromSchoology &&
    variant === 'quiz' &&
    !local &&
    !!activeDashboard?.widgets.some((w) => w.id === widget.id);
  useEffect(() => {
    if (!takesSchoologyReview) return;
    const open = () => {
      if (claimSchoologyReview()) setSchoologyReviewOpen(true);
    };

    open();
    return subscribeSchoologyReview(open);
  }, [takesSchoologyReview]);
  const [editingBankMeta, setEditingBankMeta] =
    useState<QuestionBankMetadata | null>(null);
  const [shareBankTarget, setShareBankTarget] =
    useState<QuestionBankMetadata | null>(null);

  const {
    session: liveSession,
    loading: liveSessionLoading,
    responses,
    responsesLoaded: liveResponsesLoaded,
    advanceQuestion,
    endQuizSession,
    removeStudent,
    unlockStudentAttempt,
    reopenStudentAttempt,
    submitForStudent,
    unlockResultsForStudent,
    clearHandForStudent,
    allowAnyBrowserForStudent,
    revealAnswer,
    hideAnswer,
  } = useQuizSessionTeacher(config.activeAssignmentId);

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
    reopenForStudents,
    deleteAssignment,
    updateAssignmentSettings,
    setAssignmentRosters,
    setAssignmentExportUrl,
    setAssignmentTargetSkippedCount,
    setAssignmentExportedResponseIds,
    shareAssignment,
    publishAssignmentScores,
    unpublishAssignmentScores,
    countPendingPaperTranscripts,
    publishResultsForStudents,
    hideResultsForStudents,
    clearResultsOverride,
    previewSyncRemovals,
    syncAssignmentToLatest,
    shareAssignmentWithPlc,
    stopSharingAssignmentWithPlc,
  } = useQuizAssignments(user?.uid);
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

  const saveVersionImport = useCallback(
    async (ready: VersionImportBuild) => {
      if (ready.rubrics.length > 0) {
        const uid = user?.uid;
        if (!uid) throw new Error('Not authenticated');
        for (const rubric of ready.rubrics) await saveRubricDoc(uid, rubric);
      }
      const folderId = await createQuizFolder(ready.folderTitle, null);
      if (ready.bank) {
        await saveBank(ready.bank);
        await moveBankToLibraryFolder(ready.bank.id, folderId);
      }
      for (const { quiz, shuffle } of ready.quizzes) {
        const meta = await saveQuiz(
          quiz,
          undefined,
          shuffle ? SHUFFLED_BEHAVIOR : undefined
        );
        await moveQuizItem(meta.id, folderId);
      }
    },
    [
      user?.uid,
      createQuizFolder,
      saveBank,
      moveBankToLibraryFolder,
      saveQuiz,
      moveQuizItem,
    ]
  );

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
  const isDistrictCopy = useCallback(
    (q: QuizMetadata) =>
      isDistrictLinkedCopy(q) ||
      !!(q.sync && syncedGroups.get(q.sync.groupId)?.districtItemId),
    [syncedGroups]
  );
  const districtViewer = useMemo(
    () =>
      user?.email
        ? {
            email: user.email,
            buildings: selectedBuildings,
            grades: gradesTaught ?? [],
          }
        : null,
    [user, selectedBuildings, gradesTaught]
  );
  const { items: districtItems } = useDistrictLibraryForTeacher(
    districtViewer,
    districtLibraryOn && variant === 'quiz'
  );
  const districtFoldersOn = districtLibraryOn && variant === 'quiz';
  const districtFolders = useDistrictFolders(districtFoldersOn);
  const districtItemFolderIds = useMemo(
    () => new Map(districtItems.map((i) => [i.id, i.folderId ?? null])),
    [districtItems]
  );
  const districtBankItemIds = useMemo(
    () =>
      new Set(
        bankSources.filter((s) => s.kind === 'district').map((s) => s.bankId)
      ),
    [bankSources]
  );
  const [districtLibraryOpen, setDistrictLibraryOpen] = useState(false);

  const kindAssignments = useMemo(
    () => assignments.filter((a) => getAssignmentWidgetKind(a) === variant),
    [assignments, variant]
  );

  const [sharePlcResultsTarget, setSharePlcResultsTarget] =
    useState<QuizAssignment | null>(null);
  const [editingAssignment, setEditingAssignment] =
    useState<QuizAssignment | null>(null);
  const [inlineSettingsRev, setInlineSettingsRev] = useState(0);
  const [publishingAssignment, setPublishingAssignment] =
    useState<QuizAssignment | null>(null);
  const [publishInProgressFor, setPublishInProgressFor] =
    useState<QuizAssignment | null>(null);
  const [publishEndsAssignment, setPublishEndsAssignment] = useState(false);
  const [bulkPublishing, setBulkPublishing] = useState<QuizAssignment[] | null>(
    null
  );
  const bulkPublish = useBulkPublishRequest(setBulkPublishing);
  const requestPublishScores = (a: QuizAssignment) => {
    setPublishEndsAssignment(false);
    if (a.status === 'inactive') setPublishingAssignment(a);
    else setPublishInProgressFor(a);
  };
  const publishWrittenReturn = useMemo(() => {
    if (publishingAssignment)
      return publishingAssignment.hasPaperWritten
        ? {
            initialMode: publishingAssignment.writtenReturnMode,
            loadPendingCount: () =>
              countPendingPaperTranscripts(publishingAssignment.id),
          }
        : undefined;
    const paper = (bulkPublishing ?? []).filter((a) => a.hasPaperWritten);
    return paper.length > 0
      ? {
          initialMode: paper.every(
            (a) => a.writtenReturnMode === paper[0].writtenReturnMode
          )
            ? paper[0].writtenReturnMode
            : undefined,
          loadPendingCount: async () =>
            (
              await Promise.all(
                paper.map((a) => countPendingPaperTranscripts(a.id))
              )
            ).reduce((x, y) => x + y, 0),
        }
      : undefined;
  }, [publishingAssignment, bulkPublishing, countPendingPaperTranscripts]);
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
  const bankDelete = useLibraryDelete<QuestionBankMetadata>({
    noun: LIBRARY_ITEM_NOUNS.bank,
    titleOf: (meta) => meta.title,
    detail: (metas) =>
      metas.length === 1
        ? 'Quizzes that draw from it will stop resolving.'
        : 'Quizzes that draw from them will stop resolving.',
    remove: (meta) => deleteBank(meta),
    addToast,
  });
  const bankDuplicate = useLibraryDuplicate({
    duplicate: duplicateBank,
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

  const syncedReplicas = useMemo(
    () => quizzes.filter((q) => !!q.sync),
    [quizzes]
  );
  const { conflicts: syncConflicts, resolveConflict: resolveSyncConflict } =
    usePlcAutoPullSync<QuizMetadata>({
      replicas: syncedReplicas,
      canonicalGroups: syncedGroups,
      dirtyReplicaId: editingMeta?.id ?? null,
      suspendedReplicaId: savingQuizId,
      enabled: isDriveConnected,
      pull: pullSyncedQuiz,
      acknowledgeVersion: (replica, canonicalVersion) => {
        if (!replica.sync) return Promise.resolve();
        return attachSyncLinkage(replica.id, {
          groupId: replica.sync.groupId,
          lastSyncedVersion: canonicalVersion,
        });
      },
      onAutoPulled: (replica) =>
        addToast(
          isDistrictCopy(replica)
            ? `"${replica.title}" updated with the district's latest corrections.`
            : `"${replica.title}" updated to your teammate's latest version.`,
          'info'
        ),
      onAutoPullError: (replica) =>
        addToast(
          `Couldn't pull the latest version of "${replica.title}". We'll retry on the next update.`,
          'error'
        ),
      onConflictPulled: (replica) =>
        addToast(
          `Pulled your teammate's version of "${replica.title}". Your unsaved edits were discarded.`,
          'info'
        ),
      onConflictKept: (replica) =>
        addToast(
          `Kept your edits to "${replica.title}". Save to publish them to your team.`,
          'info'
        ),
      onError: (replica, err) =>
        addToast(
          err instanceof Error
            ? err.message
            : `Couldn't resolve the sync conflict for "${replica.title}". Try again.`,
          'error'
        ),
    });

  const {
    shareWithPlcTitle,
    clearShareWithPlcTargets,
    folderPlcShare,
    handleStopSharingPlc,
    onShareWithPlc,
    onBulkShareWithPlc,
    onConfirmShareWithPlc,
    onConfirmSharePlcResults,
  } = useQuizPlcShare({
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
  });

  const setView = useCallback(
    (view: QuizConfig['view']) => {
      updateWidget(widget.id, { config: { ...config, view } });
    },
    [updateWidget, widget.id, config]
  );

  const {
    loadedQuizData,
    setLoadedQuizData,
    loadedQuizFileId,
    setLoadedQuizFileId,
    loadingQuizData,
    dataError,
    previewBankSource,
    loadQuiz,
    withSampleBankDraw,
    freezeForAssign,
    loadAnswerKeyQuiz,
    loadAnswerKeyQuizQuietly,
    loadQuizQuietly,
    loadKeyQuizFor,
  } = useQuizLoader({
    quizzes,
    loadQuizData,
    saveDriveSnapshot,
    loadBankContent,
    loadBankContentsForQuiz,
    setView,
    addToast,
  });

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
  const {
    paperGroupReprint,
    setPaperGroupReprint,
    printedQueue,
    setPrintedQueue,
    paperReprint,
    setPaperReprint,
    queuePrintedGroups,
    printStudentCopy,
    printPaperCopies,
    printModifiedCopies,
    printedQueueGroup,
  } = paperPrint;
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
  const {
    paperPrintQuiz,
    paperPrintMeta,
    paperPrintResolved,
    paperImport,
    setPaperImport,
    paperAssignPlc,
    looseStackQuizIds,
  } = paperAssign;

  const reviewLaunch = useReviewLaunch({
    config,
    rosters,
    loadQuiz: loadQuizQuietly,
    loadBankContentsForQuiz,
    saveDriveSnapshot,
    createAssignment,
    addToast,
    onLaunched: ({
      assignmentId,
      code,
      meta,
      rosterIds,
      resolvedDriveFileId,
    }) => {
      void (async () => {
        const data = await loadAnswerKeyQuiz(
          meta,
          resolvedDriveFileId ? { resolvedDriveFileId } : undefined
        );
        if (!data) return;
        const nextMap = { ...(config.lastRosterIdsByQuizId ?? {}) };
        if (rosterIds.length > 0) nextMap[meta.id] = rosterIds;
        else delete nextMap[meta.id];
        updateWidget(
          widget.id,
          {
            config: {
              ...config,
              view: 'monitor',
              selectedQuizId: meta.id,
              selectedQuizTitle: meta.title,
              activeAssignmentId: assignmentId,
              activeLiveSessionCode: code,
              lastRosterIdsByQuizId: nextMap,
            },
          },
          { pickItem: true }
        );
      })();
    },
  });

  const applyChooseCounts = useCallback(
    async (
      changes: ReadonlyMap<string, number | undefined>,
      after: QuizData,
      meta: QuizMetadata
    ): Promise<void> => {
      const run = async (ask: boolean): Promise<void> => {
        try {
          const mine = assignments.filter((a) => a.quizId === meta.id);
          const needs = await Promise.all(
            mine.map((a) => sessionNeedsCounts(a.id, changes))
          );
          const targets = mine.filter((_, i) => needs[i]);
          if (targets.length === 0) return;
          if (ask) {
            const ok = await showConfirm(
              targets.length === 1
                ? 'This quiz has 1 assignment. Use the new answer count there too? Scores update to match.'
                : `This quiz has ${targets.length} assignments. Use the new answer count there too? Scores update to match.`,
              { title: 'Update assignments', confirmLabel: 'Update' }
            );
            if (!ok) return;
          }
          for (const a of targets) {
            const frozenId = assignmentFrozenFileId(a);
            const quiz =
              !frozenId || frozenId === meta.driveFileId
                ? after
                : await withCurrentAnswerKeys(
                    await loadQuizData(frozenId),
                    meta.driveFileId,
                    { loadQuizData, loadBankContentsForQuiz },
                    keyFixOptionsFor(a)
                  );
            await applySectionCounts({ sessionId: a.id, changes, quiz });
          }
          addToast(
            targets.length === 1
              ? 'Assignment updated.'
              : `${targets.length} assignments updated.`,
            'success'
          );
        } catch (err) {
          logError('QuizWidget.applySectionCounts', err, { quizId: meta.id });
          addToast('Could not update the assignments.', 'error', {
            label: 'Retry',
            onClick: () => void run(false),
          });
        }
      };
      await run(true);
    },
    [assignments, showConfirm, loadQuizData, loadBankContentsForQuiz, addToast]
  );

  const offerChooseCountUpdate = useCallback(
    async (
      before: QuizData | null,
      after: QuizData,
      meta: QuizMetadata
    ): Promise<void> => {
      const changes = chooseCountChanges(before, after);
      if (changes.size === 0) return;
      await applyChooseCounts(changes, after, meta);
    },
    [applyChooseCounts]
  );

  const handleMergeQuizzes = useCallback(
    async (metas: QuizMetadata[]): Promise<boolean> => {
      if (metas.length < 2) return false;
      let sources: QuizData[];
      try {
        sources = await Promise.all(
          metas.map((m) => loadQuizData(m.driveFileId))
        );
      } catch (err) {
        logError('QuizWidget.mergeQuizzes.load', err, {
          quizIds: metas.map((m) => m.id).join(','),
        });
        addToast(
          err instanceof Error
            ? err.message
            : 'Failed to load the selected quizzes for merging.',
          'error'
        );
        return false;
      }

      let questions: QuizQuestion[] = sources.flatMap((s) => s.questions);
      const seen = new Set<string>();
      const deduped: QuizQuestion[] = [];
      for (const q of questions) {
        const key = quizQuestionDedupeKey(q);
        if (!seen.has(key)) {
          seen.add(key);
          deduped.push(q);
        }
      }
      const dupCount = questions.length - deduped.length;
      if (dupCount > 0) {
        const removeDupes = await showConfirm(
          `${dupCount} duplicate question${dupCount === 1 ? '' : 's'} found across the selected quizzes. Remove ${dupCount === 1 ? 'it' : 'them'} from the merged quiz, or keep every copy?`,
          {
            title: 'Merge Quizzes',
            variant: 'warning',
            confirmLabel: 'Remove Duplicates',
            cancelLabel: 'Keep All',
          }
        );
        if (removeDupes) questions = deduped;
      }

      const now = Date.now();
      const merged: QuizData = {
        id: crypto.randomUUID(),
        title: metas
          .map((m) => m.title || 'Untitled')
          .join(' + ')
          .slice(0, 120),
        questions: questions.map((q) => ({ ...q, id: crypto.randomUUID() })),
        createdAt: now,
        updatedAt: now,
      };
      try {
        const meta = await saveQuiz(merged);
        addToast(
          `Merged ${metas.length} quizzes into "${meta.title}".`,
          'success'
        );
        setEditingQuiz(merged);
        setEditingMeta(meta);
        return true;
      } catch (err) {
        logError('QuizWidget.mergeQuizzes.save', err, {
          quizIds: metas.map((m) => m.id).join(','),
        });
        addToast(err instanceof Error ? err.message : 'Merge failed.', 'error');
        return false;
      }
    },
    [
      loadQuizData,
      saveQuiz,
      showConfirm,
      addToast,
      setEditingQuiz,
      setEditingMeta,
    ]
  );

  React.useEffect(() => {
    return () => {
      clearPendingAssignmentSetup();
      clearPendingAssignmentEdit();
    };
  }, [clearPendingAssignmentSetup, clearPendingAssignmentEdit]);

  React.useEffect(() => {
    if (!pendingAssignmentEditId) return;
    const target = assignments.find((a) => a.id === pendingAssignmentEditId);
    if (!target) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- opens the editor for an assignment requested from outside the widget
    setEditingAssignment(target);
    clearPendingAssignmentEdit();
  }, [pendingAssignmentEditId, assignments, clearPendingAssignmentEdit]);

  const openQuizEditor = useCallback(
    async (meta: QuizMetadata) => {
      const data = await loadQuiz(meta);
      if (data && isDistrictCopy(meta)) {
        setLoadedQuizFileId(null);
        setLoadedQuizData(await withSampleBankDraw(data));
        setView('preview');
        return;
      }
      if (data) {
        setEditingQuiz(data);
        setEditingMeta(meta);
        claudeReview.markReviewed(meta);
      }
    },
    [
      loadQuiz,
      isDistrictCopy,
      withSampleBankDraw,
      setLoadedQuizFileId,
      setLoadedQuizData,
      setView,
      claudeReview,
    ]
  );

  React.useEffect(() => {
    if (!pendingQuizReveal) return;
    if (
      pendingQuizReveal.widgetId === null
        ? isReview
        : pendingQuizReveal.widgetId !== widget.id
    )
      return;
    if (quizzesLoading || assignmentsLoading) return;
    clearPendingQuizReveal();
    const meta = quizzes.find(
      (q) => q.sync?.groupId === pendingQuizReveal.syncGroupId
    );
    const live =
      meta && pendingQuizReveal.target === 'monitor'
        ? kindAssignments.filter(
            (a) => a.quizId === meta.id && a.status === 'active'
          )
        : [];
    if (meta && live.length === 1) {
      const a = live[0];
      void loadAnswerKeyQuiz(meta, a).then((data) => {
        if (!data) return;
        updateWidget(
          widget.id,
          {
            config: {
              ...config,
              view: 'monitor',
              selectedQuizId: a.quizId,
              selectedQuizTitle: a.quizTitle,
              activeAssignmentId: a.id,
              activeLiveSessionCode: a.code,
              periodName: a.periodName ?? '',
              periodNames: a.periodNames ?? [],
              teacherName: a.teacherName ?? '',
              plcMode: !!a.plc,
              plcSheetUrl: a.plc?.sheetUrl ?? '',
            },
          },
          { pickItem: true }
        );
      });
      return;
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the quiz from Drive first; state is set after the await
    if (meta && live.length === 0) void openQuizEditor(meta);
    updateWidget(widget.id, {
      config: {
        ...config,
        view: 'manager',
        managerTab: live.length > 1 ? 'active' : 'library',
      },
    });
  }, [
    pendingQuizReveal,
    isReview,
    widget.id,
    quizzesLoading,
    assignmentsLoading,
    clearPendingQuizReveal,
    quizzes,
    kindAssignments,
    loadAnswerKeyQuiz,
    openQuizEditor,
    updateWidget,
    config,
  ]);

  usePendingQuizPreview({
    widgetId: widget.id,
    pendingId: config.pendingPreviewQuizId,
    ...{ quizzesLoading, quizzes, loadQuiz },
    showQuiz: async (data) => {
      setLoadedQuizFileId(null);
      setLoadedQuizData(await withSampleBankDraw(data));
    },
  });

  React.useEffect(() => {
    if (
      !loadedQuizData &&
      !loadingQuizData &&
      !assignmentsLoading &&
      quizzes.length > 0 &&
      liveSession &&
      liveSession.status !== 'ended'
    ) {
      const meta = quizzes.find((q) => q.id === liveSession.quizId);
      const assignment = assignments.find(
        (a) => a.id === liveSession.assignmentId
      );
      if (meta && assignment?.resolvedDriveFileId && bankSourcesLoading) return;
      if (meta) {
        void loadAnswerKeyQuiz(meta, assignment);
      } else if (quizzesLoading === false) {
        console.warn('Active session found for deleted quiz. Auto-ending.');
        void endQuizSession();
        setView('manager');
      }
    }
  }, [
    liveSession,
    loadedQuizData,
    loadingQuizData,
    assignmentsLoading,
    quizzes,
    assignments,
    bankSourcesLoading,
    loadAnswerKeyQuiz,
    quizzesLoading,
    endQuizSession,
    setView,
  ]);

  const liveSessionMeta = quizzes.find((q) => q.id === liveSession?.quizId);
  const liveSessionAssignment = assignments.find(
    (a) => a.id === liveSession?.assignmentId
  );
  const liveQuizData = useLiveSessionQuiz(
    loadedQuizData,
    loadedQuizFileId,
    liveSession,
    liveSession
      ? (assignmentFrozenFileId(liveSessionAssignment) ??
          liveSessionMeta?.driveFileId)
      : undefined,
    () =>
      liveSessionMeta && liveSessionAssignment
        ? loadAnswerKeyQuizQuietly(liveSessionMeta, liveSessionAssignment)
        : Promise.resolve(null)
  );

  const reopenWithCurrentKey = useReopenWithCurrentKey(
    reopenStudentAttempt,
    liveSession,
    user?.uid,
    () =>
      liveSessionMeta && liveSessionAssignment
        ? loadAnswerKeyQuizQuietly(liveSessionMeta, liveSessionAssignment)
        : Promise.resolve(liveQuizData)
  );

  const syncedAssignment = config.activeAssignmentId
    ? assignments.find((a) => a.id === config.activeAssignmentId)
    : undefined;
  const syncUid = user?.uid;
  const syncedVisibility = syncedAssignment?.scoreVisibility;
  const syncedPublishedAt = syncedAssignment?.scorePublishedAt;
  const syncedContentAt = quizzes.find(
    (q) => q.id === syncedAssignment?.quizId
  )?.updatedAt;
  const publishedSyncVersion = useMemo(
    () => ({
      visibility: syncedVisibility,
      publishedAt: syncedPublishedAt,
      contentAt: syncedContentAt,
    }),
    [syncedVisibility, syncedPublishedAt, syncedContentAt]
  );
  usePublishedScoreSync({
    assignmentId:
      syncUid &&
      !editingQuiz &&
      syncedAssignment?.scoreVisibility &&
      syncedAssignment.scoreVisibility !== 'none'
        ? syncedAssignment.id
        : undefined,
    responses,
    loadSource: async () => {
      if (!syncUid || !syncedAssignment) return null;
      const quizData = await loadKeyQuizFor(syncedAssignment);
      if (!quizData) return null;
      await refreshScoreOnSubmitKey(
        syncUid,
        syncedAssignment.id,
        quizData
      ).catch((err: unknown) =>
        logError('QuizWidget.publishedSync.key', err, {
          assignmentId: syncedAssignment.id,
        })
      );
      return quizPublishedSource(syncUid, syncedAssignment.id, quizData);
    },
    version: publishedSyncVersion,
  });

  const syncPublishedAssignmentsOf = (quizId: string) => {
    const uid = user?.uid;
    if (!uid) return;
    const published = assignments.filter(
      (a) =>
        a.quizId === quizId &&
        !!a.scoreVisibility &&
        a.scoreVisibility !== 'none'
    );
    void (async () => {
      for (const a of published) {
        try {
          const quizData = await loadKeyQuizFor(a);
          if (quizData)
            await syncPublishedQuizScores({
              userId: uid,
              assignmentId: a.id,
              quizData,
            });
        } catch (err) {
          logError('QuizWidget.syncPublishedAfterEdit', err, {
            assignmentId: a.id,
          });
        }
      }
    })();
  };

  const liveAssessmentOnly =
    !!liveSession && getAssignmentWidgetKind(liveSession) === 'quiz';
  const connectionsOn = useConnectionsEnabled();
  const scoreboardFollow =
    isReview && connectionsOn && activeDashboard
      ? followingScoreboard(
          activeDashboard.connections,
          activeDashboard.widgets,
          widget.id
        )
      : undefined;
  const connectedScoreboardId = scoreboardFollow?.scoreboard.id;
  const hasConnectionTabHere =
    isReview &&
    connectionsOn &&
    !!activeDashboard &&
    hasConnectionTab(
      activeDashboard.connections,
      activeDashboard.widgets,
      widget.id
    );
  const takenScoreboardIds = new Set<string>();
  if (connectionsOn && activeDashboard) {
    for (const w of activeDashboard.widgets) {
      if (w.type !== 'scoreboard') continue;
      const leader = followLeaderId(
        activeDashboard.connections,
        activeDashboard.widgets,
        w.id,
        'teams'
      );
      if (leader && leader !== widget.id) takenScoreboardIds.add(w.id);
    }
  }
  const liveScoreboardLink = scoreboardFollow
    ? {
        name: titleOf(scoreboardFollow.scoreboard),
        onEdit: () => {
          if (!activeDashboard) return;
          openConnectionEditor(
            activeDashboard.id,
            scoreboardFollow.connection,
            activeDashboard.connections ?? []
          );
        },
      }
    : undefined;

  const scoreboardSyncOn =
    !quizDropsScoreboard &&
    ((config.liveScoreboardEnabled ?? false) ||
      (!!connectedScoreboardId &&
        !!liveSession &&
        liveSession.status !== 'ended')) &&
    !liveAssessmentOnly;

  const configRef = useRef(config);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in effects
  configRef.current = config;
  const widgetsRef = useRef(activeDashboard?.widgets);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in effects
  widgetsRef.current = activeDashboard?.widgets;

  const liveClassIds =
    liveSession?.classIds && liveSession.classIds.length > 0
      ? liveSession.classIds
      : liveSession?.classId
        ? [liveSession.classId]
        : [];
  const { byStudentUid } = useAssignmentPseudonymsMulti(
    liveSession?.id ?? null,
    liveClassIds,
    orgId
  );
  const liveAssignment = config.activeAssignmentId
    ? assignments.find((a) => a.id === config.activeAssignmentId)
    : undefined;

  const handleUpdateQuizConfig = useCallback(
    (updates: Partial<QuizConfig>) => {
      updateWidget(widget.id, {
        config: { ...configRef.current, ...updates },
      });
    },
    [updateWidget, widget.id]
  );

  useLiveScoreboardSync({
    enabled: scoreboardSyncOn,
    widgetId: widget.id,
    config,
    widgets: activeDashboard?.widgets,
    responses,
    liveQuizData,
    liveSession,
    rosters,
    connectedScoreboardId,
    connectionsOn,
    takenScoreboardIds,
    byStudentUid,
    fibGrading: fibGradingFromAssignment(liveAssignment),
    updateWidget,
    addWidget,
  });

  useEffect(() => {
    if (!config.liveScoreboardEnabled && !connectedScoreboardId) return;
    const quizStopsSync = quizDropsScoreboard;
    if (!quizStopsSync && !liveSession) return;
    const isEnded = quizStopsSync || liveSession?.status === 'ended';
    const isPaused = liveSession?.status === 'paused';
    if (!isEnded && !isPaused) return;

    const scoreboardId =
      connectedScoreboardId ?? configRef.current.liveScoreboardWidgetId;
    if (scoreboardId) {
      const widgets = widgetsRef.current;
      const scoreboard = widgets?.find((w) => w.id === scoreboardId);
      if (
        scoreboard &&
        (scoreboard.config as ScoreboardConfig).liveQuizWidgetId === widget.id
      ) {
        updateWidget(
          scoreboardId,
          { config: { ...scoreboard.config, liveQuizWidgetId: undefined } },
          { skipHistory: quizStopsSync }
        );
      }
    }
    if (quizStopsSync) {
      updateWidget(
        widget.id,
        { config: { ...configRef.current, liveScoreboardEnabled: false } },
        { skipHistory: true }
      );
    } else if (isEnded && config.liveScoreboardEnabled) {
      handleUpdateQuizConfig({ liveScoreboardEnabled: false });
    }
  }, [
    quizDropsScoreboard,
    liveSession,
    config.liveScoreboardEnabled,
    connectedScoreboardId,
    handleUpdateQuizConfig,
    updateWidget,
    widget.id,
  ]);

  const quizHoldsLiveScoreboard =
    (quizDropsScoreboard ||
      (isReview &&
        connectionsOn &&
        !liveSessionLoading &&
        !scoreboardSyncOn)) &&
    !!activeDashboard?.widgets.some(
      (w) =>
        w.type === 'scoreboard' &&
        (w.config as ScoreboardConfig).liveQuizWidgetId === widget.id
    );
  useEffect(() => {
    if (!quizHoldsLiveScoreboard) return;
    for (const w of widgetsRef.current ?? []) {
      if (
        w.type === 'scoreboard' &&
        (w.config as ScoreboardConfig).liveQuizWidgetId === widget.id
      ) {
        updateWidget(
          w.id,
          { config: { ...w.config, liveQuizWidgetId: undefined } },
          { skipHistory: true }
        );
      }
    }
  }, [quizHoldsLiveScoreboard, updateWidget, widget.id]);

  useEffect(() => {
    if (!liveSession || !liveQuizData) return;
    if (liveSession.status !== 'active') return;

    const shouldReveal =
      (liveSession.showResultToStudent ?? false) ||
      liveSession.questionPhase === 'reviewing';
    if (!shouldReveal) return;

    const questions = liveQuizData.questions;
    const upTo = autoRevealCount(
      liveSession,
      sessionQuestionCount(liveSession, questions)
    );
    for (let i = 0; i < upTo; i++) {
      const q = sessionQuestionAt(liveSession, questions, i);
      if (q && !liveSession.revealedAnswers?.[q.id] && !q.calc) {
        void revealAnswer(q.id, revealValueFor(q));
      }
    }
  }, [
    liveSession?.currentQuestionIndex,
    liveSession?.status,
    liveSession?.showResultToStudent,
    liveSession?.questionPhase,
    liveSession?.revealedAnswers,
    liveQuizData,
    revealAnswer,
    liveSession,
  ]);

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
  const { publishTargets, closePublish, onConfirmPublish, onUnpublishScores } =
    useQuizPublish({
      user,
      quizzes,
      addToast,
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
    loadQuiz,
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
  const { openArchiveMonitor, openArchiveResults, deleteQuizAssignment } =
    archiveActions;

  const syncActions = useQuizSyncActions({
    quizzes,
    isDistrictCopy,
    addToast,
    showConfirm,
    pullSyncedQuiz,
    detachSyncedQuiz,
    previewSyncRemovals,
    syncAssignmentToLatest,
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

  if (!user) {
    return (
      <ScaledEmptyState
        icon={LogIn}
        title="Sign in required"
        subtitle="Sign in with Google to use the Quiz widget."
      />
    );
  }

  if (!isDriveConnected && !googleAccessToken) {
    if (viewAsDrive) return <ViewAsDriveEmptyState status={viewAsDrive} />;
    return (
      <ScaledEmptyState
        icon={AlertTriangle}
        title="Drive access needed"
        subtitle="Sign out and back in to allow Google Drive access."
      />
    );
  }

  if (loadingQuizData) {
    return (
      <div
        className="flex flex-col items-center justify-center h-full text-slate-400"
        style={{ gap: 'min(12px, 3cqmin)' }}
      >
        <Spinner
          size="ml"
          style={{ width: 'min(32px, 8cqmin)', height: 'min(32px, 8cqmin)' }}
        />
        <span
          style={{
            fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Loading quiz…
        </span>
      </div>
    );
  }

  const view = normalizeQuizView(config.view);
  const importHandoff =
    pendingHandoff &&
    view === 'manager' &&
    !editingQuiz &&
    !editingBank &&
    !bankImportOpen
      ? pendingHandoff
      : null;

  const sharedImportDeps = {
    importFromSheet,
    importFromCSV,
    createQuizTemplate: async (token?: string | null) =>
      createQuizTemplate(token),
    ensureDriveScope: () =>
      ensureGoogleScope('drive.file', { interactive: true }),
    pickSheet,
    canUseAi: canUseQuizAi,
    aiTimeLimits: isReview,
  };

  if (schoologyReviewOpen && canImportFromSchoology) {
    return (
      <SchoologyInboxModal
        items={schoologyInbox.items}
        quizzes={{
          existing: quizzes,
          folders: quizFolders,
          createFolder: createQuizFolder,
          load: (existing) => loadQuizData(existing.driveFileId),
          save: async (data, { folderId, replaces, behavior }) => {
            if (replaces) {
              await saveQuiz(data, replaces.driveFileId);
              return;
            }
            let id = savedCartridgeQuizzes.current.get(data.id);
            if (!id) {
              id = (await saveQuiz(data, undefined, behavior)).id;
              savedCartridgeQuizzes.current.set(data.id, id);
            }
            if (folderId) await moveQuizItem(id, folderId);
          },
        }}
        banks={{
          existing: banks,
          folders: bankFolders,
          createFolder: createBankFolder,
          load: (existing) => loadBankData(existing.driveFileId),
          save: async (data, { folderId, replaces }) => {
            const {
              order: _order,
              sections: _sections,
              bankSlots: _bankSlots,
              paperSheetStimuli: _paper,
              ...bank
            } = data;
            await saveBank(
              bank,
              replaces?.driveFileId,
              folderId && !replaces ? { folderId } : undefined
            );
          },
        }}
        loadImages={schoologyInbox.loadImages}
        removeItem={schoologyInbox.remove}
        attachPictures={(quiz, images) =>
          attachImagesToQuiz(quiz, images, stimulusUploader)
        }
        canUploadPictures={!!driveService}
        onClose={(summary) => {
          setSchoologyReviewOpen(false);
          if (summary && summary.saved > 0) {
            addToast(
              `${summary.saved} ${summary.saved === 1 ? 'item' : 'items'} saved from Schoology.`,
              'success'
            );
          }
        }}
      />
    );
  }

  if (bankCartridge) {
    return (
      <CartridgeBankImportModal
        file={bankCartridge}
        onClose={(summary) => {
          setBankCartridge(null);
          if (summary && summary.saved > 0) {
            addToast(
              `${summary.saved} question ${summary.saved === 1 ? 'bank' : 'banks'} imported.`,
              'success'
            );
          }
        }}
        existing={banks}
        folders={bankFolders}
        createFolder={createBankFolder}
        saveItem={async (quiz, folderId) => {
          await saveBank(
            {
              id: crypto.randomUUID(),
              title: quiz.title,
              questions: quiz.questions,
              ...(quiz.stimuli ? { stimuli: quiz.stimuli } : {}),
              createdAt: quiz.createdAt,
              updatedAt: quiz.updatedAt,
            },
            undefined,
            { folderId }
          );
        }}
        attachPictures={(quiz, images) =>
          attachImagesToQuiz(quiz, images, stimulusUploader)
        }
        canUploadPictures={!!driveService}
        fetchRemoteImage={fetchImageThroughServer}
      />
    );
  }

  if (quizCartridge) {
    return (
      <CartridgeBankImportModal
        kind="quiz"
        file={quizCartridge}
        onClose={(summary) => {
          setQuizCartridge(null);
          if (summary && summary.saved > 0) {
            addToast(
              `${summary.saved} ${summary.saved === 1 ? 'quiz' : 'quizzes'} imported.`,
              'success'
            );
            setView('manager');
          }
        }}
        existing={quizzes}
        folders={quizFolders}
        createFolder={createQuizFolder}
        saveItem={async (quiz, folderId) => {
          let id = savedCartridgeQuizzes.current.get(quiz.id);
          if (!id) {
            id = (await saveQuiz(quiz)).id;
            savedCartridgeQuizzes.current.set(quiz.id, id);
          }
          await moveQuizItem(id, folderId);
        }}
        attachPictures={(quiz, images) =>
          attachImagesToQuiz(quiz, images, stimulusUploader)
        }
        canUploadPictures={!!driveService}
        fetchRemoteImage={fetchImageThroughServer}
      />
    );
  }

  if (bankImportOpen || importHandoff?.target === 'questionBank') {
    const closeBankImport = () => {
      if (importHandoff) takeImportHandoff(widget.id);
      setBankImportOpen(false);
    };
    const baseAdapter = createQuizImportAdapter({
      ...sharedImportDeps,
      widgetLabel: 'Question bank',
      saveQuiz: async (data) => {
        await saveBank({
          id: crypto.randomUUID(),
          title: data.title,
          questions: data.questions,
          ...(data.stimuli ? { stimuli: data.stimuli } : {}),
          ...(data.language ? { language: data.language } : {}),
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        });
      },
    });
    const adapter = {
      ...baseAdapter,
      bulkSource: {
        title: 'From Schoology',
        description:
          'Choose a Schoology export (.imscc). Every question bank in it comes in as its own bank.',
        accept: '.imscc',
        guide: (
          <SchoologyExportGuide kind="banks" canSend={canImportFromSchoology} />
        ),
        onFile: (file: File) => {
          closeBankImport();
          setBankCartridge(file);
        },
      },
    };
    return (
      <ImportWizard
        key={importHandoff?.id ?? 'bank-import'}
        isOpen
        onClose={closeBankImport}
        adapter={adapter}
        initialSource={importHandoff?.source}
        onSaved={() => {
          addToast('Question bank saved to Drive!', 'success');
          if (importHandoff) completeImportHandoff(widget.id);
          setBankImportOpen(false);
        }}
      />
    );
  }

  if (view === 'import' || importHandoff?.target === 'quiz') {
    const closeQuizImport = () => {
      if (importHandoff) takeImportHandoff(widget.id);
      else setView('manager');
    };
    const adapter = createQuizImportAdapter({
      ...sharedImportDeps,
      canImportDocuments,
      loadStandardCodes: loadCatalogCodes,
      pickDocument,
      ...(canUseAiReader ? { aiExtract: extractQuizFromDocument } : {}),
      ...(canImportDocuments
        ? {
            plainVersions: canAccessFeature('quiz-import-versions-plain'),
            saveVersionImport,
            ...(canUseAiReader
              ? { aiExtractVersions: extractTestSetFromDocument }
              : {}),
          }
        : {}),
      onDocumentImages: (images) => {
        documentImagesRef.current = images;
      },
      documentImages: () => documentImagesRef.current,
      attachDocumentImages,
      fetchRemoteImage: fetchImageThroughServer,
      saveQuiz: async (data) => {
        await saveQuiz(data);
      },
    });
    const quizAdapter = {
      ...adapter,
      bulkSource: {
        title: 'From Schoology',
        description:
          'Choose a Schoology export (.imscc). Every quiz and test in it comes in as its own quiz.',
        accept: '.imscc',
        guide: (
          <SchoologyExportGuide
            kind="quizzes"
            canSend={canImportFromSchoology}
          />
        ),
        onFile: (file: File) => {
          if (importHandoff) takeImportHandoff(widget.id);
          setQuizCartridge(file);
        },
      },
    };
    return (
      <ImportWizard
        key={importHandoff?.id ?? 'quiz-import'}
        isOpen
        onClose={closeQuizImport}
        adapter={quizAdapter}
        initialSource={importHandoff?.source}
        onSaved={() => {
          addToast('Quiz saved to Drive!', 'success');
          if (importHandoff) completeImportHandoff(widget.id);
          else setView('manager');
        }}
      />
    );
  }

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
      loadedQuizData?.id === liveMeta.id &&
      (!frozenId || frozenId === liveMeta.driveFileId);
    if (!sameAsLive) {
      setLoadedQuizData(null);
      setLoadedQuizFileId(null);
    }
    setView('manager');
  };

  if (view === 'preview' && loadedQuizData) {
    return (
      <QuizPreview
        quiz={loadedQuizData}
        onBack={backToLibrary}
        passageToolsOn={canAccessFeature('quiz-passage-tools')}
        stimulusQuotesOn={canAccessFeature('quiz-stimulus-quotes')}
      />
    );
  }

  const publishInProgressDialog = publishInProgressFor ? (
    <PublishInProgressDialog
      message="The quiz is currently in progress. Publish scores anyway?"
      onCancel={() => setPublishInProgressFor(null)}
      onConfirm={() => {
        setPublishingAssignment(publishInProgressFor);
        setPublishInProgressFor(null);
      }}
      onEndAndPublish={() => {
        setPublishEndsAssignment(true);
        setPublishingAssignment(publishInProgressFor);
        setPublishInProgressFor(null);
      }}
    />
  ) : null;

  const submitResults = sharedSubmitResults(publishTargets);
  const publishScoresModal =
    publishTargets.length > 0 ? (
      <PublishScoresModal
        assignmentTitle={
          publishTargets.length === 1
            ? publishTargets[0].quizTitle
            : `${publishTargets.length} assignments`
        }
        currentVisibility={sharedVisibility(publishTargets)}
        suggestedVisibility={submitResults.level}
        showProtection
        initialProtection={
          submitResults.protection ??
          appSettings?.lastResultsProtection ??
          RESULTS_PROTECTION_DEFAULTS
        }
        writtenReturn={publishWrittenReturn}
        onClose={closePublish}
        onConfirm={onConfirmPublish}
      />
    ) : null;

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

  const renderAssignmentSettings = (
    target: QuizAssignment,
    inline: boolean
  ) => (
    <QuizAssignmentSettingsModal
      assignment={liveTabWarnings(
        assignments.find((a) => a.id === target.id) ?? target
      )}
      rosters={rosters}
      canShareWithPlc={plcs.length > 0}
      onShareResults={() => setSharePlcResultsTarget(target)}
      onStopSharing={() => handleStopSharingPlc(target)}
      inline={inline}
      translation={{
        sourceLanguage: quizzes.find((q) => q.id === target.quizId)?.language,
      }}
      editContext={
        inline &&
        loadedQuizData &&
        liveSession?.id === target.id &&
        (!liveSession.questionsInContent ||
          liveSession.publicQuestions.length > 0)
          ? {
              quizData: loadedQuizData,
              servedLocales: servedLocalesOf(liveSession.publicQuestions),
            }
          : undefined
      }
      loadEditContext={async () => {
        const meta = quizzes.find((q) => q.id === target.quizId);
        const [quizData, servedLocales] = await Promise.all([
          meta ? loadAnswerKeyQuizQuietly(meta, target) : null,
          loadServedLocales(target.id).catch(() => []),
        ]);
        return { quizData, servedLocales };
      }}
      onClose={() => {
        if (inline) setInlineSettingsRev((n) => n + 1);
        else setEditingAssignment(null);
      }}
      onSave={saveAssignmentSettings(target, inline)}
    />
  );
  const sharePlcResultsModal = sharePlcResultsTarget ? (
    <SharePlcResultsModal
      plcs={plcs}
      assignment={{
        id: sharePlcResultsTarget.id,
        quizId: sharePlcResultsTarget.quizId,
        quizTitle: sharePlcResultsTarget.quizTitle,
        syncGroupId: sharePlcResultsTarget.sync?.groupId,
      }}
      onClose={() => setSharePlcResultsTarget(null)}
      onConfirm={(plc, poolSyncGroupId) =>
        onConfirmSharePlcResults(sharePlcResultsTarget, plc, poolSyncGroupId)
      }
    />
  ) : null;
  const printedQueueModal = printedQueue &&
    user?.uid &&
    printedQueue.groups[0] && (
      <PaperPrintModal
        key={`${printedQueue.assignmentId}-${printedQueue.groups[0].pick.number}-${printedQueue.groups[0].pick.single ? printedQueue.groups[0].pick.students[0]?.studentId : ''}${printedQueue.groups[0].pick.blank ? '-blank' : ''}`}
        quiz={printedQueue.groups[0].quiz}
        group={printedQueueGroup(printedQueue.groups[0])}
        {...(printedQueue.groups[0].resolved
          ? { resolved: printedQueue.groups[0].resolved }
          : {})}
        rosters={rosters}
        {...(printedQueue.groups[0].pickable
          ? {
              onPrintModified: (students: PaperCopyStudent[]) =>
                void printModifiedCopies(
                  printedQueue.assignmentId,
                  students
                ).catch((err: unknown) =>
                  addToast(
                    err instanceof Error
                      ? err.message
                      : 'Could not print these copies.',
                    'error'
                  )
                ),
            }
          : {})}
        onSaveBatch={paperPrint.savePrintedBatch}
        onClose={() => {
          setPrintedQueue((prev) =>
            prev && prev.groups.length > 1
              ? { ...prev, groups: prev.groups.slice(1) }
              : null
          );
          if (printedQueue.groups.length === 1 && printedQueue.then)
            setPaperGroupReprint(printedQueue.then);
        }}
        onError={(message) => addToast(message, 'error')}
      />
    );
  const assignmentSettingsModal = editingAssignment
    ? renderAssignmentSettings(editingAssignment, false)
    : null;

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
  const pageMenu = (a: QuizAssignment): LibraryMenuAction[] => {
    const published = !!a.scoreVisibility && a.scoreVisibility !== 'none';
    const items: LibraryMenuAction[] = [
      {
        id: 'settings',
        label: 'Settings',
        icon: SettingsIcon,
        onClick: () => setEditingAssignment(a),
      },
      {
        id: 'share',
        label: 'Share',
        icon: Share2,
        onClick: () => void linkShare.onArchiveShare(a),
      },
      {
        id: 'publish-scores',
        label: published ? 'Publish settings' : 'Publish scores',
        icon: Send,
        onClick: () => requestPublishScores(a),
      },
    ];
    if (published)
      items.push({
        id: 'unpublish-scores',
        label: 'Unpublish scores',
        icon: EyeOff,
        onClick: async () => {
          const ok = await showConfirm(
            'Students will no longer be able to see their scores or responses. You can republish anytime.',
            {
              title: 'Unpublish scores',
              variant: 'danger',
              confirmLabel: 'Unpublish',
            }
          );
          if (ok) await onUnpublishScores(a);
        },
      });
    if (a.plc)
      items.push({
        id: 'stop-sharing-plc',
        label: `Stop sharing with ${a.plc.name}`,
        icon: Users2,
        onClick: () => void handleStopSharingPlc(a),
      });
    else if (plcs.length > 0)
      items.push({
        id: 'share-plc-results',
        label: 'Share results with PLC',
        icon: Users2,
        onClick: () => setSharePlcResultsTarget(a),
      });
    items.push({
      id: 'delete',
      label: 'Delete',
      icon: Trash2,
      destructive: true,
      onClick: async () => {
        const ok = await showConfirm(
          'Delete this assignment and all responses? This cannot be undone.',
          {
            title: 'Delete Assignment',
            variant: 'danger',
            confirmLabel: 'Delete',
          }
        );
        if (!ok) return;
        if (await deleteQuizAssignment(a)) backToLibrary();
      },
    });
    return items;
  };
  const pageViews = (current: AssignmentPageView) =>
    pageFor ? (
      <AssignmentPageViews
        view={current}
        onView={(next) => {
          if (next === current) return;
          updateWidget(widget.id, {
            config: {
              ...config,
              view: next === 'students' ? 'monitor' : 'results',
              activeLiveSessionCode: pageFor.code,
            },
          });
        }}
        menuActions={pageMenu(pageFor)}
        tourWidgetType="quiz"
      />
    ) : undefined;

  if (view === 'results' && loadedQuizData) {
    const activeAssignmentId = config.activeAssignmentId;
    const activeAssignment = activeAssignmentId
      ? assignments.find((a) => a.id === activeAssignmentId)
      : undefined;
    return (
      <>
        <QuizResults
          key={`${config.activeAssignmentId ?? 'none'}-${resultsEnterToken}`}
          quiz={loadedQuizData}
          onSaveRubric={(rubric) =>
            resultsActions.saveRubric(loadedQuizData, rubric)
          }
          onAttachRubric={
            liveSession && user?.uid === liveSession.teacherUid
              ? (questionId, picked) =>
                  resultsActions.attachRubric(
                    liveSession.id,
                    loadedQuizData,
                    questionId,
                    picked
                  )
              : undefined
          }
          paperSheetsEnabled={paperSheets.enabled}
          responses={responses}
          config={config}
          onBack={backToLibrary}
          pageViews={pageViews('results')}
          {...gradeFlow.results}
          tabWarningsEnabled={liveSession?.tabWarningsEnabled ?? true}
          session={liveSession}
          paperRosterIds={paperRosterIds}
          paperCopyBatchIds={
            printedVersionsOn ? activeAssignment?.paperCopyBatchIds : undefined
          }
          onDeleteResponse={removeStudent}
          onUnlockResultsForStudent={unlockResultsForStudent}
          onReopenStudent={reopenWithCurrentKey}
          onUnlockTabLockedStudent={unlockStudentAttempt}
          onSubmitStudent={submitForStudent}
          onPlcSheetUrlReplaced={resultsActions.onPlcSheetUrlReplaced}
          overridesBySourcedId={activeAssignment?.overridesBySourcedId ?? null}
          localizedFibAnswers={activeAssignment?.localizedFibAnswers ?? null}
          lenientFibLocales={activeAssignment?.lenientFibLocales ?? null}
          overridesByStudentUid={
            activeAssignment?.overridesByStudentUid ?? null
          }
          servedLanguageByStudentUid={
            activeAssignment?.servedLanguageByStudentUid ?? null
          }
          initialExportUrl={activeAssignment?.exportUrl ?? null}
          plcSheetUrl={activeAssignment?.plc?.sheetUrl ?? null}
          onExportUrlSaved={
            activeAssignmentId
              ? (url) => setAssignmentExportUrl(activeAssignmentId, url)
              : undefined
          }
          initialExportedResponseIds={
            activeAssignment?.exportedResponseIds ?? null
          }
          initialExportedAttempts={activeAssignment?.exportedAttempts ?? null}
          onExportedResponseIdsSaved={
            activeAssignmentId
              ? (ids, attempts) =>
                  setAssignmentExportedResponseIds(
                    activeAssignmentId,
                    ids,
                    attempts
                  )
              : undefined
          }
          variant={isReview ? 'review' : 'quiz'}
          studentResultsActions={
            activeAssignmentId && !isReview
              ? {
                  publish: (keys, visibility, expiresAt, protection) =>
                    publishResultsForStudents(
                      activeAssignmentId,
                      loadedQuizData,
                      keys,
                      visibility,
                      expiresAt,
                      protection
                    ),
                  hide: (keys) =>
                    hideResultsForStudents(activeAssignmentId, keys),
                  clear: (keys) =>
                    clearResultsOverride(
                      activeAssignmentId,
                      keys,
                      loadedQuizData
                    ),
                }
              : undefined
          }
          onPublishScores={
            activeAssignment && !isReview
              ? () => requestPublishScores(activeAssignment)
              : undefined
          }
        />
        {publishInProgressDialog}
        {publishScoresModal}
        {pageFor && sharePlcResultsModal}
        {pageFor && assignmentSettingsModal}
      </>
    );
  }

  if (view === 'monitor' && liveSession) {
    const monitorActiveAssignment = config.activeAssignmentId
      ? assignments.find((a) => a.id === config.activeAssignmentId)
      : undefined;
    if (liveSession.mode === 'view-only') {
      return (
        <div
          className="flex flex-col items-center justify-center h-full text-center text-slate-300"
          style={{
            gap: 'min(12px, 3cqmin)',
            padding: 'min(32px, 7cqmin)',
          }}
        >
          <p
            className="font-bold text-white"
            style={{
              fontSize: 'calc(min(14px, 5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            View-only share
          </p>
          <p
            className="text-slate-400 max-w-md"
            style={{
              fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Open counts are in the Shared archive.
          </p>
          <Button
            type="button"
            onClick={() =>
              updateWidget(widget.id, {
                config: {
                  ...config,
                  view: 'manager',
                  managerTab: 'active',
                },
              })
            }
            textCase="sentence"
            size="sm"
            style={{
              marginTop: 'min(8px, 2cqmin)',
              gap: 'min(6px, 1.5cqmin)',
              paddingInline: 'min(12px, 3cqmin)',
              paddingBlock: 'min(8px, 2cqmin)',
              fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Back to library
          </Button>
        </div>
      );
    }

    if (!loadedQuizData) {
      return (
        <div
          className="flex flex-col items-center justify-center h-full text-slate-400"
          style={{ gap: 'min(12px, 3cqmin)' }}
        >
          <Spinner
            size="ml"
            style={{ width: 'min(32px, 8cqmin)', height: 'min(32px, 8cqmin)' }}
          />
          <span
            style={{
              fontSize:
                'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Resuming session…
          </span>
          {/* no-tour-anchor: only shows while a session reloads */}
          <button
            type="button"
            onClick={() =>
              updateWidget(widget.id, {
                config: { ...config, view: 'manager', managerTab: 'active' },
              })
            }
            className="rounded-lg font-bold text-brand-blue-primary hover:bg-brand-blue-lighter transition-colors"
            style={{
              paddingInline: 'min(12px, 3cqmin)',
              paddingBlock: 'min(6px, 1.5cqmin)',
              fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Back to assignments
          </button>
        </div>
      );
    }
    return (
      <>
        <QuizLiveMonitor
          reopenPicker={
            reopenPickFor && reopenPickFor === config.activeAssignmentId
              ? {
                  onClose: () => {
                    setReopenPickFor(null);
                    updateWidget(widget.id, {
                      config: {
                        ...config,
                        view: 'manager',
                        managerTab: 'archive',
                      },
                    });
                  },
                  onDone: () => setReopenPickFor(null),
                  onStart: () => reopenAssignment(reopenPickFor),
                  onAbort: () => deactivateAssignment(reopenPickFor),
                  onConfirm: (uids) =>
                    reopenForStudents(reopenPickFor, {
                      uids,
                      letInUids: uids,
                      rosters,
                    }),
                }
              : null
          }
          widgetId={widget.id}
          session={liveSession}
          responses={responses}
          quizData={loadedQuizData}
          onAdvance={async () => {
            await advanceQuestion();
          }}
          onEnd={async () => {
            const assignmentId = config.activeAssignmentId;
            if (assignmentId) {
              await deactivateAssignment(assignmentId);
            } else {
              await endQuizSession();
            }
            updateWidget(widget.id, {
              config: {
                ...config,
                view: 'manager',
                managerTab: 'archive',
              },
            });
          }}
          onPause={
            config.activeAssignmentId
              ? async () => {
                  const id = config.activeAssignmentId;
                  if (!id) return;
                  await pauseAssignment(id);
                  addToast('Assignment paused.', 'success');
                }
              : undefined
          }
          onResume={
            config.activeAssignmentId
              ? async () => {
                  const id = config.activeAssignmentId;
                  if (!id) return;
                  await resumeAssignment(id);
                  addToast('Assignment resumed.', 'success');
                }
              : undefined
          }
          config={config}
          rosters={rosters}
          assessmentOnly={liveAssessmentOnly}
          hideLiveScoreboard={quizDropsScoreboard}
          liveScoreboardLink={liveScoreboardLink}
          onUpdateConfig={handleUpdateQuizConfig}
          onRemoveStudent={removeStudent}
          onUnlockStudent={unlockStudentAttempt}
          onReopenStudent={reopenWithCurrentKey}
          onSubmitForStudent={submitForStudent}
          onReleasePaperRow={(key) => releasePaperRow(liveSession.id, key)}
          onPrintPaperCopy={
            studentCopyOn &&
            monitorActiveAssignment &&
            getAssignmentWidgetKind(monitorActiveAssignment) === 'quiz'
              ? (seat) =>
                  void printStudentCopy(monitorActiveAssignment, seat).catch(
                    (err: unknown) =>
                      addToast(
                        err instanceof Error
                          ? err.message
                          : 'Could not print this copy.',
                        'error'
                      )
                  )
              : undefined
          }
          onUnlockResultsForStudent={unlockResultsForStudent}
          onClearHand={clearHandForStudent}
          onAllowAnyBrowser={allowAnyBrowserForStudent}
          onRevealAnswer={revealAnswer}
          onHideAnswer={hideAnswer}
          {...gradeFlow.monitor}
          onBack={() => {
            updateWidget(widget.id, {
              config: {
                ...config,
                view: 'manager',
                managerTab: 'active',
              },
            });
          }}
          overridesBySourcedId={
            monitorActiveAssignment?.overridesBySourcedId ?? null
          }
          overridesByStudentUid={
            monitorActiveAssignment?.overridesByStudentUid ?? null
          }
          servedLanguageByStudentUid={
            monitorActiveAssignment?.servedLanguageByStudentUid ?? null
          }
          localizedFibAnswers={
            monitorActiveAssignment?.localizedFibAnswers ?? null
          }
          lenientFibLocales={monitorActiveAssignment?.lenientFibLocales ?? null}
          rosterTargets={monitorActiveAssignment ?? null}
          responsesLoaded={liveResponsesLoaded}
          pageViews={pageViews('students')}
          assignedTab={
            (canAccessFeature('assigned-tab') || !!pageFor) &&
            !isReview &&
            monitorActiveAssignment &&
            getAssignmentWidgetKind(monitorActiveAssignment) === 'quiz'
              ? {
                  assignment: monitorActiveAssignment,
                  lifecycle: assignedTabLifecycle,
                }
              : null
          }
          assignmentSettings={
            monitorActiveAssignment &&
            getAssignmentWidgetKind(monitorActiveAssignment) === 'quiz' ? (
              <React.Fragment key={inlineSettingsRev}>
                {renderAssignmentSettings(monitorActiveAssignment, true)}
              </React.Fragment>
            ) : undefined
          }
        />
        {assignmentSettingsModal}
        {sharePlcResultsModal}
        {printedQueueModal}
        {pageFor && publishInProgressDialog}
        {pageFor && publishScoresModal}
      </>
    );
  }

  return (
    <>
      {studentView && (
        <Suspense fallback={null}>
          <QuizStudentView
            {...('assigned' in studentView
              ? { assigned: studentView.assigned }
              : {
                  quiz: studentView.quiz,
                  behavior: studentView.behavior,
                  timeLimitOn: canAccessFeature(QUIZ_TIME_LIMIT_FEATURE),
                  readAloudOn: canAccessFeature('quiz-read-aloud'),
                  stimulusQuotesOn: canAccessFeature('quiz-stimulus-quotes'),
                  passageToolsOn: canAccessFeature('quiz-passage-tools'),
                })}
            tabAwayTimerOn={canAccessFeature('tab-away-timer')}
            versions={studentView.versions}
            initialVersionId={studentView.initialVersionId}
            levelsOn
            onExit={() => setStudentView(null)}
          />
        </Suspense>
      )}
      {reviewLaunch.modal}
      <QuizManager
        variant={variant}
        clearsConnectionTab={hasConnectionTabHere}
        assignOnOpen={local?.assignOnOpen}
        onAssignOpened={local?.onAssignOpened}
        onStartReview={
          isReview ? (meta) => void reviewLaunch.open(meta) : undefined
        }
        userId={user?.uid}
        widgetId={widget.id}
        periodAccess={assignPeriodCtx}
        defaultTeacherName={user?.displayName ?? undefined}
        assignmentMode={quizAssignmentMode}
        onAddClassesToAssignment={addClassesToAssignment}
        quizzes={quizzes}
        folderDeleteActions={quizDelete.folderDeleteActions}
        bankFolderDeleteActions={bankDelete.folderActions(banks)}
        loading={quizzesLoading}
        error={quizzesError ?? dataError}
        onReorderQuizzes={user?.uid ? handleReorderQuizzes : undefined}
        onError={(message) => addToast(message, 'error')}
        onLoadQuizData={loadQuizQuietly}
        skippedTargetsByAssignmentId={assignSkippedByAssignmentId}
        onNew={() => {
          const now = Date.now();
          setEditingQuiz({
            id: crypto.randomUUID(),
            title: '',
            questions: [],
            createdAt: now,
            updatedAt: now,
          });
          setEditingMeta(null);
        }}
        onImport={() => setView('import')}
        onAssignOnPaper={
          paperSheets.enabled && !isReview && user?.uid
            ? paperAssign.openPrint
            : undefined
        }
        onImportPaperResponses={
          paperSheets.enabled && !isReview && user?.uid
            ? paperAssign.openImport
            : undefined
        }
        onReprintPaperSheets={paperUid ? paperPrint.reprintSheets : undefined}
        onImportLooseStack={
          paperUid ? paperAssign.openLooseStackImport : undefined
        }
        onPrintPaperCopies={
          paperCopiesMenuOn
            ? (assignment) =>
                void printPaperCopies(assignment).catch((err: unknown) =>
                  addToast(
                    err instanceof Error
                      ? err.message
                      : 'Could not print these copies.',
                    'error'
                  )
                )
            : undefined
        }
        hasLooseStack={(quizId) => looseStackQuizIds.has(quizId)}
        writtenOnPaperAvailable={writtenOnPaperOn}
        printedVersionsAvailable={printedVersionsOn}
        onAddAnswerKey={
          canImportDocuments
            ? async (meta) => {
                const data = await loadQuiz(meta);
                if (data) setAnswerKeyFill({ quiz: data, meta });
              }
            : undefined
        }
        onExport={quizExport.onExport}
        onReadPaperQuestions={
          paperSheets.enabled
            ? async (meta) => {
                const data = await loadQuiz(meta);
                if (data) setPaperOcr({ quiz: data, meta });
              }
            : undefined
        }
        onEdit={openQuizEditor}
        onPreview={async (meta) => {
          const data = await loadQuiz(meta);
          if (!data) return;
          setLoadedQuizFileId(null);
          setLoadedQuizData(await withSampleBankDraw(data));
          setView('preview');
        }}
        onStudentView={
          canAccessFeature('quiz-student-view')
            ? async (meta, preview) => {
                const data = await loadQuiz(meta);
                if (data)
                  setStudentView({
                    quiz: await withSampleBankDraw(data),
                    behavior: preview?.behavior ?? getQuizBehavior(meta),
                    ...(preview
                      ? {
                          versions: versionsWithOptionText(
                            preview.versions,
                            data.questions
                          ),
                          initialVersionId: preview.initialVersionId,
                        }
                      : {}),
                  });
              }
            : undefined
        }
        rosters={rosters}
        config={config}
        onAssign={quizAssign.onAssign}
        onResults={archiveActions.openLatestResults}
        onShare={linkShare.onShare}
        onShareWithPlc={onShareWithPlc}
        onBulkShareWithPlc={onBulkShareWithPlc}
        folderPlcShare={folderPlcShare}
        onMergeQuizzes={handleMergeQuizzes}
        onCreateViewOnlyShare={linkShare.onCreateViewOnlyShare}
        onDelete={quizDelete.onDelete}
        onDuplicate={(meta) => void quizDuplicate.duplicate(meta)}
        isDuplicating={quizDuplicate.isDuplicating}
        onBulkDelete={quizDelete.onBulkDelete}
        managerTab={config.managerTab ?? 'library'}
        pageTitle={
          page
            ? config.managerTab === 'banks'
              ? 'Question banks'
              : 'Quizzes'
            : undefined
        }
        classLifecycle={assignedTabLifecycle}
        onTabChange={(tab) => handleUpdateQuizConfig({ managerTab: tab })}
        banks={banks}
        banksLoading={banksLoading}
        sharedBankSources={sharedBankSources}
        districtBankSources={districtBankSources}
        onRemoveDistrictBank={removeDistrictSource}
        onPreviewBank={previewBankSource}
        districtFolders={districtFoldersOn ? districtFolders : null}
        districtItemFolderIds={districtItemFolderIds}
        onMoveDistrictBank={
          user
            ? (source, folderId) =>
                moveDistrictBank(user.uid, source.bankId, folderId)
            : undefined
        }
        onImportBank={() => setBankImportOpen(true)}
        schoologyInboxCount={schoologyInbox.items.length}
        onOpenSchoologyInbox={() => setSchoologyReviewOpen(true)}
        onNewBank={() => {
          const now = Date.now();
          setEditingBankMeta(null);
          setEditingBank({
            id: crypto.randomUUID(),
            title: '',
            questions: [],
            createdAt: now,
            updatedAt: now,
          });
        }}
        onEditBank={async (meta) => {
          try {
            const data = await loadBankData(meta.driveFileId);
            setEditingBank(data);
            setEditingBankMeta(meta);
          } catch (err) {
            addToast(
              err instanceof Error ? err.message : 'Failed to load bank',
              'error'
            );
          }
        }}
        onDuplicateBank={bankDuplicate.duplicate}
        onDeleteBank={bankDelete.deleteOne}
        onBulkDeleteBanks={bankDelete.deleteMany}
        onReorderBanks={user?.uid ? reorderBanks : undefined}
        onMoveBankToLibraryFolder={
          user?.uid ? moveBankToLibraryFolder : undefined
        }
        onShareBankWithPlc={(meta) => setShareBankTarget(meta)}
        onUnshareBankFromPlc={async (meta, plcId) => {
          const plcName = plcs.find((p) => p.id === plcId)?.name ?? 'the PLC';
          try {
            await unshareBankFromPlc(meta, plcId);
            addToast(
              `No longer sharing "${meta.title}" with ${plcName}.`,
              'success'
            );
          } catch (err) {
            addToast(
              err instanceof Error ? err.message : 'Failed to stop sharing',
              'error'
            );
          }
        }}
        assignments={kindAssignments}
        assignmentsLoading={assignmentsLoading}
        activeAssignmentLockedCount={activeAssignmentLockedCount}
        onArchiveCopyUrl={(a) => {
          const url = `${window.location.origin}/quiz?code=${a.code}`;
          if (typeof navigator !== 'undefined' && navigator.clipboard) {
            void navigator.clipboard
              .writeText(url)
              .then(() => addToast('Student link copied!', 'success'))
              .catch(() => addToast(`Student link: ${url}`, 'info'));
          } else {
            addToast(`Student link: ${url}`, 'info');
          }
        }}
        onArchiveMonitor={async (a) => {
          await openArchiveMonitor(a);
        }}
        onArchiveReopenStudents={(a) => {
          void openArchiveMonitor(a).then((ok) => {
            if (ok) setReopenPickFor(a.id);
          });
        }}
        onArchiveStudentView={
          canAccessFeature('quiz-student-view')
            ? async (a) => {
                try {
                  const assigned = await loadAssignedStudentView(a.id);
                  if (assigned)
                    setStudentView({
                      assigned,
                      versions: versionsFromOverrides(
                        a.overridesByStudentUid,
                        languageDisplayLabel
                      ),
                    });
                  else addToast('This assignment could not be found.', 'error');
                } catch (err) {
                  logError('QuizWidget.assignedStudentView', err, {
                    assignmentId: a.id,
                  });
                  addToast('Could not open Student view.', 'error');
                }
              }
            : undefined
        }
        onArchiveStart={archiveActions.startAssignment}
        onArchiveResults={async (a) => {
          await openArchiveResults(a);
        }}
        onArchiveEditSettings={
          isReview
            ? undefined
            : (a) => {
                setEditingAssignment(a);
              }
        }
        onArchiveSharePlcResults={(a) => setSharePlcResultsTarget(a)}
        onArchiveStopSharingPlc={handleStopSharingPlc}
        onArchiveAssignToClassroom={
          canAssignToClassroom
            ? (a) =>
                setAssigningToClassroom({
                  id: a.id,
                  code: a.code,
                  title: a.className ?? a.quizTitle,
                  dueAt: a.dueAt ?? null,
                  dueAtHasTime: a.dueAtHasTime,
                  classlinkClassIds: deriveSessionTargetsFromRosters(
                    rosters.filter((r) => a.rosterIds?.includes(r.id))
                  ).classIds,
                })
            : undefined
        }
        onArchiveShare={linkShare.onArchiveShare}
        onArchivePublishScores={requestPublishScores}
        onArchivePublishMany={bulkPublish.request}
        onArchiveUnpublishScores={onUnpublishScores}
        onArchivePauseResume={archiveActions.pauseOrResume}
        onArchiveDeactivate={archiveActions.deactivate}
        onArchiveReopen={archiveActions.reopen}
        onArchiveDeleteMany={archiveActions.deleteManyAssignments}
        onArchiveDelete={async (a) => {
          await deleteQuizAssignment(a);
        }}
        syncedGroups={syncedGroups}
        {...syncActions}
        districtLibraryCount={districtItems.length}
        onOpenDistrictLibrary={() => setDistrictLibraryOpen(true)}
        isDistrictCopy={isDistrictCopy}
        onMakeOwnCopy={async (meta) => {
          try {
            const copy = await duplicateQuiz(meta);
            addToast(`Made your own copy, "${copy.title}".`, 'success');
          } catch (err) {
            addToast(
              err instanceof Error ? err.message : 'Could not make a copy.',
              'error'
            );
          }
        }}
      />
      {districtLibraryOpen && user && (
        <DistrictLibraryModal
          isOpen
          onClose={() => setDistrictLibraryOpen(false)}
          items={districtItems}
          addedQuizItemIds={
            new Set(
              quizzes.flatMap((q) =>
                q.districtLinkedItemId &&
                districtItems.find((i) => i.id === q.districtLinkedItemId)
                  ?.syncGroupId === q.sync?.groupId
                  ? [q.districtLinkedItemId]
                  : []
              )
            )
          }
          addedBankIds={districtBankItemIds}
          folders={districtFoldersOn ? districtFolders : null}
          onAdd={async (item, quiet) => {
            if (item.kind === 'bank') {
              await addDistrictBank(user.uid, item);
              if (!quiet)
                addToast(
                  `"${item.title}" is in your question banks.`,
                  'success'
                );
              return;
            }
            const meta = await addLinkedDistrictQuiz(item);
            if (!quiet)
              addToast(`"${meta.title}" is in your library.`, 'success');
          }}
          onRemoveBank={(item) => removeDistrictBank(user.uid, item.id)}
        />
      )}
      <LibraryPageFrame on={!!page && !!editingQuiz}>
        <QuizEditorModal
          isOpen={!!editingQuiz}
          quiz={editingQuiz}
          asPage={page}
          aiTimeLimits={isReview}
          metadata={
            editingMeta
              ? (quizzes.find((q) => q.id === editingMeta.id) ?? null)
              : null
          }
          hasScannedResponses={assignments.some(
            (a) => a.quizId === editingMeta?.id && a.hasPaperResponses
          )}
          rescoredAssignmentCount={
            editingMeta
              ? unfrozenAssignmentCount(editingMeta.id, assignments)
              : 0
          }
          bankApi={bankApi}
          autosave={!editingMeta?.sync}
          behavior={editingMeta ? getQuizBehavior(editingMeta) : undefined}
          folders={editingMeta ? quizFolders : undefined}
          folderId={
            editingMeta
              ? (quizzes.find((q) => q.id === editingMeta.id)?.folderId ?? null)
              : null
          }
          onFolderChange={
            editingMeta
              ? async (folderId) => {
                  try {
                    await moveQuizItem(editingMeta.id, folderId);
                    addToast('Folder updated.', 'success');
                  } catch (err) {
                    addToast(
                      err instanceof Error
                        ? err.message
                        : 'Failed to update folder',
                      'error'
                    );
                  }
                }
              : undefined
          }
          {...(canImportDocuments
            ? {
                answerKeyFill: {
                  onPickFromDrive: pickScanFromDrive,
                  onError: (message: string) => addToast(message, 'error'),
                },
              }
            : {})}
          onClose={() => {
            const saved = latestSavedQuiz.current;
            const finished = saved ?? editingQuiz;
            latestSavedQuiz.current = null;
            if (saved && editingMeta)
              syncPublishedAssignmentsOf(editingMeta.id);
            if (finished) void syncPaperRewords(finished);
            if (finished && editingMeta) {
              void offerChooseCountUpdate(editingQuiz, finished, editingMeta);
            }
            setEditingQuiz(null);
            setEditingMeta(null);
          }}
          onSave={saveEditedQuiz}
        />
      </LibraryPageFrame>
      {syncConflicts[0] && (
        <PlcSyncConflictPrompt
          conflict={syncConflicts[0]}
          onResolve={resolveSyncConflict}
        />
      )}
      {assignmentSettingsModal}
      {publishInProgressDialog}
      {publishScoresModal}
      {canAssignToClassroom && assigningToClassroom && (
        <AssignToClassroomModal
          isOpen
          onClose={() => setAssigningToClassroom(null)}
          kind="quiz"
          sessionId={assigningToClassroom.id}
          quizCode={assigningToClassroom.code}
          title={assigningToClassroom.title}
          initialDueAt={assigningToClassroom.dueAt}
          initialDueAtHasTime={assigningToClassroom.dueAtHasTime}
          classlinkClassIds={assigningToClassroom.classlinkClassIds}
          addToast={addToast}
        />
      )}
      {pendingAssignmentSetupId &&
        (() => {
          const target = assignments.find(
            (a) => a.id === pendingAssignmentSetupId
          );
          if (!target) return null;
          if (editingAssignment?.id === target.id) return null;
          return (
            <QuizAssignmentImportSetupModal
              assignment={target}
              rosters={rosters}
              onSave={async (targets) => {
                try {
                  await setAssignmentRosters(target.id, targets);
                  addToast(
                    `Assigned to ${targets.rosterIds.length} ${
                      targets.rosterIds.length === 1 ? 'class' : 'classes'
                    }.`,
                    'success'
                  );
                } catch (err) {
                  addToast(
                    err instanceof Error
                      ? err.message
                      : 'Failed to save class selection.',
                    'error'
                  );
                  throw err;
                }
              }}
              onEditAllSettings={() => {
                clearPendingAssignmentSetup();
                setEditingAssignment(target);
              }}
              onClose={clearPendingAssignmentSetup}
            />
          );
        })()}
      {sharePlcResultsModal}
      {shareWithPlcTitle && (
        <PlcShareTargetModal
          plcs={plcs}
          quizTitle={shareWithPlcTitle}
          onConfirm={onConfirmShareWithPlc}
          onClose={clearShareWithPlcTargets}
        />
      )}
      {shareBankTarget && (
        <PlcShareTargetModal
          plcs={plcs}
          quizTitle={shareBankTarget.title}
          onConfirm={async (plcId) => {
            const plcName =
              plcs.find((p) => p.id === plcId)?.name ?? 'your PLC';
            try {
              await shareBankWithPlc(shareBankTarget, plcId);
            } catch (err) {
              logError('QuizWidget.shareBankWithPlc', err, {
                plcId,
                bankId: shareBankTarget.id,
              });
              throw err instanceof Error
                ? err
                : new Error('Failed to share bank. Try again.');
            }
            addToast(
              `Shared "${shareBankTarget.title}" with ${plcName}.`,
              'success'
            );
            setShareBankTarget(null);
          }}
          onClose={() => setShareBankTarget(null)}
        />
      )}
      <LibraryPageFrame on={!!page && !!editingBank}>
        <BankEditorModal
          isOpen={!!editingBank}
          bank={editingBank}
          asPage={page}
          aiAllowed={bankAiAllowed}
          folders={editingBankMeta ? bankFolders : undefined}
          folderId={
            editingBankMeta
              ? (banks.find((b) => b.id === editingBankMeta.id)?.folderId ??
                null)
              : null
          }
          onFolderChange={
            editingBankMeta
              ? async (folderId) => {
                  try {
                    await moveBankItem(editingBankMeta.id, folderId);
                    addToast('Folder updated.', 'success');
                  } catch (err) {
                    addToast(
                      err instanceof Error
                        ? err.message
                        : 'Failed to update folder',
                      'error'
                    );
                  }
                }
              : undefined
          }
          onClose={() => {
            setEditingBank(null);
            setEditingBankMeta(null);
          }}
          onSave={async (bank) => {
            await saveBank(bank, editingBankMeta?.driveFileId);
            addToast(
              editingBankMeta ? 'Bank saved.' : 'Bank created.',
              'success'
            );
          }}
        />
      </LibraryPageFrame>
      {paperPrintQuiz && paperPrintMeta && user?.uid && (
        <PaperPrintModal
          quiz={paperPrintQuiz}
          assign={{
            plcs: paperAssignPlc ? [paperAssignPlc.plc] : [],
            initialSharing: {
              plcMode: !!paperAssignPlc,
              plcId: paperAssignPlc?.plc.id ?? '',
            },
            onCreateAssignment: paperAssign.createFromPrint,
          }}
          rosters={rosters}
          {...(paperPrintResolved ? { resolved: paperPrintResolved } : {})}
          onSaveBatch={(batch) => savePaperBatch(user.uid, batch)}
          inPlcGroup={!!paperPrintMeta.sync}
          onSavePrintSetup={paperAssign.savePrintSetup}
          onClose={paperAssign.closePrint}
          onError={(message) => addToast(message, 'error')}
        />
      )}
      {printedQueueModal}
      {paperImport && user?.uid && (
        <PaperImportModal
          quiz={paperImport.quiz}
          uid={user.uid}
          batches={paperImport.batches}
          rosters={rosters}
          {...(paperImport.assignment
            ? {
                assignments: [paperImport.assignment],
                lockedAssignmentId: paperImport.assignment.id,
              }
            : {
                assignments: assignments.filter(
                  (a) => a.quizId === paperImport.meta.id
                ),
                onCreateAssignment: (batchId: string) =>
                  paperAssign.createFromLooseStack(paperImport, batchId),
              })}
          onImported={paperAssign.onImported}
          onImport={async (batchId, assignmentId, sheets, extra) => {
            const call = httpsCallable<
              {
                batchId: string;
                assignmentId: string;
                sheets: ImportPaperSheetPayload[];
              } & PaperImportRequestExtra,
              ImportPaperResponsesResult & PaperImportWrittenResult
            >(functions, 'importPaperResponsesV1');
            const res = await call({ batchId, assignmentId, sheets, ...extra });
            return res.data;
          }}
          onArchiveKeptPages={async (scanId) => {
            await httpsCallable<{ scanId: string }, unknown>(
              functions,
              'archivePaperKeptPagesV1'
            )({ scanId });
          }}
          onUploadCrop={async (path, blob) => {
            await uploadBytes(storageRef(storage, path), blob, {
              contentType: blob.type || 'image/webp',
            });
          }}
          loadRemoteCrop={async (storagePath) => {
            const call = httpsCallable<
              { storagePath: string },
              { status: string; mimeType?: string; data?: string }
            >(functions, 'getPaperWrittenCropV1');
            const res = await call({ storagePath });
            return res.data.status === 'ready' && res.data.data
              ? `data:${res.data.mimeType ?? 'image/webp'};base64,${res.data.data}`
              : null;
          }}
          canKeepPages={canAccessFeature(PAPER_KEPT_PAGES_FEATURE)}
          driveConnected={isDriveConnected}
          checkQuota={async () => {
            const quota = await readPaperImportQuota(firestoreDocData, {
              uid: user.uid,
              isAdmin: isAdmin === true,
              nowMs: Date.now(),
            });
            return canAccessFeature(PAPER_HANDWRITING_AI_FEATURE)
              ? quota
              : { ...quota, disabled: true };
          }}
          onSaveQuiz={async (data) => {
            if (isDistrictCopy(paperImport.meta)) return;
            await saveQuiz(data, paperImport.meta.driveFileId);
          }}
          onSavePending={(batchId, review) =>
            savePendingReview(user.uid, batchId, review)
          }
          onPickFromDrive={pickScanFromDrive}
          onClose={() => {
            setPaperImport(null);
          }}
          onError={(message) => addToast(message, 'error')}
        />
      )}
      {paperGroupReprint && (
        <PaperGroupReprintModal
          groups={paperGroupReprint}
          rosters={rosters}
          onClose={() => setPaperGroupReprint(null)}
          onError={(message) => addToast(message, 'error')}
        />
      )}
      {paperReprint && (
        <PaperReprintModal
          quiz={paperReprint.quiz}
          batch={paperReprint.batch}
          writtenOnly={paperReprint.writtenOnly}
          rosters={rosters}
          onClose={() => setPaperReprint(null)}
          onError={(message) => addToast(message, 'error')}
        />
      )}
      {answerKeyFill && (
        <AnswerKeyFillModal
          quiz={answerKeyFill.quiz}
          onApply={async (result) => {
            await saveQuiz(
              {
                ...answerKeyFill.quiz,
                questions: result.questions,
                updatedAt: Date.now(),
              },
              answerKeyFill.meta.driveFileId
            );
            addToast(
              result.filled.length === 1
                ? '1 answer filled in.'
                : `${result.filled.length} answers filled in.`,
              'success'
            );
          }}
          onPickFromDrive={pickScanFromDrive}
          onClose={() => setAnswerKeyFill(null)}
          onError={(message) => addToast(message, 'error')}
        />
      )}
      {quizExport.dialog}
      {paperOcr && (
        <PaperQuestionTextModal
          quiz={paperOcr.quiz}
          hasScannedResponses={assignments.some(
            (a) => a.quizId === paperOcr.quiz.id && a.hasPaperResponses
          )}
          onSave={async (data) => {
            await saveQuiz(data, paperOcr.meta.driveFileId);
            void syncPaperRewords(data);
            addToast('Question text updated.', 'success');
          }}
          onPickFromDrive={pickScanFromDrive}
          {...(canImportDocuments
            ? {
                readDocument: (test, { useAi, key } = {}) =>
                  readTestAndKey(test, {
                    ...(canUseAiReader
                      ? { aiExtract: extractQuizFromDocument }
                      : {}),
                    ...(useAi === false ? { useAi } : {}),
                    key,
                  }),
                canUseAi: canUseAiReader,
              }
            : {})}
          onClose={() => setPaperOcr(null)}
          onError={(message) => addToast(message, 'error')}
        />
      )}
    </>
  );
};

function quizItemView(config: QuizConfig): string | null {
  return config.view === 'preview' ||
    config.view === 'results' ||
    config.view === 'monitor'
    ? config.selectedQuizId
    : null;
}

const QUIZ_LIBRARY_CONFIG = {
  view: 'manager',
  managerTab: 'library',
  selectedQuizId: null,
  selectedQuizTitle: null,
  selectedQuizOwnerUid: null,
  activeAssignmentId: null,
  activeLiveSessionCode: null,
  resultsSessionId: null,
} satisfies Partial<QuizConfig>;

export const QuizWidget: React.FC<{ widget: WidgetData }> = ({ widget }) =>
  useInSubShare() ? (
    <SubShareQuizWidget widget={widget} />
  ) : (
    <SharedBoardItemGate<SharedBoardQuizPayload>
      widget={widget}
      kind="quiz"
      itemId={quizItemView(widget.config as QuizConfig)}
      ownerUid={(widget.config as QuizConfig).selectedQuizOwnerUid}
      label="quiz"
      libraryConfig={QUIZ_LIBRARY_CONFIG}
      renderShared={(item, onCopied) => (
        <SharedBoardQuizView item={item} onCopied={onCopied} />
      )}
      renderOwn={(own, local) => (
        <TeacherQuizWidget widget={own} local={local} />
      )}
      renderUnavailable={(loading) => (
        <SharedBoardQuizUnavailable
          loading={loading}
          title={(widget.config as QuizConfig).selectedQuizTitle}
          ownerUid={(widget.config as QuizConfig).selectedQuizOwnerUid}
        />
      )}
    />
  );

export const ReviewWidget: React.FC<{ widget: WidgetData }> = ({ widget }) =>
  useInSubShare() ? (
    <ScaledEmptyState icon={Gamepad2} title="Not available to substitutes" />
  ) : (
    <TeacherQuizWidget widget={widget} variant="review" />
  );

export const QuizLibraryPageView: React.FC<{
  widget: WidgetData;
  backLabel: string;
}> = ({ widget, backLabel }) => {
  const page = useMemo(() => ({ backLabel }), [backLabel]);
  return <TeacherQuizWidget widget={widget} page={page} />;
};
