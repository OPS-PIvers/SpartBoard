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
  useLayoutEffect,
} from 'react';
import {
  WidgetData,
  QuizConfig,
  QuizMetadata,
  QuizData,
  PaperBatch,
  QuizQuestion,
  QuizSessionBankSlot,
  ScoreboardConfig,
  ScoreboardTeam,
  QuizBehaviorSettings,
  QuizWidgetKind,
  Plc,
  StudentOverride,
} from '@/types';
import {
  previousRosterIdsFor,
  uncheckedRosterClassIds,
} from '@/utils/assignmentClassEdit';
import {
  syncTabWarningsEdit,
  withLiveTabWarnings,
} from './utils/liveTabWarnings';
import { dueLockAt } from '@/utils/periodAccess';
import { addToOpenAssignment } from '@/utils/openAssignmentClasses';
import { getAssignmentWidgetKind } from '@/utils/quizWidgetKind';
import { isGameSession } from '@/utils/reviewResults';
import { useReviewLaunch } from './useReviewLaunch';
import { useLiveSessionQuiz } from './useLiveSessionQuiz';
import { quizQuestionDedupeKey } from '@/utils/quizSearchText';
import {
  PAPER_HANDWRITING_AI_FEATURE,
  PAPER_HANDWRITTEN_FEATURE,
  PAPER_KEPT_PAGES_FEATURE,
  withPaperBoxSizes,
  withPaperBoxStyles,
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
import { useDialog } from '@/context/useDialog';
import { useQuiz, SyncedQuizVersionConflictError } from '@/hooks/useQuiz';
import { useBankSources, type BankSource } from '@/hooks/useBankSources';
import { loadCatalogCodes } from '@/hooks/useStandardsCatalog';
import { useQuestionBanks } from '@/hooks/useQuestionBanks';
import {
  BankSlotResolutionError,
  type ResolvedQuizAssignment,
  quizHasBankSlots,
  resolveQuizAssignment,
  resolvedFromSession,
  sampleQuizDraw,
} from '@/utils/questionBanks';
import {
  assignmentFrozenFileId,
  paperFrozenFileId,
  loadPaperQuizWithFallback,
  loadAssignmentAnswerKeyQuiz,
  unfrozenAssignmentCount,
  withCurrentAnswerKeys,
  keyFixOptionsFor,
} from '@/utils/quizAssignBankDraw';
import { quizMissingPrintedQuestions } from '@/utils/paperReprint';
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
import {
  QUIZ_SESSIONS_COLLECTION,
  useQuizSessionTeacher,
} from '@/hooks/useQuizSession';
import { useQuizAssignments } from '@/hooks/useQuizAssignments';
import { useQuizReorder } from '@/hooks/useQuizReorder';
import { useQuizDelete } from '@/hooks/useQuizDelete';
import { useQuizPlcShare } from '@/hooks/useQuizPlcShare';
import { useQuizPublish } from '@/hooks/useQuizPublish';
import { useBulkPublishRequest } from '@/hooks/useBulkPublishRequest';
import { useQuizLinkShare } from '@/hooks/useQuizLinkShare';
import { canShowJoinCode } from '@/utils/anonymousJoin';
import { useQuizAssign } from '@/hooks/useQuizAssign';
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
import { mirrorPlcQuizHeadersBySyncGroup } from '@/hooks/usePlcQuizzes';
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
import { getRubricDoc, saveRubricDoc } from '@/hooks/useRubrics';
import {
  applyRubricEdit,
  attachRubricToQuestion,
  fitRubricToPoints,
  RUBRIC_SCORES_FAILED,
  RubricSavedError,
  updateLibraryRubrics,
} from '@/utils/rubricPoints';
import {
  attachRubricToSession,
  refreshRubricPeers,
  writeRubricToFrozenCopy,
} from '@/hooks/quizRubricRefresh';
import { QuizEditorModal } from './components/QuizEditorModal';
import { QuizPreview } from './components/QuizPreview';
import { QuizResults } from './components/QuizResults';
import { latestArchivedAssignment } from './utils/latestArchivedAssignment';
import { QuizAssignmentSettingsModal } from './components/QuizAssignmentSettingsModal';
import { useTranslation } from 'react-i18next';
import {
  assignmentRowToTargetingValue,
  useAssignmentDetailActions,
} from '@/hooks/useAssignmentDetailActions';
import { quizAssignmentRow } from '@/components/assignmentsHub/useUnifiedAssignments';
import { loadServedLocales, servedLocalesOf } from '@/utils/quizServedLocales';
import { dueAtByClassIdFromRosters } from '@/utils/perClassDueDates';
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
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  autoTranslateForAssign,
  type AutoTranslateResult,
} from '@/utils/quizAutoTranslate';
import { targetedLocaleCounts } from '@/utils/quizTranslationPublish';
import {
  isLocaleCovered,
  isNonEnglishQuizSource,
} from '@/utils/quizTranslationAdvisory';
import {
  QUIZ_TRANSLATION_FEATURE,
  isTranslatableQuestionType,
} from '@/config/quizTranslation';
import { loadAssignedStudentView } from '@/utils/quizAssignedStudentViewLoad';
import { languageDisplayLabel } from '@/utils/languageDisplayLabel';
import { QUIZ_TIME_LIMIT_FEATURE } from '@/utils/quizTimeLimit';
import {
  versionsFromOverrides,
  versionsWithOptionText,
  type StudentViewVersion,
} from '@/utils/quizStudentViewVersions';
import type { AssignedStudentView } from '@/utils/quizStudentViewSession';
import { functions, db, storage, isAuthBypass } from '@/config/firebase';
import { isStaffAudience } from '@/utils/staffAudience';
import { ref as storageRef, uploadBytes } from 'firebase/storage';
import {
  CLASSROOM_ASSIGN_ENABLED,
  CLASSROOM_ASSIGN_ADMIN_ONLY,
} from '@/config/constants';
import {
  fibGradingFromAssignment,
  type FibGradingContext,
} from '@/utils/quizFibAnswers';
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
import {
  offerToolColumnRemoval,
  offerToolColumnsRemoval,
  sessionHasToolColumn,
} from '@/utils/schoologyToolColumns';
import { RESULTS_PROTECTION_DEFAULTS, type QuizAssignment } from '@/types';
import {
  buildPinToNameMap,
  buildScoreboardTeams,
  liveScoreboardTarget,
  getEarnedPoints,
  getMaxAnsweredPoints,
  isGamificationActive,
} from './utils/quizScoreboard';
import {
  resolveResponseDisplayName,
  responseTeamId,
  responseColorIndex,
} from './utils/resolveDisplayName';
import { useAssignmentPseudonymsMulti } from '@/hooks/useAssignmentPseudonyms';
import { releasePaperRow } from '@/hooks/quizSession/joinHelpers';
import { QuizLiveMonitor } from './components/QuizLiveMonitor';
import {
  PaperPrintModal,
  type PaperCopyStudent,
} from './components/PaperPrintModal';
import type { PrintSeat } from './components/monitor/printSeats';
import {
  PaperImportModal,
  type PaperImportRequestExtra,
  type PaperImportWrittenResult,
} from './components/PaperImportModal';
import { PaperReprintModal } from './components/PaperReprintModal';
import {
  PaperGroupReprintModal,
  type PaperReprintGroup,
} from './components/PaperGroupReprintModal';
import {
  firestoreDocData,
  readPaperImportQuota,
} from '@/utils/paperImportQuota';
import {
  PAPER_REWORD_SYNC_FEATURE,
  newlySkippedRewords,
  paperRewordQuestions,
} from '@/utils/paperRewordSync';
import { PaperQuestionTextModal } from './components/PaperQuestionTextModal';
import { AnswerKeyFillModal } from './components/AnswerKeyFill';
import { httpsCallable } from 'firebase/functions';
import type {
  ImportPaperResponsesResult,
  ImportPaperSheetPayload,
} from '@/utils/paperImportPlan';
import { usePaperAnswerSheetsGate } from '@/hooks/usePaperAnswerSheetsGate';
import { PAPER_WRITTEN_HYBRID_FEATURE } from '@/utils/paperWrittenHybrid';
import { PAPER_COPIES_MENU_FEATURE } from '@/utils/paperCopiesMenu';
import {
  blankCopyPick,
  hasOwnPaperVersion,
  importStackOrder,
  paperCopiesRecord,
  printedGroupForPrint,
  printedGroupQuiz,
  printedGroupResolved,
  printedGroupRecord,
  STUDENT_COPY_LABEL,
  studentCopyPick,
  printedReprintGroups,
  printedStackOrder,
  recordPick,
  unprintedCopyPicks,
  type PrintedTranslation,
} from '@/utils/paperPrintedVersions';
import { printedGroupTranslations } from '@/utils/paperPrintedTranslations';
import { QuizDriveService } from '@/utils/quizDriveService';
import { MockQuizDriveService } from '@/utils/mockQuizDriveService';
import type { PrintedGroupPick } from '@/components/common/library/assignStepper/modificationGroups';
import {
  subscribePaperBatchIndex,
  savePaperBatch,
  savePrintedCopyBatch,
  listPaperBatchesForQuiz,
  savePendingReview,
} from '@/utils/paperBatchStore';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import {
  Loader2,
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
import { SCOREBOARD_COLORS } from '@/config/scoreboard';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';
import { usePlcs } from '@/hooks/usePlcs';
import { buildPlcLinkage } from '@/utils/plcLinkage';
import { getQuizBehavior } from '@/utils/quizBehavior';
import { useLastQuizAssignSettings } from '@/hooks/useLastQuizAssignSettings';
import {
  useSetAssignmentTargets,
  type SkipReason,
} from '@/hooks/useSetAssignmentTargets';
import {
  expandMixedTargeting,
  savedStudentsByClass,
} from '@/utils/assignTargets';
import type { StudentTargetRef } from '@/types';
import { useAssignPeriodAccess } from '@/hooks/useTeacherBellPeriods';
import { revealValueFor } from '@/utils/quizFibAlternates';
import { useClaudeReview } from '@/hooks/useClaudeReview';
import { isSandboxed } from '@/utils/tourSandbox';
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
import { compareLastFirst, lastFirst } from '@/utils/studentName';
import {
  resolveStudentTargetRef,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';

const QuizStudentView = lazy(() =>
  import('@/components/quiz/QuizStudentView').then((m) => ({
    default: m.QuizStudentView,
  }))
);

const QUIZZES_COLLECTION = 'quizzes';
/** Matches `translateQuizV1`'s 300s ceiling. */
const AUTO_TRANSLATE_TIMEOUT_MS = 300_000;
/** How long assign holds for a translation before it goes out in English. */
const AUTO_TRANSLATE_WAIT_MS = 45_000;

const bankLoadErrorMessage = (err: unknown): string =>
  err instanceof BankSlotResolutionError
    ? err.problems.map((p) => p.message).join(' ')
    : 'Could not load the question banks for this quiz.';

/** The bank slots an assignment's session froze; empty when it drew none. */
async function sessionBankSlotsOf(
  assignmentId: string
): Promise<QuizSessionBankSlot[]> {
  const snap = await getDoc(doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId));
  const slots: unknown = snap.data()?.bankSlots;
  return Array.isArray(slots) ? (slots as QuizSessionBankSlot[]) : [];
}

/** Staff assignments have no classes; ones made before the assignment doc carried `audience` keep it on their session. */
async function isStaffQuizAssignment(a: QuizAssignment): Promise<boolean> {
  if (isStaffAudience(a)) return true;
  try {
    const snap = await getDoc(doc(db, QUIZ_SESSIONS_COLLECTION, a.id));
    return isStaffAudience(snap.data());
  } catch {
    return false;
  }
}

/** On the Library page an open editor fills the screen as a page. */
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
  /** Set while the viewer's own library stands in for a colleague's quiz on a shared board. */
  local?: SharedBoardLocal;
  /** Set on the Library page: no library tabs, and editors open as pages. */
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
  // D1: the AI reader has its own admin-default permission, AND-ed with the AI one.
  const canUseAiReader =
    canImportDocuments &&
    canAccessFeature('quiz-document-ai-reader') &&
    canUseQuizAi;
  const config = widget.config as QuizConfig;
  const isReview = variant === 'review';
  // Only Review syncs to a Scoreboard; a Quiz widget never does.
  const quizDropsScoreboard = !isReview;
  // The assign stepper is Assessment Mode only and saves last-used rules (plan D12).
  const assessmentAssign = !isReview;
  const kindTag = { widgetKind: variant };
  const { save: saveLastAssignSettings } = useLastQuizAssignSettings(
    user?.uid,
    assessmentAssign
  );

  // Opens the Google Picker so the teacher selects a Sheet to import. Picking
  // grants per-file `drive.file` access to that one sheet, so the import reads
  // it WITHOUT the sensitive `spreadsheets` scope. Returns the sheet URL (the
  // import path extracts the id) or null if the user cancels.
  const pickSheet = useCallback(async (): Promise<{ url: string } | null> => {
    // Ensure a drive.file token first (login scope → silent), then hand it to
    // the Picker explicitly so it doesn't depend on the hook's render-time
    // token being fresh right after the ensure.
    const token = await ensureGoogleScope('drive.file', { interactive: true });
    if (!token) {
      throw new Error('Google Drive access is required. Please sign in again.');
    }
    const picked = await openPicker({ mode: 'sheets', token });
    if (!picked) return null;
    return { url: `https://docs.google.com/spreadsheets/d/${picked.id}/edit` };
  }, [ensureGoogleScope, openPicker]);

  // Paper scan from Drive (plan Q17): the pick grants per-file access, the
  // bytes come down and are read locally exactly like a chosen file.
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

  // Test document from Drive (D9): the Picker lists PDFs, Word files and
  // Google Docs, and a Doc comes back exported as a PDF, or as .docx when too long.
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
    // A long Doc is past the PDF reader's page limit; its Word export has none.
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

  // Pictures the last read document carried. They wait here rather than in
  // the adapter, which owns no state, until the teacher confirms the import.
  const documentImagesRef = useRef<readonly ExtractedImage[]>([]);

  // D13/D14: one upload per picture, linked to every question that uses it,
  // into the same Drive folder and sharing as an editor-added stimulus.
  const stimulusUploader = useMemo(
    () => driveStimulusUploader(driveService),
    [driveService]
  );

  const attachDocumentImages = useCallback(
    async (quiz: QuizData): Promise<QuizData> => {
      const images = documentImagesRef.current;
      const uploader = stimulusUploader;

      // Passing no images strips the reader's own ids, so a quiz never
      // carries a pointer to a picture that was not uploaded.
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
  // Co-teachers on a shared board read the open quiz from this copy.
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
  // Bank editor state — ephemeral, mirrors the quiz editor pair below.
  const [editingBank, setEditingBank] = useState<QuestionBankData | null>(null);
  /** Assignment whose monitor opened to pick students to reopen for. */
  const [reopenPickFor, setReopenPickFor] = useState<string | null>(null);
  const [bankImportOpen, setBankImportOpen] = useState(false);
  const pendingHandoff = useImportHandoff(widget.id);
  const [bankCartridge, setBankCartridge] = useState<File | null>(null);
  const [quizCartridge, setQuizCartridge] = useState<File | null>(null);
  // Quizzes a Schoology import (.imscc or the extension) already saved, so a retry only re-runs the folder move.
  const savedCartridgeQuizzes = useRef(new Map<string, string>());
  const schoologyInbox = useSchoologyInbox(user?.uid, canImportFromSchoology);
  const [schoologyReviewOpen, setSchoologyReviewOpen] = useState(false);
  // The extension asks for the review by URL or by an event in an open tab; both are outside React.
  // Only a Quiz widget on the board being shown takes it; other boards stay mounted while hidden.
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

  // Count of students in the active session whose results view is locked
  // out (tab-warning threshold breached). Surfaced on the Monitor button
  // in QuizManager so teachers see attention-needing state without opening
  // the live monitor. Derived from the same `responses` snapshot that
  // QuizLiveMonitor consumes — no second listener.
  const activeAssignmentLockedCount = useMemo(
    () => responses.filter((r) => r.resultsLockedOut === true).length,
    [responses]
  );

  // Assignment archive — per-teacher list of past/current assignments.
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

  // M17 individual-assignment targeting (spec §5 B3). Skipped refs from the
  // most recent `setAssignmentTargetsV1` call, keyed by assignment id, so the
  // archive row can carry a discreet marker (never silently dropped — spec
  // requires toast + row markers).
  const { setAssignmentTargets } = useSetAssignmentTargets();
  const [assignSkippedByAssignmentId, setAssignSkippedByAssignmentId] =
    useState<Record<string, { ref: StudentTargetRef; reason: SkipReason }[]>>(
      {}
    );

  // Folders are managed by QuizManager separately; this duplicate binding is
  // used only so the editor modal can surface a folder picker and commit
  // moves via `moveItem` without leaving the modal.
  const {
    folders: quizFolders,
    moveItem: moveQuizItem,
    createFolder: createQuizFolder,
  } = useFolders(user?.uid, 'quiz');

  // One folder holds the bank and every generated quiz, pictures already uploaded (QUIZ_IMPORT_VERSIONS V6).
  const saveVersionImport = useCallback(
    async (ready: VersionImportBuild) => {
      if (ready.rubrics.length > 0) {
        const uid = user?.uid;
        if (!uid) throw new Error('Not authenticated');
        // Rubrics first, so every attached snapshot points at a saved library rubric (V15).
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

  // PLC subscription — needed at the widget level (not just inside the
  // Assign modal) so the assign flow can resolve the selected PLC and its
  // members when creating a fresh per-assignment sheet via Share-with-PLC.
  const { plcs } = usePlcs();

  // Synced-group subscriptions — collect every distinct `syncGroupId`
  // referenced by the local user's quizzes or assignments, subscribe to
  // each `/synced_quizzes/{groupId}` doc, and pass the resulting map down
  // to QuizManager for stale-detection rendering. Recomputed only when
  // the underlying ids change so the listener set is stable across
  // unrelated metadata churn.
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
  // District library (QUIZ_MCA_PRACTICE.md M27-M28): copies stay linked and read-only.
  // The persisted marker decides; the canonical's mark is a fallback for copies added another way.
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
  // Bank links already come through useBankSources; reuse them instead of a second listener.
  const districtBankItemIds = useMemo(
    () =>
      new Set(
        bankSources.filter((s) => s.kind === 'district').map((s) => s.bankId)
      ),
    [bankSources]
  );
  const [districtLibraryOpen, setDistrictLibraryOpen] = useState(false);

  // D3: each widget's archive lists only its own kind.
  const kindAssignments = useMemo(
    () => assignments.filter((a) => getAssignmentWidgetKind(a) === variant),
    [assignments, variant]
  );

  // Ephemeral modal state for per-assignment settings editing.
  // D12: assignment whose results are being retroactively pooled with a PLC.
  const [sharePlcResultsTarget, setSharePlcResultsTarget] =
    useState<QuizAssignment | null>(null);
  const [editingAssignment, setEditingAssignment] =
    useState<QuizAssignment | null>(null);
  // Bumped after the monitor's in-place settings save so the steps reload from the saved assignment.
  const [inlineSettingsRev, setInlineSettingsRev] = useState(0);
  // Ephemeral modal state for the per-assignment "Publish Scores" picker.
  const [publishingAssignment, setPublishingAssignment] =
    useState<QuizAssignment | null>(null);
  // In-progress check before the picker; set when the teacher picked End & Publish.
  const [publishInProgressFor, setPublishInProgressFor] =
    useState<QuizAssignment | null>(null);
  const [publishEndsAssignment, setPublishEndsAssignment] = useState(false);
  // Closed assignments picked on the Assigned tab for one shared publish.
  const [bulkPublishing, setBulkPublishing] = useState<QuizAssignment[] | null>(
    null
  );
  const bulkPublish = useBulkPublishRequest(setBulkPublishing);
  const requestPublishScores = (a: QuizAssignment) => {
    setPublishEndsAssignment(false);
    if (a.status === 'inactive') setPublishingAssignment(a);
    else setPublishInProgressFor(a);
  };
  // Stable per target so the modal's pending-transcript read runs once.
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
  // Ephemeral modal state for the "Assign to Google Classroom" flow (flag-gated).
  // The Assign-to-Google-Classroom modal target. A minimal shape (not a full
  // QuizAssignment) so it can be set from BOTH the archive-row kebab (mapping an
  // existing assignment) AND the new library-row chooser (a freshly-created
  // assignment, which we only have an id/code for at that point).
  const [assigningToClassroom, setAssigningToClassroom] = useState<{
    id: string;
    code: string;
    title: string;
    dueAt: number | null;
    dueAtHasTime?: boolean;
    /** Targeted ClassLink classes — drives the Item D auto-target lookup. */
    classlinkClassIds?: string[];
  } | null>(null);
  // "Assign to Google Classroom" visibility: master flag, restricted to admins
  // during the staged Spike-A rollout (CLASSROOM_ASSIGN_ADMIN_ONLY). The
  // hardcoded constants stay (they document the Marketplace-scope rollout
  // interlocks); the admin-managed `google-classroom` permission doc is
  // ANDed in on top — e.g. `minTier: 'internal'` keeps the flow staff-only.
  const canAssignToClassroom =
    CLASSROOM_ASSIGN_ENABLED &&
    (!CLASSROOM_ASSIGN_ADMIN_ONLY || isAdmin === true) &&
    canAccessFeature('google-classroom');

  // Local state for views that need loaded data
  const [loadedQuizData, setLoadedQuizData] = useState<QuizData | null>(null);
  // Drive file the loaded quiz came from (kept through in-place edits); null for previews, samples and banks.
  const [loadedQuizFileId, setLoadedQuizFileId] = useState<string | null>(null);
  const [studentView, setStudentView] = useState<
    | ((
        | { quiz: QuizData; behavior: QuizBehaviorSettings }
        | { assigned: AssignedStudentView }
      ) & { versions?: StudentViewVersion[]; initialVersionId?: string })
    | null
  >(null);
  const [loadingQuizData, setLoadingQuizData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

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

  // Bump a token whenever the user navigates INTO the results view so the
  // QuizResults consumer remounts with fresh memos over the current live
  // `responses` — guarantees aggregate stats recompute after a mid-view
  // submission delete even if the upstream snapshot state lagged.
  const [resultsEnterToken, setResultsEnterToken] = useState(0);
  const [prevView, setPrevView] = useState(config.view);
  if (config.view !== prevView) {
    setPrevView(config.view);
    if (config.view === 'results') {
      setResultsEnterToken((n) => n + 1);
    }
  }

  // Editor modal state — ephemeral, not persisted to Firestore.
  const [editingQuiz, setEditingQuiz] = useState<QuizData | null>(null);
  const [editingMeta, setEditingMeta] = useState<QuizMetadata | null>(null);
  // Paper answer sheets: Assign on paper prints the stack and makes a paper assignment.
  const paperSheets = { enabled: usePaperAnswerSheetsGate() };
  const [paperPrintQuiz, setPaperPrintQuiz] = useState<QuizData | null>(null);
  /** Library entry behind `paperPrintQuiz`. */
  const [paperPrintMeta, setPaperPrintMeta] = useState<QuizMetadata | null>(
    null
  );
  /** `paperPrintQuiz`'s bank pulls resolved to their pools, so each sheet prints its own draw. */
  const [paperPrintResolved, setPaperPrintResolved] =
    useState<ResolvedQuizAssignment | null>(null);
  const [paperImport, setPaperImport] = useState<{
    quiz: QuizData;
    meta: QuizMetadata;
    batches: PaperBatch[];
    /** The Paper card it opened from; null for a stack with no card. */
    assignment: QuizAssignment | null;
  } | null>(null);
  // Every stack's quiz, so the library can offer Import for a stack no Paper card owns.
  const [paperBatchIndex, setPaperBatchIndex] = useState<
    { id: string; quizId: string }[]
  >([]);
  // Paper assignments made here whose listener row may not have arrived yet.
  const createdPaperIdsRef = useRef(new Set<string>());
  // Assign on paper offers Sharing only when the quiz already syncs with a PLC.
  const paperAssignPlc = (() => {
    const groupId = paperPrintMeta?.sync?.groupId;
    const plcId = groupId ? syncedGroups.get(groupId)?.plcId : undefined;
    const plc = plcId ? plcs.find((p) => p.id === plcId) : undefined;
    return plc && groupId ? { plc, groupId } : null;
  })();

  const paperUid = paperSheets.enabled && !isReview ? user?.uid : undefined;
  const rewordSyncOn =
    paperSheets.enabled && canAccessFeature(PAPER_REWORD_SYNC_FEATURE);
  const lastRewordSync = useRef(new Map<string, string>());
  const lastRewordErrorAt = useRef(0);
  const rewordSkippedSeen = useRef(new Map<string, Set<string>>());
  const rewordSyncRuns = useRef(new Map<string, Promise<void>>());
  const latestSavedQuiz = useRef<QuizData | null>(null);
  /** Saved answers are choice text, so scanned tests follow a teacher's rewording. */
  const syncPaperRewords = async (quiz: QuizData) => {
    if (
      !rewordSyncOn ||
      isSandboxed(quiz.id) ||
      !assignments.some((a) => a.quizId === quiz.id && a.hasPaperResponses)
    ) {
      return;
    }
    const questions = paperRewordQuestions(quiz);
    const payload = JSON.stringify(questions);
    if (
      questions.length === 0 ||
      lastRewordSync.current.get(quiz.id) === payload
    ) {
      return;
    }
    // One run per quiz at a time; overlapping runs can undo each other.
    const prev = rewordSyncRuns.current.get(quiz.id) ?? Promise.resolve();
    const run = prev.then(() => callRewordSync(quiz.id, questions, payload));
    rewordSyncRuns.current.set(quiz.id, run);
    await run;
  };
  const callRewordSync = async (
    quizId: string,
    questions: ReturnType<typeof paperRewordQuestions>,
    payload: string
  ) => {
    if (lastRewordSync.current.get(quizId) === payload) return;
    try {
      const res = await httpsCallable<
        unknown,
        { responsesSkipped?: number; questionsSkipped?: string[] } | null
      >(
        functions,
        'paperRewordSyncV1'
      )({ quizId, questions });
      // Skipped responses are retried on the next save, so don't cache the payload.
      if ((res.data?.responsesSkipped ?? 0) > 0) throw new Error('skipped');
      lastRewordSync.current.set(quizId, payload);
      const fresh = newlySkippedRewords(
        rewordSkippedSeen.current,
        quizId,
        res.data?.questionsSkipped ?? []
      );
      if (fresh.length > 0) {
        addToast(
          'Some scanned answers were not updated. Their choices changed too much.',
          'info'
        );
      }
    } catch {
      // A partial run may have moved some answers, so the next save always syncs.
      lastRewordSync.current.delete(quizId);
      // Autosave retries as a teacher types, so don't repeat the message.
      if (Date.now() - lastRewordErrorAt.current < 60_000) return;
      lastRewordErrorAt.current = Date.now();
      addToast(
        'Quiz saved, but scanned answers could not be updated. Save again to retry.',
        'error'
      );
    }
  };
  // Written answers on paper: device quiz, written questions on a printed sheet.
  const writtenOnPaperOn =
    !!paperUid &&
    canAccessFeature(PAPER_HANDWRITTEN_FEATURE) &&
    canAccessFeature(PAPER_WRITTEN_HYBRID_FEATURE);
  // A modification group's printed version, scanned back into the device assignment.
  const printedVersionsOn = !!paperUid;
  const studentCopyOn = !!paperUid;
  const paperCopiesMenuOn =
    !!paperUid && canAccessFeature(PAPER_COPIES_MENU_FEATURE);
  const [paperGroupReprint, setPaperGroupReprint] = useState<
    PaperReprintGroup[] | null
  >(null);
  // Printed groups still to print after an assign, one print dialog at a time.
  const [printedQueue, setPrintedQueue] = useState<{
    assignmentId: string;
    groups: {
      pick: PrintedGroupPick;
      quiz: QuizData;
      /** The assignment's bank pools with this group's changes, so its sheets draw like its students. */
      resolved?: ResolvedQuizAssignment;
      translation?: PrintedTranslation;
      studentName?: string;
      /** Print paper copies: the assignment's students to pick from. */
      pickable?: PaperCopyStudent[];
    }[];
    /** Already printed groups, offered for reprint once the queue is done. */
    then?: PaperReprintGroup[];
  } | null>(null);
  useEffect(() => {
    if (!paperUid) return;
    return subscribePaperBatchIndex(paperUid, setPaperBatchIndex, (err) =>
      console.warn('[QuizWidget] paper stacks:', err)
    );
  }, [paperUid]);
  const [paperReprint, setPaperReprint] = useState<{
    quiz: QuizData;
    batch: PaperBatch;
    writtenOnly: boolean;
  } | null>(null);
  const translationLoader = () =>
    isAuthBypass
      ? new MockQuizDriveService(user?.uid ?? '')
      : googleAccessToken
        ? new QuizDriveService(googleAccessToken, refreshGoogleToken)
        : null;
  const autoTranslateTargetedLocales = async (
    meta: QuizMetadata,
    data: QuizData,
    overridesByKey: Record<string, StudentOverride>
  ): Promise<QuizMetadata['translations']> => {
    const drive = translationLoader();
    const uid = user?.uid;
    const locales = Object.keys(targetedLocaleCounts(overridesByKey));
    // The Modifications step already warns for these; anything else that misses gets a toast.
    if (
      locales.length === 0 ||
      !canAccessFeature(QUIZ_TRANSLATION_FEATURE) ||
      isNonEnglishQuizSource(data.language) ||
      quizHasBankSlots(data)
    )
      return meta.translations;
    const warnMissing = (index: QuizMetadata['translations']) => {
      for (const locale of locales)
        if (!isLocaleCovered(locale, { index }))
          addToast(
            `${languageDisplayLabel(locale)} wasn't ready in time. Those students will see English.`,
            'warning'
          );
      return index;
    };
    if (!drive || !uid || isDistrictCopy(meta))
      return warnMissing(meta.translations);
    const translate = httpsCallable<
      Record<string, unknown>,
      AutoTranslateResult
    >(functions, 'translateQuizV1', { timeout: AUTO_TRANSLATE_TIMEOUT_MS });
    const work = autoTranslateForAssign(
      data,
      meta.translations,
      locales,
      {
        loadTranslation: (fileId) => drive.loadTranslation(fileId),
        deleteTranslation: (fileId) => drive.deleteTranslation(fileId),
        saveTranslation: (locale, payload, existingFileId) =>
          drive.saveTranslation(
            data.id,
            data.title,
            locale,
            payload,
            existingFileId
          ),
        translate: async (locale, questionIds) =>
          (
            await translate({
              quizId: data.id,
              locale,
              title: data.title,
              questions: data.questions.filter((q) =>
                isTranslatableQuestionType(q.type)
              ),
              ...(questionIds ? { questionIds } : {}),
            })
          ).data,
        writeIndex: (locale, entry) =>
          setDoc(
            doc(db, 'users', uid, QUIZZES_COLLECTION, meta.id),
            { translations: { [locale]: entry } },
            { merge: true }
          ),
      },
      (locale, err) =>
        logError('QuizWidget.assignment.autoTranslate', err, {
          quizId: meta.id,
          locale,
        })
    );
    // A slow translation finishes in the library for next time; this assign goes out without it.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), AUTO_TRANSLATE_WAIT_MS);
    });
    try {
      return warnMissing(
        (await Promise.race([work, timedOut])) ?? meta.translations
      );
    } finally {
      clearTimeout(timer);
    }
  };
  const printTranslationUnavailable = (locales: string[]) => {
    for (const locale of locales)
      addToast(
        `The ${languageDisplayLabel(locale)} version could not load. This copy prints in English.`,
        'warning',
        undefined,
        { replaceKey: `print-tr-${locale}` }
      );
  };
  // Printed stacks in group order, each with its group's language for the sheets.
  const reprintGroupsFor = async (
    quiz: QuizData,
    copies: PaperBatch[],
    index: QuizMetadata['translations']
  ) => {
    const ordered = printedStackOrder(copies);
    const translations = await printedGroupTranslations(
      quiz,
      ordered.map((b, i) =>
        recordPick(b.printedGroup ?? { number: i + 1, answerChoices: 'all' })
      ),
      index,
      translationLoader(),
      printTranslationUnavailable
    );
    return printedReprintGroups(quiz, ordered, translations);
  };
  const queuePrintedGroups = async (
    assignmentId: string,
    quiz: QuizData,
    picks: PrintedGroupPick[],
    index: QuizMetadata['translations'],
    then?: PaperReprintGroup[],
    resolved?: ResolvedQuizAssignment | null,
    /** A student copy's dialog names the student in place of "Student copy". */
    studentName?: string,
    opts?: { append?: boolean; pickable?: PaperCopyStudent[] }
  ) => {
    const translations = await printedGroupTranslations(
      quiz,
      picks,
      index,
      translationLoader(),
      printTranslationUnavailable
    );
    const groups = picks.map((given, i) => {
      // A bank draw replaces a question subset on devices too (QuizStudentApp drawIds).
      const { questionIds: _subset, ...withoutSubset } = given;
      const { questionIds: _groupSubset, ...groupWithout } = given.group;
      const pick = resolved ? { ...withoutSubset, group: groupWithout } : given;
      return {
        pick,
        quiz: printedGroupQuiz(quiz, pick.group, pick),
        ...(resolved
          ? {
              resolved: printedGroupResolved(
                resolved,
                quiz,
                pick.group,
                pick.hiddenChoices
              ),
            }
          : {}),
        ...(translations[i] ? { translation: translations[i] } : {}),
        ...(studentName && pick.single ? { studentName } : {}),
        ...(opts?.pickable && pick.blank ? { pickable: opts.pickable } : {}),
      };
    });
    // A modified student's copy follows the dialog still open, so it joins the queue.
    if (opts?.append)
      setPrintedQueue((prev) =>
        !prev
          ? { assignmentId, groups }
          : prev.assignmentId === assignmentId
            ? { ...prev, groups: [...prev.groups, ...groups] }
            : // Another assignment's queue opened meanwhile; it keeps going.
              prev
      );
    else
      setPrintedQueue({
        assignmentId,
        groups,
        ...(then?.length ? { then } : {}),
      });
  };
  // Bank pulls print from the pools this assignment froze; false after a load error toast.
  const frozenBankPools = async (
    assignment: QuizAssignment
  ): Promise<ResolvedQuizAssignment | null | false> => {
    if (!assignment.resolvedDriveFileId) return null;
    try {
      const [pool, slots] = await Promise.all([
        loadAnswerKeyQuiz(paperAssignmentMeta(assignment), assignment),
        sessionBankSlotsOf(assignment.id),
      ]);
      if (!pool || slots.length === 0) throw new Error('no bank pools');
      return resolvedFromSession(pool.questions, pool.stimuli ?? [], slots);
    } catch (err) {
      addToast(bankLoadErrorMessage(err), 'error');
      return false;
    }
  };
  const printStudentCopy = async (
    assignment: QuizAssignment,
    seat: PrintSeat
  ) => {
    const meta = paperAssignmentMeta(assignment);
    const data = await loadPaperQuiz(assignment, meta);
    if (!data) return;
    const resolved = await frozenBankPools(assignment);
    if (resolved === false) return;
    const override =
      (seat.refKey
        ? assignment.overridesBySourcedId?.[seat.refKey]
        : undefined) ??
      (seat.studentUid
        ? assignment.overridesByStudentUid?.[seat.studentUid]
        : undefined);
    const student = rosters
      .find((r) => r.id === seat.rosterId)
      ?.students.find((st) => st.id === seat.studentId);
    const name = student ? lastFirst(student) : seat.name;
    await queuePrintedGroups(
      assignment.id,
      data,
      [studentCopyPick(seat, override)],
      meta.translations,
      undefined,
      resolved,
      name
    );
  };
  // The assignment's students, each with the override their own copy prints with.
  const copyStudentsOf = (assignment: QuizAssignment) => {
    // Only the students the assignment reaches: picked students, minus any removed.
    const picked =
      assignment.targetMode === 'students'
        ? new Set((assignment.targetStudents ?? []).map(studentTargetRefKey))
        : null;
    const excluded = new Set(
      (assignment.excludedTargets ?? []).map(studentTargetRefKey)
    );
    return (assignment.rosterIds ?? []).flatMap((id) => {
      const roster = rosters.find((r) => r.id === id);
      if (!roster) return [];
      return [...roster.students].sort(compareLastFirst).flatMap((student) => {
        const ref = resolveStudentTargetRef(student, roster);
        const key = ref ? studentTargetRefKey(ref) : null;
        if (picked && (!key || !picked.has(key))) return [];
        if (key && excluded.has(key)) return [];
        const override = key
          ? assignment.overridesBySourcedId?.[key]
          : undefined;
        return [{ roster, student, override }];
      });
    });
  };
  // Named copies for picked students and blank copies; scans are matched on import.
  const printPaperCopies = async (assignment: QuizAssignment) => {
    const meta = paperAssignmentMeta(assignment);
    const data = await loadPaperQuiz(assignment, meta);
    if (!data) return;
    const resolved = await frozenBankPools(assignment);
    if (resolved === false) return;
    const pickable = copyStudentsOf(assignment).map(
      ({ roster, student, override }) => ({
        rosterId: roster.id,
        studentId: student.id,
        ...(hasOwnPaperVersion(override) ? { modified: true } : {}),
      })
    );
    await queuePrintedGroups(
      assignment.id,
      data,
      [blankCopyPick()],
      meta.translations,
      undefined,
      resolved,
      undefined,
      { pickable }
    );
  };
  // Picked students with modifications, each queued as their own student copy.
  const printModifiedCopies = async (
    assignmentId: string,
    students: PaperCopyStudent[]
  ) => {
    const assignment = assignments.find((a) => a.id === assignmentId);
    if (!assignment) return;
    const meta = paperAssignmentMeta(assignment);
    const data = await loadPaperQuiz(assignment, meta);
    if (!data) return;
    const resolved = await frozenBankPools(assignment);
    if (resolved === false) return;
    const all = copyStudentsOf(assignment);
    for (const s of students) {
      const hit = all.find(
        (x) => x.roster.id === s.rosterId && x.student.id === s.studentId
      );
      if (!hit) continue;
      await queuePrintedGroups(
        assignment.id,
        data,
        [studentCopyPick(s, hit.override)],
        meta.translations,
        undefined,
        resolved,
        lastFirst(hit.student),
        { append: true }
      );
    }
  };
  const printedQueueGroup = (
    entry: NonNullable<typeof printedQueue>['groups'][number]
  ) => {
    const base = printedGroupForPrint(entry.pick, entry.translation);
    return {
      ...base,
      ...(entry.studentName
        ? {
            label: base.label.replace(STUDENT_COPY_LABEL, entry.studentName),
          }
        : {}),
      ...(entry.pick.questionIds
        ? { servedQuestionIds: entry.pick.questionIds }
        : {}),
      // Print paper copies names the dialog itself, so the subtitle is the quiz alone.
      ...(entry.pickable ? { pickable: entry.pickable, label: '' } : {}),
    };
  };
  const paperAssignmentMeta = (assignment: QuizAssignment): QuizMetadata =>
    quizzes.find((q) => q.id === assignment.quizId) ?? {
      id: assignment.quizId,
      title: assignment.quizTitle,
      driveFileId: assignment.quizDriveFileId,
      questionCount: 0,
      createdAt: assignment.createdAt,
      updatedAt: assignment.createdAt,
    };
  const linkedPaperBatchIds = new Set(
    assignments.flatMap((a) => [
      ...(a.paperBatchId ? [a.paperBatchId] : []),
      ...(a.paperCopyBatchIds ?? []),
    ])
  );
  const looseStackQuizIds = new Set(
    paperBatchIndex
      .filter((b) => !linkedPaperBatchIds.has(b.id))
      .map((b) => b.quizId)
  );

  const createPaperAssignment = async (
    meta: QuizMetadata,
    data: QuizData,
    {
      batchId,
      periodNames,
      pool,
      resolved,
    }: {
      batchId: string;
      periodNames: string[];
      pool: { plc: Plc; groupId: string } | null;
      /** The bank pools the sheets drew from; the session grades against the same questions. */
      resolved?: ResolvedQuizAssignment | null;
    }
  ): Promise<string> => {
    const behavior = getQuizBehavior(meta);
    const plc = pool ? buildPlcLinkage(pool.plc) : undefined;
    // Bank pulls freeze their pools into a Drive copy, as an online assign does.
    const bankSlots = resolved?.sessionSlots.length
      ? resolved.sessionSlots
      : undefined;
    const resolvedDriveFileId =
      resolved && bankSlots
        ? await saveDriveSnapshot({
            ...data,
            questions: resolved.questions,
            stimuli: resolved.stimuli,
            bankSlots: undefined,
            order: undefined,
          })
        : undefined;
    const frozenDriveFileId = resolvedDriveFileId
      ? undefined
      : await freezeForAssign(data);
    const questions =
      resolved && bankSlots ? resolved.questions : data.questions;
    const stimuli = resolved && bankSlots ? resolved.stimuli : data.stimuli;
    const { id } = await createAssignment(
      {
        id: meta.id,
        title: meta.title,
        driveFileId: resolvedDriveFileId ?? meta.driveFileId,
        questions,
        ...(stimuli ? { stimuli } : {}),
      },
      {
        sessionMode: 'student',
        // Paper has no clock and no tab (plan Q33).
        sessionOptions: {
          ...behavior.sessionOptions,
          speedBonusEnabled: false,
          streakBonusEnabled: false,
          tabWarningsEnabled: false,
        },
        attemptLimit: 1,
        ...(periodNames.length > 0
          ? { periodName: periodNames[0], periodNames }
          : {}),
        ...(plc && pool ? { plc } : {}),
        ...(frozenDriveFileId ? { frozenDriveFileId } : {}),
        ...(resolvedDriveFileId ? { resolvedDriveFileId } : {}),
      },
      // No classIds and paused: never a live door for students.
      {
        ...kindTag,
        initialStatus: 'paused',
        paperBatchId: batchId,
        ...(bankSlots ? { bankSlots } : {}),
        ...(plc && pool ? { plcPoolSyncGroupId: pool.groupId } : {}),
      }
    );
    createdPaperIdsRef.current.add(id);
    return id;
  };
  const [paperOcr, setPaperOcr] = useState<{
    quiz: QuizData;
    meta: QuizMetadata;
  } | null>(null);
  const [answerKeyFill, setAnswerKeyFill] = useState<{
    quiz: QuizData;
    meta: QuizMetadata;
  } | null>(null);
  // Quiz whose own publish is in flight; its canonical bump is not a peer edit.
  const [savingQuizId, setSavingQuizId] = useState<string | null>(null);

  // Auto-pull teammates' published versions into clean local replicas (same
  // rule the PLC library uses); an open editor routes to a conflict prompt.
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
    shareWithPlcTargets,
    setShareWithPlcTargets,
    handleStopSharingPlc,
    onShareWithPlc,
    onBulkShareWithPlc,
    onConfirmShareWithPlc,
    onConfirmSharePlcResults,
  } = useQuizPlcShare({
    user,
    plcs,
    banks,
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
  });

  const setView = useCallback(
    (view: QuizConfig['view']) => {
      updateWidget(widget.id, { config: { ...config, view } });
    },
    [updateWidget, widget.id, config]
  );

  // Shared and District library banks open read-only, the same way district quiz copies do.
  const previewBankSource = async (source: BankSource) => {
    setLoadingQuizData(true);
    try {
      const content = await loadBankContent(source);
      setLoadedQuizFileId(null);
      setLoadedQuizData({
        id: content.id,
        title: content.title || source.title,
        questions: content.questions,
        ...(content.stimuli ? { stimuli: content.stimuli } : {}),
        createdAt: 0,
        updatedAt: 0,
      });
      setView('preview');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Could not open that bank.',
        'error'
      );
    } finally {
      setLoadingQuizData(false);
    }
  };

  const loadQuiz = useCallback(
    async (
      meta: QuizMetadata,
      refine?: (data: QuizData) => Promise<QuizData>,
      quiet = false
    ): Promise<QuizData | null> => {
      setLoadingQuizData(true);
      if (!quiet) setDataError(null);
      try {
        const loaded = await loadQuizData(meta.driveFileId);
        const data = refine ? await refine(loaded) : loaded;
        setLoadedQuizData(data);
        setLoadedQuizFileId(meta.driveFileId);
        return data;
      } catch (err) {
        if (quiet) throw err;
        const msg = err instanceof Error ? err.message : 'Failed to load quiz';
        setDataError(msg);
        addToast(msg, 'error');
        return null;
      } finally {
        setLoadingQuizData(false);
      }
    },
    [loadQuizData, addToast, setLoadedQuizData]
  );

  // A live tour can open one of the teacher's quizzes in the editor.
  useTourMaterialEditor(widget.id, 'quiz', editingQuiz?.id, (itemId) => {
    const meta = quizzes.find((q) => q.id === itemId);
    if (!meta) return;
    void loadQuiz(meta).then((data) => {
      if (!data) return;
      setEditingQuiz(data);
      setEditingMeta(meta);
    });
  });

  // Previews show one sample attempt, so bank slots become drawn questions.
  const withSampleBankDraw = useCallback(
    async (data: QuizData): Promise<QuizData> => {
      if (!quizHasBankSlots(data)) return data;
      try {
        return sampleQuizDraw(data, await loadBankContentsForQuiz(data));
      } catch (err) {
        if (err instanceof BankSlotResolutionError) {
          for (const problem of err.problems)
            addToast(problem.message, 'error');
        } else {
          logError('QuizWidget.preview.sampleBankDraw', err, {
            quizId: data.id,
          });
          addToast('Could not load the question banks for this quiz.', 'error');
        }
        return data;
      }
    },
    [loadBankContentsForQuiz, addToast]
  );

  // A copy of the questions as assigned, so editing the quiz later can't re-score the assignment.
  const freezeForAssign = useCallback(
    async (data: QuizData): Promise<string | undefined> => {
      if (quizHasBankSlots(data)) return undefined;
      try {
        return await saveDriveSnapshot(data);
      } catch (err) {
        // Assigning still works; it grades against the live quiz as before.
        logError('QuizWidget.assignment.freezeQuiz', err, { quizId: data.id });
        return undefined;
      }
    },
    [saveDriveSnapshot]
  );

  // Frozen assignments grade against their Drive copy, under today's answer keys.
  const loadAnswerKeyQuiz = useCallback(
    (
      meta: QuizMetadata,
      assignment:
        | Pick<QuizAssignment, 'resolvedDriveFileId' | 'frozenDriveFileId'>
        | undefined,
      quiet = false
    ): Promise<QuizData | null> => {
      const frozenId = assignmentFrozenFileId(assignment);
      if (!frozenId || frozenId === meta.driveFileId) {
        return loadQuiz(meta, undefined, quiet);
      }
      return loadQuiz(
        { ...meta, driveFileId: frozenId },
        (frozen) =>
          withCurrentAnswerKeys(
            frozen,
            meta.driveFileId,
            { loadQuizData, loadBankContentsForQuiz },
            keyFixOptionsFor(assignment)
          ),
        quiet
      );
    },
    [loadQuiz, loadQuizData, loadBankContentsForQuiz]
  );

  // A frozen paper assignment scans and reprints against its copy; bank-draw hybrids and unfrozen ones use the library quiz.
  const loadPaperQuizUsed = (assignment: QuizAssignment, meta: QuizMetadata) =>
    loadPaperQuizWithFallback(
      paperFrozenFileId(assignment),
      () => loadAnswerKeyQuiz(meta, assignment, true),
      () => loadQuiz(meta)
    );
  const loadPaperQuiz = async (
    assignment: QuizAssignment,
    meta: QuizMetadata
  ): Promise<QuizData | null> =>
    (await loadPaperQuizUsed(assignment, meta)).quiz;
  // The library quiz stands in for a frozen copy that won't open; say so when it lacks a printed question.
  const warnLibraryFallback = (
    loaded: { quiz: QuizData | null; usedLibrary: boolean },
    batches: readonly PaperBatch[]
  ) => {
    if (
      loaded.quiz &&
      loaded.usedLibrary &&
      quizMissingPrintedQuestions(loaded.quiz, batches)
    )
      addToast(
        'Some questions on these sheets are no longer in this quiz.',
        'info'
      );
  };

  // Publish reads the key without the loading pane, which would unmount the open Publish dialog.
  const loadAnswerKeyQuizQuietly = useCallback(
    async (
      meta: QuizMetadata,
      assignment: Pick<
        QuizAssignment,
        'resolvedDriveFileId' | 'frozenDriveFileId'
      >
    ): Promise<QuizData | null> => {
      try {
        return await loadAssignmentAnswerKeyQuiz(
          meta.driveFileId,
          assignmentFrozenFileId(assignment),
          { loadQuizData, loadBankContentsForQuiz },
          keyFixOptionsFor(assignment)
        );
      } catch (err) {
        addToast(
          err instanceof Error ? err.message : 'Failed to load quiz',
          'error'
        );
        return null;
      }
    },
    [loadQuizData, loadBankContentsForQuiz, addToast]
  );

  // Quiet fetch for the assign modal's lazy question load — must not touch
  // loadingQuizData (the full-pane spinner would unmount QuizManager and the
  // open assign modal with it) or loadedQuizData (which could swap the view).
  const loadQuizQuietly = useCallback(
    async (meta: QuizMetadata): Promise<QuizData | null> => {
      try {
        return await loadQuizData(meta.driveFileId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load quiz';
        addToast(msg, 'error');
        return null;
      }
    },
    [loadQuizData, addToast]
  );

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

  // A changed "answer any N" count can reach the quiz's existing assignments.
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
            // Frozen assignments grade against their copy, under today's keys.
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
          // Each session takes its new count last, so a retry picks up only what didn't finish.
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

  /**
   * Phase 2 — merge N selected quizzes into a brand-new quiz. Sources stay
   * untouched; the merged quiz gets app-default behavior settings, questions
   * in selection order with fresh ids, and opens in the editor on success.
   * Exact-duplicate questions trigger a keep-both / auto-dedupe choice.
   */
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
        // Fresh ids so questions duplicated across sources can't collide.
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

  // Drop any pending import-setup prompt when the QuizWidget unmounts.
  // Without this, removing the widget while the modal is open (or before
  // the user clicks Save/Skip/Edit) leaves `pendingAssignmentSetupId`
  // set on DashboardContext indefinitely — the prompt would re-surface
  // the next time any QuizWidget mounts on any board, against an
  // assignment the user already walked away from. Closing the widget is
  // an implicit dismiss. Same applies to the edit-handoff state.
  React.useEffect(() => {
    return () => {
      clearPendingAssignmentSetup();
      clearPendingAssignmentEdit();
    };
  }, [clearPendingAssignmentSetup, clearPendingAssignmentEdit]);

  // Honor an external "open the full settings editor for this assignment"
  // request from another surface (the PLC dashboard's post-import "Edit
  // all settings…" link). We wait until the assignments snapshot
  // surfaces the doc, then open the editor and clear the handoff state
  // so refresh / re-mount doesn't keep re-opening the modal.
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
        // Read-only copy: open the answer check instead of the editor.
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
    [loadQuiz, isDistrictCopy, withSampleBankDraw, setView, claudeReview]
  );

  // Honor a PLC status chip: open my live monitor for that quiz, or open it from the library.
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

  // Auto-load quiz data if we are in monitor view or have an active session, but data is missing
  // This allows for seamless resumption after page reload.
  React.useEffect(() => {
    if (
      !loadedQuizData &&
      !loadingQuizData &&
      // A frozen copy is named on the assignment, so wait for the list before picking the file.
      !assignmentsLoading &&
      quizzes.length > 0 &&
      liveSession &&
      liveSession.status !== 'ended'
    ) {
      // Prioritize the quiz from the live session document itself
      const meta = quizzes.find((q) => q.id === liveSession.quizId);
      const assignment = assignments.find(
        (a) => a.id === liveSession.assignmentId
      );
      // A bank draw needs the bank list to apply today's answer keys.
      if (meta && assignment?.resolvedDriveFileId && bankSourcesLoading) return;
      if (meta) {
        void loadAnswerKeyQuiz(meta, assignment);
      } else if (quizzesLoading === false) {
        // If the session exists but the quiz is not in our library (deleted),
        // we should auto-end the session to avoid being stuck.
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

  // Reveal and scoreboard sync use the session's own quiz (or frozen copy), never one being previewed or edited.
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
    // After an editor save, so the frozen copy picks up the new answer keys.
    () =>
      liveSessionMeta && liveSessionAssignment
        ? loadAnswerKeyQuizQuietly(liveSessionMeta, liveSessionAssignment)
        : Promise.resolve(null)
  );

  // A reopened attempt is scored on resubmit, so it grades with today's answer settings.
  const reopenWithCurrentKey = useReopenWithCurrentKey(
    reopenStudentAttempt,
    liveSession,
    user?.uid,
    () =>
      liveSessionMeta && liveSessionAssignment
        ? loadAnswerKeyQuizQuietly(liveSessionMeta, liveSessionAssignment)
        : Promise.resolve(liveQuizData)
  );

  // The quiz an assignment grades against, without a toast: background syncs fail quietly.
  const loadKeyQuizFor = useCallback(
    (assignment: QuizAssignment): Promise<QuizData | null> => {
      const meta = quizzes.find((q) => q.id === assignment.quizId);
      if (!meta) return Promise.resolve(null);
      return loadAssignmentAnswerKeyQuiz(
        meta.driveFileId,
        assignmentFrozenFileId(assignment),
        { loadQuizData, loadBankContentsForQuiz },
        keyFixOptionsFor(assignment)
      );
    },
    [quizzes, loadQuizData, loadBankContentsForQuiz]
  );

  // Published scores follow grades, resubmits and answer-key edits while the assignment is open.
  const syncedAssignment = config.activeAssignmentId
    ? assignments.find((a) => a.id === config.activeAssignmentId)
    : undefined;
  const syncOn = canAccessFeature('published-score-sync');
  const syncUid = syncOn ? user?.uid : undefined;
  const syncedVisibility = syncedAssignment?.scoreVisibility;
  const syncedPublishedAt = syncedAssignment?.scorePublishedAt;
  const syncedContentAt = quizzes.find(
    (q) => q.id === syncedAssignment?.quizId
  )?.updatedAt;
  // A new object reloads the key quiz: a saved edit or a new publish.
  const publishedSyncVersion = useMemo(
    () => ({
      visibility: syncedVisibility,
      publishedAt: syncedPublishedAt,
      contentAt: syncedContentAt,
    }),
    [syncedVisibility, syncedPublishedAt, syncedContentAt]
  );
  usePublishedScoreSync({
    // Paused while the editor is open, so a half-typed answer never reaches students.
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
      // The instant score and gradebook grade from the server key, so it takes today's settings too.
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

  // After an edit, every published assignment of the quiz regrades in the background.
  const syncPublishedAssignmentsOf = (quizId: string) => {
    const uid = user?.uid;
    if (!uid || !syncOn) return;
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

  // D9: a Quiz-kind session has no scoreboard sync, reveal or podium.
  const liveAssessmentOnly =
    !!liveSession && getAssignmentWidgetKind(liveSession) === 'quiz';
  // A Scoreboard that Follows this Review gets its live scores, and the connection turns sync on.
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
  const connectedScoreboardRef = useRef(connectedScoreboardId);
  // Scoreboards whose teams another widget leads; an unconnected sync leaves them alone.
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
  const takenScoreboardIdsRef = useRef(takenScoreboardIds);
  useLayoutEffect(() => {
    connectedScoreboardRef.current = connectedScoreboardId;
    takenScoreboardIdsRef.current = takenScoreboardIds;
  });
  // The Scoreboard the last sync wrote to, so a switched target syncs at once.
  const lastSyncTargetRef = useRef<string | undefined>(undefined);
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

  // ─── Live Scoreboard Sync ──────────────────────────────────────────────────
  const liveScoreboardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const prevResponsesJsonRef = useRef<string>('');
  // When a scheduled sync is due, so a re-run for another reason keeps it.
  const pendingSyncDueRef = useRef<number | null>(null);
  const creatingScoreboardRef = useRef(false);

  // Use refs for values the effect reads but should not re-trigger on:
  // - configRef: avoids re-triggering when unrelated config fields change
  // - widgetsRef: avoids re-triggering when the scoreboard widget we just wrote is updated
  const configRef = useRef(config);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in effects
  configRef.current = config;
  const widgetsRef = useRef(activeDashboard?.widgets);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in effects
  widgetsRef.current = activeDashboard?.widgets;

  // ClassLink name lookup for SSO `studentRole` joiners. The live scoreboard
  // sync below runs inside a debounced callback that captures the latest
  // map via `byStudentUidRef`, so name resolution stays current without
  // having to make `byStudentUid` a sync trigger.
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
  const byStudentUidRef = useRef(byStudentUid);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  byStudentUidRef.current = byStudentUid;
  // Translated FIB answer keys + served-locale overrides for the live assignment.
  const liveAssignment = config.activeAssignmentId
    ? assignments.find((a) => a.id === config.activeAssignmentId)
    : undefined;
  const fibGradingRef = useRef<FibGradingContext>({});
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  fibGradingRef.current = fibGradingFromAssignment(liveAssignment);

  // ─── Callback for child components to update quiz config ────────────────────
  const handleUpdateQuizConfig = useCallback(
    (updates: Partial<QuizConfig>) => {
      updateWidget(widget.id, {
        config: { ...configRef.current, ...updates },
      });
    },
    [updateWidget, widget.id]
  );

  useEffect(() => {
    if (!scoreboardSyncOn || !liveQuizData || !liveSession) {
      // Reset fingerprint when disabled so re-enabling triggers an immediate sync
      prevResponsesJsonRef.current = '';
      pendingSyncDueRef.current = null;
      return;
    }

    // Compute a fingerprint including answer content to detect changes.
    // First-run detection uses the empty-prev check below. Use studentUid
    // as the row identity since SSO joiners have no `pin` — anonymous
    // joiners' studentUid is their (stable) anon Firebase Auth uid.
    const fingerprint = responses
      .map(
        (r) =>
          `${r.studentUid}:${r.status}:${r.answers.map((a) => `${a.questionId}=${a.answer}@${a.answeredAt ?? 0}+${a.speedBonus ?? 0}`).join(',')}`
      )
      .sort()
      .join('|');

    // Allow first-run when the scoreboard was just enabled (prev is empty) or the connection moved
    const targetMoved = lastSyncTargetRef.current !== connectedScoreboardId;
    lastSyncTargetRef.current = connectedScoreboardId;
    const isFirstRun = prevResponsesJsonRef.current === '' || targetMoved;
    const changed = isFirstRun || fingerprint !== prevResponsesJsonRef.current;
    const pendingDue = pendingSyncDueRef.current;
    if (!changed && pendingDue === null) return;
    prevResponsesJsonRef.current = fingerprint;
    // A sync the last cleanup cancelled is rescheduled for the time it was due.
    const delay = changed
      ? isFirstRun
        ? 500
        : 2000
      : Math.max(0, (pendingDue ?? 0) - Date.now());
    pendingSyncDueRef.current = Date.now() + delay;

    // Debounce the scoreboard update
    if (liveScoreboardTimerRef.current) {
      clearTimeout(liveScoreboardTimerRef.current);
    }

    liveScoreboardTimerRef.current = setTimeout(
      () => {
        pendingSyncDueRef.current = null;
        const currentConfig = configRef.current;
        const scoringMode =
          currentConfig.liveScoreboardScoring ?? 'per-question';
        const pinToName = buildPinToNameMap(
          rosters,
          currentConfig.periodNames ??
            (currentConfig.periodName ? [currentConfig.periodName] : [])
        );
        const connectedId = connectedScoreboardRef.current;
        // A connection never set the mode, so it starts where the settings select shows it.
        const displayMode =
          currentConfig.liveScoreboardMode ??
          (connectedId && Object.keys(pinToName).length > 0 ? 'name' : 'pin');

        // Include ALL responses — joined students appear at 0 score, in-progress
        // get a running score, completed get their final score.
        const allResponses = responses;

        let newTeams: ScoreboardTeam[];
        // A Review game has no running accuracy; it always syncs its points.
        if (scoringMode === 'per-question' && !isGameSession(liveSession)) {
          // Per-question mode: running accuracy — percentage of answered questions
          // scored correctly (not total quiz points). This gives meaningful live
          // feedback before quiz completion, unlike the final score which divides
          // by total points and would show low percentages for students mid-quiz.
          const questions = liveQuizData.questions;
          const gamified = isGamificationActive(liveSession);
          // SSO `studentRole` rows have no `pin` — fall back to studentUid
          // for both the team id and the color hash, and pull names from
          // the ClassLink lookup. `byStudentUidRef.current` is the latest
          // map, captured here so we don't need to wire it as a debounce
          // dependency.
          const ssoNames = byStudentUidRef.current;
          newTeams = allResponses
            .map((r) => {
              // Deduped the same way getEarnedPoints dedupes its numerator —
              // see getMaxAnsweredPoints's doc for why an undeduped sum here
              // deflates the running accuracy on an arrayUnion race.
              const maxAnsweredPoints = getMaxAnsweredPoints(r, questions);
              const earned = getEarnedPoints(
                r,
                questions,
                liveSession,
                fibGradingRef.current
              );
              // When gamification is active, show raw points to avoid >100% values
              const score = gamified
                ? earned
                : maxAnsweredPoints > 0
                  ? Math.round((earned / maxAnsweredPoints) * 100)
                  : 0;
              return { response: r, score };
            })
            .sort((a, b) => b.score - a.score)
            .map(({ response, score }) => {
              const resolvedName = resolveResponseDisplayName(
                response,
                pinToName,
                ssoNames
              );
              const pinModeName = response.pin
                ? `PIN ${response.pin}`
                : resolvedName;
              return {
                id: responseTeamId(response),
                name: displayMode === 'name' ? resolvedName : pinModeName,
                score,
                color:
                  SCOREBOARD_COLORS[
                    responseColorIndex(response, SCOREBOARD_COLORS.length)
                  ],
              };
            });
        } else {
          // Completion mode: uses total quiz points as denominator, so
          // in-progress students show partial scores proportional to
          // what they've answered out of the entire quiz.
          newTeams = buildScoreboardTeams(
            allResponses,
            liveQuizData.questions,
            displayMode,
            pinToName,
            liveSession,
            byStudentUidRef.current,
            fibGradingRef.current
          );
        }

        // Find or create scoreboard widget
        const widgets = widgetsRef.current;
        const existingScoreboard = liveScoreboardTarget(
          widgets,
          connectedId,
          currentConfig.liveScoreboardWidgetId,
          takenScoreboardIdsRef.current,
          widget.id
        );

        // A Scoreboard this Review left (connection moved) drops its LIVE badge.
        for (const w of widgets ?? []) {
          if (
            connectionsOn &&
            w.type === 'scoreboard' &&
            w.id !== existingScoreboard?.id &&
            (w.config as ScoreboardConfig).liveQuizWidgetId === widget.id
          ) {
            updateWidget(
              w.id,
              { config: { ...w.config, liveQuizWidgetId: undefined } },
              { skipHistory: true }
            );
          }
        }

        if (existingScoreboard) {
          // Manual score history no longer matches quiz-built teams.
          const staleHistory = (existingScoreboard.config as ScoreboardConfig)
            .history?.length;
          updateWidget(existingScoreboard.id, {
            config: {
              ...existingScoreboard.config,
              teams: newTeams,
              liveQuizWidgetId: widget.id,
              ...(staleHistory ? { history: [] } : {}),
            },
          });
          if (currentConfig.liveScoreboardWidgetId !== existingScoreboard.id) {
            updateWidget(widget.id, {
              config: {
                ...currentConfig,
                liveScoreboardWidgetId: existingScoreboard.id,
              },
            });
          }
          creatingScoreboardRef.current = false;
        } else if (!creatingScoreboardRef.current) {
          // Guard against creating duplicate scoreboards while addWidget is async
          creatingScoreboardRef.current = true;
          addWidget('scoreboard', {
            config: {
              teams: newTeams,
              layout: 'rows',
              liveQuizWidgetId: widget.id,
            },
          });
          // Reset the lock after a tick so subsequent updates can find and update
          // the newly created scoreboard.
          requestAnimationFrame(() => {
            creatingScoreboardRef.current = false;
          });
        }
      },
      delay // Shorter on first enable
    );

    return () => {
      if (liveScoreboardTimerRef.current) {
        clearTimeout(liveScoreboardTimerRef.current);
      }
    };
    // Only re-trigger on actual data changes (responses) and primitive config flags.
    // config object and activeDashboard.widgets are read via refs to avoid
    // infinite re-trigger cycles (this effect writes to both).
  }, [
    scoreboardSyncOn,
    config.liveScoreboardScoring,
    config.liveScoreboardMode,
    config.liveScoreboardWidgetId,
    connectedScoreboardId,
    connectionsOn,
    config.periodNames,
    config.periodName,
    responses,
    liveQuizData,
    liveSession,
    rosters,
    updateWidget,
    addWidget,
    widget.id,
  ]);

  // Auto-disable live scoreboard when session ends, and clear the LIVE badge
  // when paused. A paused session can be resumed, so we keep the teacher's
  // liveScoreboardEnabled preference — we just drop the "LIVE" badge on the
  // scoreboard widget while the quiz isn't accepting answers.
  useEffect(() => {
    if (!config.liveScoreboardEnabled && !connectedScoreboardId) return;
    // A Quiz widget left with sync on from before stops it; its Scoreboard keeps the scores.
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

  // A Quiz widget never keeps a Scoreboard LIVE, nor does a Review whose sync is off or disconnected.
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

  // ─── Auto-reveal answers for student feedback ─────────────────────────────
  // When showResultToStudent is enabled, auto-reveal answers for questions
  // that have already been advanced past. This ensures students see feedback
  // regardless of the showCorrectOnBoard setting.
  // Also auto-reveals the CURRENT question when entering review phase.
  useEffect(() => {
    if (!liveSession || !liveQuizData) return;
    if (liveSession.status !== 'active') return;

    const shouldReveal =
      (liveSession.showResultToStudent ?? false) ||
      liveSession.questionPhase === 'reviewing';
    if (!shouldReveal) return;

    const questions = liveQuizData.questions;
    // Reveal past questions + current question during review phase
    const upTo = autoRevealCount(
      liveSession,
      sessionQuestionCount(liveSession, questions)
    );
    for (let i = 0; i < upTo; i++) {
      const q = sessionQuestionAt(liveSession, questions, i);
      // A random-number answer differs per student, so the class reveal skips it.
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

  // Declared before the early returns below so the hook runs on every render (rules-of-hooks).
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

  const openArchiveMonitor = async (a: QuizAssignment): Promise<boolean> => {
    // Look up the library quiz metadata so the monitor can load the full
    // answer key from Drive. If the quiz was deleted from the library,
    // we still have the session doc but no way to show the answer key.
    const meta = quizzes.find((q) => q.id === a.quizId);
    if (!meta) {
      addToast(
        'Quiz is no longer in your library — cannot open monitor.',
        'error'
      );
      return false;
    }
    const data = await loadAnswerKeyQuiz(meta, a);
    if (!data) return false;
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
    return true;
  };

  const openArchiveResults = async (a: QuizAssignment): Promise<boolean> => {
    const meta = quizzes.find((q) => q.id === a.quizId);
    if (!meta) {
      addToast(
        'Quiz is no longer in your library — cannot open results.',
        'error'
      );
      return false;
    }
    const data = await loadAnswerKeyQuiz(meta, a);
    if (!data) return false;
    updateWidget(
      widget.id,
      {
        config: {
          ...config,
          view: 'results',
          selectedQuizId: a.quizId,
          selectedQuizTitle: a.quizTitle,
          activeAssignmentId: a.id,
          periodName: a.periodName ?? '',
          periodNames: a.periodNames ?? [],
          teacherName: a.teacherName ?? '',
        },
      },
      { pickItem: true }
    );
    return true;
  };

  // Library page (LIBRARY_PAGE.md L2): opens one assignment's page in this widget.
  useAssignmentPageIntent({
    assignments,
    loading: assignmentsLoading || quizzesLoading,
    open: (a, results) =>
      results ? openArchiveResults(a) : openArchiveMonitor(a),
    onPage: config.view === 'monitor' || config.view === 'results',
  });

  // ─── Guard: not signed in ──────────────────────────────────────────────────
  if (!user) {
    return (
      <ScaledEmptyState
        icon={LogIn}
        title="Sign in required"
        subtitle="Sign in with Google to use the Quiz widget."
      />
    );
  }

  // ─── Guard: no Drive access ────────────────────────────────────────────────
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

  // ─── Loading overlay ───────────────────────────────────────────────────────
  if (loadingQuizData) {
    return (
      <div
        className="flex flex-col items-center justify-center h-full text-slate-400"
        style={{ gap: 'min(12px, 3cqmin)' }}
      >
        <Loader2
          className="animate-spin"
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

  // ─── Views ─────────────────────────────────────────────────────────────────

  const view = config.view ?? 'manager';
  // A handed-over Source waits until no editor, import or live view is open.
  const importHandoff =
    pendingHandoff &&
    view === 'manager' &&
    !editingQuiz &&
    !editingBank &&
    !bankImportOpen
      ? pendingHandoff
      : null;

  // Sheets-API ops here (Picker-selected sheet read + template create) need
  // only the non-sensitive `drive.file` login scope — silent for every
  // signed-in user, NO `spreadsheets`. Interactive preserves the gesture
  // for the rare never-granted-Drive case. The fresh token is forwarded so
  // the template-create call doesn't use useQuiz's stale closure token.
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
            // A retry after a failed move only re-runs the move, never a second save.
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
      // Same row format as a quiz; the parsed questions become a new bank.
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
      // A question bank has no review table of its own, so the test-document
      // tile is offered on the quiz import only.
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

  // Keeps the loaded quiz when the auto-load effect would only read the same file again for the live session.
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
    return <QuizPreview quiz={loadedQuizData} onBack={backToLibrary} />;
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

  // Publish opens on the assign-time on-submit level and Protection.
  const submitResults = canAccessFeature('submit-results-publish')
    ? sharedSubmitResults(publishTargets)
    : {};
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

  // Assign's "Add to the X assignment": the picked classes join an open copy instead of a new one.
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

  const liveTabWarnings = (a: QuizAssignment): QuizAssignment =>
    withLiveTabWarnings(a, liveSession);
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
      // The monitor already holds the live quiz and session; a dialog reads them.
      editContext={
        inline &&
        loadedQuizData &&
        liveSession?.id === target.id &&
        // A per-period session's questions arrive from a second listener.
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
        // Inline, onClose runs only after a save; reload the steps from the saved assignment.
        if (inline) setInlineSettingsRev((n) => n + 1);
        else setEditingAssignment(null);
      }}
      onSave={async (patch, extra) => {
        try {
          // Class targeting must be dual-written to BOTH the assignment
          // doc AND the live session doc (rosterIds/classIds/classId/
          // classPeriodByClassId) so SSO + PIN join keep working after an
          // edit — `updateAssignmentSettings` only mirrors periodNames to
          // the session doc, which would leave `sessionData.rosterIds`
          // stale and break `pinLoginV1`. Route targeting through
          // `setAssignmentRosters` (the same dual-write the create flow
          // uses), and send the remaining settings through
          // `updateAssignmentSettings`.
          // Destructure (rather than delete) so `settingsPatch` is
          // type-narrowed to exclude the targeting fields — a future
          // targeting field added to the patch can't silently leak into
          // `updateAssignmentSettings`.
          // Sync both docs to the Tab warnings value the modal showed (the live session's).
          const {
            rosterIds,
            periodName: _periodName,
            periodNames: _periodNames,
            periodAccessRows,
            ...settingsPatch
          } = syncTabWarningsEdit(
            patch,
            liveTabWarnings(target).sessionOptions?.tabWarningsEnabled,
            target.sessionOptions?.tabWarningsEnabled
          );
          // These are two separate writeBatch.commit()s, not one
          // transaction. To keep the non-atomic window benign, apply the
          // secondary settings FIRST and the class targeting LAST. Targeting
          // (rosterIds/classIds on the session doc, which pinLoginV1 + SSO
          // join read) moves as a single all-or-nothing batch inside
          // setAssignmentRosters, so if its commit fails the assignment
          // keeps its prior targeting intact — students still join with the
          // old classes — and the modal stays open for retry. The only
          // residual inconsistency is updated settings against old
          // targeting, which is harmless. Folding both into one batch
          // (a combined hook method) is a tracked follow-up.
          if (Object.keys(settingsPatch).length > 0) {
            await updateAssignmentSettings(
              target.id,
              settingsPatch,
              settingsPatch.dueAtByRosterId
                ? dueAtByClassIdFromRosters(
                    settingsPatch.dueAtByRosterId,
                    rosters
                  )
                : undefined
            );
          }
          if (rosterIds !== undefined) {
            const selectedRosterIds = new Set(rosterIds);
            const targets = deriveSessionTargetsFromRosters(
              rosters.filter((r) => selectedRosterIds.has(r.id))
            );
            // Per-period rows ride the targeting batch so a class and its row move together.
            const previousIds = previousRosterIdsFor(target, rosters);
            const uncheckedRosters = rosters.filter(
              (r) => previousIds.includes(r.id) && !selectedRosterIds.has(r.id)
            );
            const removedRosterNames = uncheckedRosters.map((r) => r.name);
            await setAssignmentRosters(
              target.id,
              targets,
              periodAccessRows,
              removedRosterNames,
              uncheckedRosterClassIds(uncheckedRosters)
            );
          }
          // Modifications save the way the Assignments hub edits them: the assignment and each student's copy.
          if ((extra?.overridesByKey || extra?.classes) && user?.uid) {
            const saved = assignments.find((a) => a.id === target.id) ?? target;
            const row = quizAssignmentRow(
              saved,
              new Map(rosters.map((r) => [r.id, r.name]))
            );
            const classIds = rosterIds ?? previousRosterIdsFor(saved, rosters);
            const next = {
              ...assignmentRowToTargetingValue(row),
              ...(extra.overridesByKey
                ? { overridesByKey: extra.overridesByKey }
                : {}),
            };
            const previousClassIds = saved.studentTargetClassIds ?? [];
            // Narrowed classes save their picks; the class-wide path would re-target the whole class.
            const mixedClasses =
              saved.targetMode !== 'students' &&
              (extra.classes ??
                (previousClassIds.length > 0
                  ? {
                      classIds,
                      studentsByClass: savedStudentsByClass(saved, rosters),
                    }
                  : undefined));
            const result = await saveTargetingEdit(
              row,
              user.uid,
              next,
              {
                rosters: rosters.filter((r) => classIds.includes(r.id)),
                selectedRosterIds: classIds,
              },
              mixedClasses
                ? {
                    previousClassIds,
                    current: expandMixedTargeting(next, mixedClasses, rosters, {
                      useRosterDefaults: false,
                    }),
                  }
                : undefined
            );
            if (result.skipped.length > 0)
              addToast(
                t('assignmentsHub.detail.editSkipped', {
                  defaultValue:
                    '{{count}} student(s) could not be saved to this assignment.',
                  count: result.skipped.length,
                }),
                'warning'
              );
          }
          addToast('Assignment settings saved.', 'success');
          if (!inline) setEditingAssignment(null);
        } catch (err) {
          addToast(
            err instanceof Error ? err.message : 'Failed to save settings',
            'error'
          );
          // Re-throw so the modal's handleAssign sees the failure and
          // skips its onClose() — keeping the modal open with the
          // user's edits intact so they can retry. Without this,
          // toast appears, modal disappears, edits are lost.
          throw err;
        }
      }}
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
        onSaveBatch={async (batch) => {
          const { pick } = printedQueue.groups[0];
          await savePrintedCopyBatch(user.uid, printedQueue.assignmentId, {
            ...batch,
            // A question subset grades only the questions this copy printed.
            ...(pick.questionIds && !batch.versions
              ? {
                  versions: [
                    {
                      label: '',
                      servedQuestionIds: pick.questionIds,
                      swaps: {},
                    },
                  ],
                }
              : {}),
            printedGroup: pick.blank
              ? paperCopiesRecord(batch)
              : printedGroupRecord(pick),
          });
        }}
        onClose={() => {
          // Functional, so copies queued while this dialog was open stay queued.
          setPrintedQueue((prev) =>
            prev && prev.groups.length > 1
              ? { ...prev, groups: prev.groups.slice(1) }
              : null
          );
          // The last dialog of a single-entry queue hands over to the reprint.
          if (printedQueue.groups.length === 1 && printedQueue.then)
            setPaperGroupReprint(printedQueue.then);
        }}
        onError={(message) => addToast(message, 'error')}
      />
    );
  const assignmentSettingsModal = editingAssignment
    ? renderAssignmentSettings(editingAssignment, false)
    : null;

  const deleteQuizAssignment = async (a: QuizAssignment): Promise<boolean> => {
    try {
      const hadColumn = await sessionHasToolColumn('quiz', a.id);
      await deleteAssignment(a.id);
      addToast('Assignment deleted.', 'success');
      if (hadColumn) {
        await offerToolColumnRemoval({
          functions,
          sessionId: a.id,
          showConfirm,
          addToast,
        });
      }
      return true;
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to delete',
        'error'
      );
      return false;
    }
  };

  // ADR 0018 (`assignment-page`): the monitor and the results are one page with a Students / Results switch (P1).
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
  /** W3/P3: the whole-assignment items that work from the page; the row's ⋯ keeps the rest. */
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
    // NOTE: responses here come from the teacher's current quiz_sessions/{uid} document.
    // This means results are only available while the session data is in Firestore
    // (immediately after or during a session). Historical sessions are not yet persisted
    // separately; config.resultsSessionId is reserved for future per-session history.
    const activeAssignmentId = config.activeAssignmentId;
    const activeAssignment = activeAssignmentId
      ? assignments.find((a) => a.id === activeAssignmentId)
      : undefined;
    return (
      <>
        <QuizResults
          key={`${config.activeAssignmentId ?? 'none'}-${resultsEnterToken}`}
          quiz={loadedQuizData}
          onSaveRubric={async (rubric) => {
            const meta =
              quizzes.find((m) => m.id === config.selectedQuizId) ??
              quizzes.find((m) => m.id === loadedQuizData.id);
            if (!meta || !user)
              throw new Error('This quiz is not in your library.');
            // Edit the library quiz file itself, not the graded copy, which may hold drawn bank questions.
            const stored = await loadQuizData(meta.driveFileId);
            const inQuiz = applyRubricEdit(stored.questions, rubric);
            const shownNow = applyRubricEdit(loadedQuizData.questions, rubric);
            const requiredTotal =
              inQuiz.requiredTotal ?? shownNow.requiredTotal;
            if (requiredTotal !== undefined)
              throw new Error(
                `Both versions of this rubric must total ${requiredTotal} points.`
              );
            const before = inQuiz.before ?? shownNow.before;
            const frozenCopies = {
              load: loadQuizData,
              save: saveDriveSnapshot,
            };
            // The open assignment's frozen copy grades it on reload and publish, so it takes the edit first.
            const activeFrozenId = assignmentFrozenFileId(activeAssignment);
            if (before && activeFrozenId && activeFrozenId !== meta.driveFileId)
              await writeRubricToFrozenCopy(
                activeFrozenId,
                rubric,
                frozenCopies
              );
            if (inQuiz.changed) {
              await saveQuiz(
                {
                  ...stored,
                  questions: inQuiz.questions,
                  updatedAt: Date.now(),
                },
                meta.driveFileId
              );
            }
            const libraryIds = new Set([
              ...inQuiz.libraryIds,
              ...shownNow.libraryIds,
            ]);
            setLoadedQuizData((prev) =>
              prev
                ? {
                    ...prev,
                    questions: applyRubricEdit(prev.questions, rubric)
                      .questions,
                  }
                : prev
            );
            // Every other assignment of this quiz, ended or frozen, follows the new total.
            const peersOk = before
              ? await refreshRubricPeers(assignments, {
                  quizId: meta.id,
                  libraryDriveFileId: meta.driveFileId,
                  activeAssignmentId: config.activeAssignmentId,
                  teacherUid: user.uid,
                  rubric,
                  before,
                  frozenCopies,
                  // Throws instead of a toast per peer; one combined failure shows below.
                  loadGradingQuiz: (a) =>
                    loadAssignmentAnswerKeyQuiz(
                      meta.driveFileId,
                      assignmentFrozenFileId(a),
                      { loadQuizData, loadBankContentsForQuiz },
                      keyFixOptionsFor(a)
                    ),
                })
              : true;
            const { kept: libraryKept } = await updateLibraryRubrics(
              [...libraryIds],
              rubric,
              before,
              {
                get: (id) => getRubricDoc(user.uid, id),
                save: (next) => saveRubricDoc(user.uid, next),
              }
            );
            if (!peersOk) throw new RubricSavedError(RUBRIC_SCORES_FAILED);
            addToast(
              libraryKept
                ? 'Rubric saved to this quiz. Your library copy has newer edits, so it was left as is.'
                : 'Rubric saved.',
              'success'
            );
          }}
          onAttachRubric={
            canAccessFeature('rubric-attach-after-assign') &&
            liveSession &&
            user?.uid === liveSession.teacherUid
              ? async (questionId, picked) => {
                  const meta =
                    quizzes.find((m) => m.id === config.selectedQuizId) ??
                    quizzes.find((m) => m.id === loadedQuizData.id);
                  if (!meta)
                    throw new Error('This quiz is not in your library.');
                  const question = loadedQuizData.questions.find(
                    (q) => q.id === questionId
                  );
                  if (!question)
                    throw new Error("Couldn't attach this rubric. Try again.");
                  const rubric = fitRubricToPoints(
                    picked,
                    question.points ?? 1
                  );
                  if (!rubric)
                    throw new Error('A rubric needs a whole number of points.');
                  const attach = <Q extends QuizQuestion>(qs: Q[]) =>
                    attachRubricToQuestion(
                      qs,
                      questionId,
                      (q) => ({
                        ...q,
                        rubricId: rubric.id,
                        rubricSnapshot: rubric,
                      }),
                      rubric.id
                    );
                  if (config.activeAssignmentId && !activeAssignment)
                    throw new Error("Couldn't attach this rubric. Try again.");
                  // The frozen copy grades this assignment; an older assignment without one grades on the library quiz.
                  const frozenId = assignmentFrozenFileId(activeAssignment);
                  const gradingFileId =
                    frozenId && frozenId !== meta.driveFileId
                      ? frozenId
                      : undefined;
                  if (
                    !gradingFileId &&
                    (isDistrictLinkedCopy(meta) || meta.sync)
                  )
                    throw new Error(
                      'A rubric cannot be attached to this assignment.'
                    );
                  // Served first: a failed Drive save leaves Attach showing, and the retry replaces it.
                  await attachRubricToSession({
                    sessionId: liveSession.id,
                    questionId,
                    rubric,
                  });
                  const fileId = gradingFileId ?? meta.driveFileId;
                  const stored = await loadQuizData(fileId);
                  const edit = attach(stored.questions);
                  if (edit.changed) {
                    if (gradingFileId) {
                      const saved = await saveDriveSnapshot(
                        { ...stored, questions: edit.questions },
                        gradingFileId
                      );
                      if (saved !== gradingFileId)
                        throw new Error(
                          'Failed to upload quiz content to Drive'
                        );
                    } else {
                      await saveQuiz(
                        {
                          ...stored,
                          questions: edit.questions,
                          updatedAt: Date.now(),
                        },
                        meta.driveFileId
                      );
                    }
                  }
                  setLoadedQuizData((prev) =>
                    prev
                      ? { ...prev, questions: attach(prev.questions).questions }
                      : prev
                  );
                  addToast('Rubric attached.', 'success');
                }
              : undefined
          }
          paperSheetsEnabled={paperSheets.enabled}
          responses={responses}
          config={config}
          onBack={backToLibrary}
          pageViews={pageViews('results')}
          tabWarningsEnabled={liveSession?.tabWarningsEnabled ?? true}
          session={liveSession}
          paperCopyBatchIds={
            printedVersionsOn ? activeAssignment?.paperCopyBatchIds : undefined
          }
          onDeleteResponse={removeStudent}
          onUnlockResultsForStudent={unlockResultsForStudent}
          onReopenStudent={reopenWithCurrentKey}
          onUnlockTabLockedStudent={unlockStudentAttempt}
          onSubmitStudent={submitForStudent}
          onPlcSheetUrlReplaced={async (newUrl) => {
            // After QuizResults regenerates a stale PLC sheet (404
            // recovery), replace the URL on this widget's config so future
            // exports don't re-trigger the regenerate dance, AND on the
            // active assignment doc so other consumers (assignment list,
            // settings modal, copy-to-clipboard menu) see the live URL.
            updateWidget(widget.id, {
              config: { ...config, plcSheetUrl: newUrl },
            });
            if (config.activeAssignmentId && activeAssignment?.plc) {
              try {
                // Persist the full PlcLinkage with the new sheetUrl —
                // Firestore replaces the entire `plc` field on update, so
                // we have to carry every other field through to avoid
                // wiping the linkage.
                await updateAssignmentSettings(config.activeAssignmentId, {
                  plc: { ...activeAssignment.plc, sheetUrl: newUrl },
                });
              } catch (err) {
                console.error(
                  '[QuizWidget] Failed to persist regenerated PLC URL on assignment:',
                  err
                );
              }
            }
          }}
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
    // M17 E2 F2: resolve the active assignment's per-student overrides so
    // RosterList can honor per-student tab-warning-threshold accommodations.
    const monitorActiveAssignment = config.activeAssignmentId
      ? assignments.find((a) => a.id === config.activeAssignmentId)
      : undefined;
    // View-only assignments never collect responses — show a notice instead
    // of the live monitor. The mode is frozen at creation, so any session
    // that arrives here as view-only stays that way for its entire life.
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
          <button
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
            className="inline-flex items-center rounded-lg bg-brand-blue-primary hover:bg-brand-blue-dark text-white font-bold shadow-xs transition-colors"
            style={{
              marginTop: 'min(8px, 2cqmin)',
              gap: 'min(6px, 1.5cqmin)',
              paddingInline: 'min(12px, 3cqmin)',
              paddingBlock: 'min(8px, 2cqmin)',
              fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Back to library
          </button>
        </div>
      );
    }

    if (!loadedQuizData) {
      return (
        <div
          className="flex flex-col items-center justify-center h-full text-slate-400"
          style={{ gap: 'min(12px, 3cqmin)' }}
        >
          <Loader2
            className="animate-spin"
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
            // "End" now deactivates at the assignment level so the URL
            // dies but responses are preserved. Confirmation happens inside
            // QuizLiveMonitor.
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
          onBack={() => {
            // Navigate back to the In Progress tab without ending the quiz.
            // The assignment stays active/paused — students are unaffected.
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

  // Default: manager view (with editor modal rendered as sibling)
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
                  crossOutOn: canAccessFeature('quiz-cross-out'),
                  timeLimitOn: canAccessFeature(QUIZ_TIME_LIMIT_FEATURE),
                  readAloudOn: canAccessFeature('quiz-read-aloud'),
                  stimulusQuotesOn: canAccessFeature('quiz-stimulus-quotes'),
                })}
            tabAwayTimerOn={canAccessFeature('tab-away-timer')}
            versions={studentView.versions}
            initialVersionId={studentView.initialVersionId}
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
            ? async (meta) => {
                const data = await loadQuiz(meta);
                if (!data) return;
                // Bank pulls resolve now, so every sheet prints its own draw.
                let resolved: ResolvedQuizAssignment | null = null;
                if (quizHasBankSlots(data)) {
                  try {
                    resolved = resolveQuizAssignment(
                      data,
                      await loadBankContentsForQuiz(data)
                    );
                  } catch (err) {
                    addToast(bankLoadErrorMessage(err), 'error');
                    return;
                  }
                }
                setPaperPrintMeta(meta);
                setPaperPrintResolved(resolved);
                setPaperPrintQuiz(data);
              }
            : undefined
        }
        onImportPaperResponses={
          paperSheets.enabled && !isReview && user?.uid
            ? async (assignment, opts) => {
                const meta = paperAssignmentMeta(assignment);
                const loaded = await loadPaperQuizUsed(assignment, meta);
                const data = loaded.quiz;
                if (!data) return;
                const copyIds = assignment.paperCopyBatchIds ?? [];
                const batches = (
                  await listPaperBatchesForQuiz(user.uid, meta.id)
                )
                  // An assignment that took scans before Paper cards has no batch of its own; never offer another's.
                  .filter((b) =>
                    opts?.copies
                      ? copyIds.includes(b.id) ||
                        // Scans from before Paper cards stay importable once copies are printed.
                        (!!assignment.hasPaperResponses &&
                          !assignment.paperBatchId &&
                          !linkedPaperBatchIds.has(b.id))
                      : assignment.paperBatchId
                        ? b.id === assignment.paperBatchId ||
                          // A paper assignment's blank copies scan in with its own stack.
                          (!!assignment.paper && copyIds.includes(b.id))
                        : copyIds.length
                          ? copyIds.includes(b.id)
                          : !linkedPaperBatchIds.has(b.id)
                  )
                  .sort(
                    (a, b) =>
                      importStackOrder(a, assignment) -
                      importStackOrder(b, assignment)
                  );
                warnLibraryFallback(loaded, batches);
                setPaperImport({ quiz: data, meta, batches, assignment });
              }
            : undefined
        }
        onReprintPaperSheets={
          paperUid
            ? async (assignment, opts) => {
                const loaded = await loadPaperQuizUsed(
                  assignment,
                  paperAssignmentMeta(assignment)
                );
                const data = loaded.quiz;
                if (!data) return;
                const stacks = await listPaperBatchesForQuiz(
                  paperUid,
                  assignment.quizId
                );
                warnLibraryFallback(
                  loaded,
                  stacks.filter(
                    (b) =>
                      b.id === assignment.paperBatchId ||
                      (assignment.paperCopyBatchIds ?? []).includes(b.id)
                  )
                );
                const copyIds = assignment.paperCopyBatchIds ?? [];
                // Blank copies have no students to print again.
                const copies = stacks.filter(
                  (b) => copyIds.includes(b.id) && !b.printedGroup?.blank
                );

                const unprinted = opts?.copies
                  ? unprintedCopyPicks(assignment.paperCopyGroups, copies)
                  : [];
                const index = paperAssignmentMeta(assignment).translations;
                if (unprinted.length > 0) {
                  const resolved = await frozenBankPools(assignment);
                  if (resolved === false) return;
                  await queuePrintedGroups(
                    assignment.id,
                    data,
                    unprinted,
                    index,
                    await reprintGroupsFor(data, copies, index),
                    resolved
                  );
                  return;
                }
                if (
                  copyIds.length > 0 &&
                  (opts?.copies || !assignment.paperBatchId)
                ) {
                  const groups = await reprintGroupsFor(data, copies, index);
                  if (groups.length > 0) setPaperGroupReprint(groups);
                  else
                    addToast('Could not find these response sheets.', 'error');
                  return;
                }
                const batch = stacks.find(
                  (b) => b.id === assignment.paperBatchId
                );
                if (batch)
                  setPaperReprint({
                    quiz: data,
                    batch,
                    writtenOnly: !!assignment.writtenOnPaper,
                  });
                else addToast('Could not find these response sheets.', 'error');
              }
            : undefined
        }
        onImportLooseStack={
          paperUid
            ? async (meta) => {
                const data = await loadQuiz(meta);
                if (!data) return;
                const batches = (
                  await listPaperBatchesForQuiz(paperUid, meta.id)
                ).filter((b) => !linkedPaperBatchIds.has(b.id));
                setPaperImport({ quiz: data, meta, batches, assignment: null });
              }
            : undefined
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
        onResults={async (meta) => {
          const a = latestArchivedAssignment(kindAssignments, meta.id);
          if (!a) {
            addToast('This quiz has no finished assignment yet.', 'info');
            return;
          }
          const data = await loadAnswerKeyQuiz(meta, a);
          if (!data) return;
          updateWidget(
            widget.id,
            {
              config: {
                ...config,
                view: 'results',
                selectedQuizId: a.quizId,
                selectedQuizTitle: a.quizTitle,
                activeAssignmentId: a.id,
                periodName: a.periodName ?? '',
                periodNames: a.periodNames ?? [],
                teacherName: a.teacherName ?? '',
              },
            },
            { pickItem: true }
          );
        }}
        onShare={linkShare.onShare}
        onShareWithPlc={onShareWithPlc}
        onBulkShareWithPlc={onBulkShareWithPlc}
        onMergeQuizzes={handleMergeQuizzes}
        onCreateViewOnlyShare={linkShare.onCreateViewOnlyShare}
        onDelete={quizDelete.onDelete}
        onDuplicate={(meta) => void quizDuplicate.duplicate(meta)}
        isDuplicating={quizDuplicate.isDuplicating}
        onBulkDelete={quizDelete.onBulkDelete}
        // ─── Archive tab ─────────────────────────────────────────────────────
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
        // ─── Banks tab ───────────────────────────────────────────────────────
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
        onArchiveStart={async (a) => {
          // Block start if no class periods are selected; a Staff assignment has none by design.
          const periods = a.periodNames ?? (a.periodName ? [a.periodName] : []);
          if (periods.length === 0 && !(await isStaffQuizAssignment(a))) {
            addToast(
              'Select at least one class period before starting. Open Settings to add periods.',
              'error'
            );
            setEditingAssignment(a);
            return;
          }
          // Resume the paused assignment, then open the monitor view.
          const meta = quizzes.find((q) => q.id === a.quizId);
          if (!meta) {
            addToast(
              'Quiz is no longer in your library — cannot start.',
              'error'
            );
            return;
          }
          const data = await loadAnswerKeyQuiz(meta, a);
          if (!data) return;
          try {
            await resumeAssignment(a.id);
          } catch (err) {
            addToast(
              err instanceof Error ? err.message : 'Failed to resume',
              'error'
            );
            return;
          }
          // Only a paused assignment that was opened before is a resume; a first start stays silent.
          if (a.openedAt != null) addToast('Assignment resumed.', 'success');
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
        }}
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
                  // Re-posting an existing assignment: the assignment doc keeps
                  // rosterIds (not classIds), so resolve its ClassLink classes
                  // from the rosters to drive the Item D auto-target lookup.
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
        onArchivePauseResume={async (a) => {
          try {
            if (a.status === 'paused') {
              await resumeAssignment(a.id);
              addToast('Assignment resumed.', 'success');
            } else if (a.status === 'active') {
              await pauseAssignment(a.id);
              addToast('Assignment paused.', 'success');
            }
          } catch (err) {
            addToast(
              err instanceof Error ? err.message : 'Failed to update status',
              'error'
            );
          }
        }}
        onArchiveDeactivate={async (a) => {
          // Branch the success / failure copy on the assignment's frozen
          // mode — view-only shares haven't collected anything to "preserve"
          // and "Assignment" is the wrong noun for a tracked link.
          const isViewOnlyAssignment = a.mode === 'view-only';
          try {
            await deactivateAssignment(a.id);
            addToast(
              isViewOnlyAssignment
                ? 'Share ended.'
                : 'Assignment deactivated. Responses preserved.',
              'success'
            );
          } catch (err) {
            addToast(
              err instanceof Error
                ? err.message
                : isViewOnlyAssignment
                  ? 'Failed to end share'
                  : 'Failed to deactivate',
              'error'
            );
          }
        }}
        onArchiveReopen={async (a) => {
          const isViewOnlyAssignment = a.mode === 'view-only';
          try {
            await reopenAssignment(a.id);
            addToast(
              isViewOnlyAssignment
                ? 'Share reactivated.'
                : "Reopened and paused. Students can't submit until you start it.",
              'success'
            );
          } catch (err) {
            addToast(
              err instanceof Error
                ? err.message
                : isViewOnlyAssignment
                  ? 'Failed to reactivate share'
                  : 'Failed to reopen',
              'error'
            );
          }
        }}
        onArchiveDeleteMany={async (list) => {
          const columns: string[] = [];
          const results = await Promise.allSettled(
            list.map(async (a) => {
              const hadColumn = await sessionHasToolColumn('quiz', a.id);
              await deleteAssignment(a.id);
              if (hadColumn) columns.push(a.id);
            })
          );
          // The deletes already happened, so a failed column offer never counts against them.
          try {
            await offerToolColumnsRemoval({
              functions,
              sessionIds: columns,
              showConfirm,
              addToast,
            });
          } catch (err) {
            logError('bulkDelete.toolColumns', err);
          }
          return results.filter((r) => r.status === 'rejected').length;
        }}
        onArchiveDelete={async (a) => {
          await deleteQuizAssignment(a);
        }}
        syncedGroups={syncedGroups}
        onPullSyncedQuiz={async (quiz) => {
          try {
            await pullSyncedQuiz(quiz);
            addToast('Quiz updated to latest version.', 'success');
          } catch (err) {
            logError('Widget.onPullSyncedQuiz', err, {
              quizId: quiz.id,
              syncGroupId: quiz.sync?.groupId ?? null,
            });
            addToast(
              err instanceof Error
                ? err.message
                : 'Failed to pull synced quiz.',
              'error'
            );
          }
        }}
        onDetachSyncedQuiz={async (quiz) => {
          try {
            await detachSyncedQuiz(quiz);
            addToast('Stopped syncing.', 'success');
          } catch (err) {
            logError('Widget.onDetachSyncedQuiz', err, {
              quizId: quiz.id,
              syncGroupId: quiz.sync?.groupId ?? null,
            });
            addToast(
              err instanceof Error ? err.message : 'Failed to stop syncing.',
              'error'
            );
          }
        }}
        onSyncAssignment={async (a) => {
          try {
            const quizMeta = quizzes.find((q) => q.id === a.quizId);
            // Only District library copies get this check; a failed check never blocks the sync.
            const { removed, responseCount } = await previewSyncRemovals(a.id, {
              linkedCopy: !!quizMeta && isDistrictCopy(quizMeta),
            }).catch((err: unknown) => {
              logError('Widget.onSyncAssignment.preview', err, {
                assignmentId: a.id,
              });
              return { removed: [] as string[], responseCount: 0 };
            });
            if (responseCount > 0) {
              const ok = await showConfirm(
                `The latest version drops ${removed.length} ${removed.length === 1 ? 'question' : 'questions'} that ${responseCount} ${responseCount === 1 ? 'student has' : 'students have'} already answered. Syncing removes those questions from this assignment. Sync anyway?`,
                {
                  title: 'Questions removed',
                  variant: 'warning',
                  confirmLabel: 'Sync anyway',
                }
              );
              if (!ok) return;
            }
            const result = await syncAssignmentToLatest(a.id);
            if (!result.updated) {
              addToast('Assignment is already at the latest version.', 'info');
              return;
            }
            const tagSummary =
              result.taggedResponseCount > 0
                ? ` ${result.taggedResponseCount} prior response${result.taggedResponseCount === 1 ? '' : 's'} tagged.`
                : '';
            addToast(`Assignment synced.${tagSummary}`, 'success');
          } catch (err) {
            logError('Widget.onSyncAssignment', err, {
              assignmentId: a.id,
              syncGroupId: a.sync?.groupId ?? null,
            });
            addToast(
              err instanceof Error ? err.message : 'Failed to sync assignment.',
              'error'
            );
          }
        }}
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
          // A synced quiz publishes a new version to its PLC on every save, so
          // that path keeps an explicit Save.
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
            // Only finished wording: an autosave can catch a half-typed choice.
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
          onSave={async (updated, behavior) => {
            const isNew = !editingMeta;
            setSavingQuizId(editingMeta?.id ?? null);
            try {
              const saved = await saveQuiz(
                updated,
                editingMeta?.driveFileId,
                behavior
              );
              // Adopt what was written. Without this a new quiz keeps saving
              // with no drive file id, so every retitled autosave orphans a file.
              setEditingMeta(saved);
              setLoadedQuizFileId(saved.driveFileId ?? null);
              latestSavedQuiz.current = updated;
              // Keep every PLC library row for this quiz in step with what was published.
              if (saved.sync && plcs.length > 0) {
                const published = getQuizBehavior(saved);
                void mirrorPlcQuizHeadersBySyncGroup(
                  plcs.map((p) => p.id),
                  saved.sync.groupId,
                  {
                    title: saved.title,
                    questionCount: saved.questionCount,
                    sessionMode: published.sessionMode,
                    sessionOptions: published.sessionOptions,
                    attemptLimit: published.attemptLimit,
                  }
                );
              }
            } catch (err) {
              if (err instanceof SyncedQuizVersionConflictError) {
                // A peer published a newer version of this synced quiz
                // between when the editor opened and Save was clicked. The
                // earlier behavior was to keep the editor open and tell the
                // teacher to "pull and re-apply" — but the pull affordance
                // (library-card pill) is unreachable while the modal is
                // open, leaving the user stuck. Better UX: auto-pull the
                // canonical content into the local Drive replica and close
                // the editor with a clear, actionable toast. The teacher's
                // unsaved edits ARE lost, but the system reaches a
                // coherent state and they can re-open against the fresh
                // canonical to re-apply.
                if (editingMeta) {
                  try {
                    await pullSyncedQuiz(editingMeta);
                  } catch (pullErr) {
                    logError('Widget.onSave.autoPullAfterConflict', pullErr, {
                      quizId: editingMeta.id,
                      syncGroupId: editingMeta.sync?.groupId ?? null,
                    });
                  }
                }
                setEditingQuiz(null);
                setEditingMeta(null);
                addToast(
                  'Another teacher published an update to this quiz. We pulled their changes; your unsaved edits were not saved. Reopen the quiz to re-apply.',
                  'warning'
                );
                return;
              }
              throw err;
            } finally {
              setSavingQuizId(null);
            }
            setLoadedQuizData(updated);
            // Autosaved writes are not news; a synced Save publishes, so it is.
            if (isNew) addToast('Quiz created!', 'success');
            else if (editingMeta?.sync)
              addToast('Update published to your PLC.', 'success');
          }}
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
          // Resolve the freshly-imported assignment from the live list.
          // If the listener hasn't surfaced it yet (one snapshot tick of
          // delay between createAssignment's batch.commit and the
          // assignments onSnapshot callback), render nothing this pass —
          // the next render will pick it up.
          const target = assignments.find(
            (a) => a.id === pendingAssignmentSetupId
          );
          if (!target) return null;
          // Don't double-render the prompt over the full settings modal.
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
      {shareWithPlcTargets.length > 0 && (
        <PlcShareTargetModal
          plcs={plcs}
          quizTitle={
            shareWithPlcTargets.length === 1
              ? shareWithPlcTargets[0].title
              : `${shareWithPlcTargets.length} quizzes`
          }
          onConfirm={onConfirmShareWithPlc}
          onClose={() => setShareWithPlcTargets([])}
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
            onCreateAssignment: async ({
              batchId,
              periodNames,
              sharing,
              quiz,
              resolved,
            }) => {
              // Pools with the PLC the quiz syncs from unless Sharing was turned off.
              await createPaperAssignment(
                paperPrintMeta,
                quiz ?? paperPrintQuiz,
                {
                  batchId,
                  periodNames,
                  pool:
                    paperAssignPlc && sharing?.plcMode ? paperAssignPlc : null,
                  resolved,
                }
              );
            },
          }}
          rosters={rosters}
          {...(paperPrintResolved ? { resolved: paperPrintResolved } : {})}
          onSaveBatch={(batch) => savePaperBatch(user.uid, batch)}
          inPlcGroup={!!paperPrintMeta.sync}
          onSavePrintSetup={
            paperPrintMeta
              ? async ({ stimuli: paperSheetStimuli, boxSizes, boxStyles }) => {
                  // Dropping the key rather than writing an empty array, so
                  // clearing the last one clears it everywhere it synced to.
                  const next: QuizData = withPaperBoxStyles(
                    withPaperBoxSizes({ ...paperPrintQuiz }, boxSizes),
                    boxStyles
                  );
                  if (paperSheetStimuli.length > 0)
                    next.paperSheetStimuli = paperSheetStimuli;
                  else delete next.paperSheetStimuli;
                  // A District library copy is read-only: this print uses the setup and its batch records the layout.
                  if (isDistrictCopy(paperPrintMeta)) {
                    setPaperPrintQuiz(next);
                    return next;
                  }
                  try {
                    setPaperPrintMeta(
                      await saveQuiz(next, paperPrintMeta.driveFileId)
                    );
                  } catch (err) {
                    // A peer published first. The paper is the point of this
                    // click, so it still prints; only the record of what is on
                    // it did not stick.
                    if (!(err instanceof SyncedQuizVersionConflictError))
                      throw err;
                    addToast(
                      'Another teacher published an update to this quiz, so your answer-sheet changes were not saved to it. The sheets still print.',
                      'warning'
                    );
                  }
                  setPaperPrintQuiz(next);
                  return next;
                }
              : undefined
          }
          onClose={() => {
            setPaperPrintQuiz(null);
            setPaperPrintResolved(null);
            setPaperPrintMeta(null);
          }}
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
                onCreateAssignment: (batchId: string) => {
                  const { meta, quiz } = paperImport;
                  const groupId = meta.sync?.groupId;
                  const plcId = groupId
                    ? syncedGroups.get(groupId)?.plcId
                    : undefined;
                  const plc = plcs.find((p) => p.id === plcId);
                  return createPaperAssignment(meta, quiz, {
                    batchId,
                    periodNames: [],
                    pool: plc && groupId ? { plc, groupId } : null,
                  });
                },
              })}
          onImported={(assignmentId) => {
            // Imported paper work is done: a paper card moves to Completed.
            const row = assignments.find((a) => a.id === assignmentId);
            const isPaper =
              createdPaperIdsRef.current.has(assignmentId) || !!row?.paper;
            if (!isPaper || row?.status === 'inactive') return;
            deactivateAssignment(assignmentId).catch((err: unknown) =>
              addToast(
                err instanceof Error ? err.message : 'Failed to deactivate',
                'error'
              )
            );
          }}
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
            // Transcription switched off by an admin: crops import for grading by eye.
            return canAccessFeature(PAPER_HANDWRITING_AI_FEATURE)
              ? quota
              : { ...quota, disabled: true };
          }}
          onSaveQuiz={async (data) => {
            // A District library copy already has its key and tags and is read-only, so the import skips that save.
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
                // The same readers the import wizard uses, so a stub fills
                // with choices and a key rather than stem text alone (D17).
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

/** Views that show one quiz; on a shared board, a colleague's open quiz shows read-only. */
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

/**
 * A substitute gets the bundled quiz instead of the teacher's library, so the
 * two paths are separate components: the teacher's mounts Drive, assignment
 * and live-session listeners a sub has no access to.
 */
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

/** Live review games over the same quiz library (docs/plans/shipped/QUIZ_REVIEW_SPLIT.md). Never shared with subs (D13). */
export const ReviewWidget: React.FC<{ widget: WidgetData }> = ({ widget }) =>
  useInSubShare() ? (
    <ScaledEmptyState icon={Gamepad2} title="Not available to substitutes" />
  ) : (
    <TeacherQuizWidget widget={widget} variant="review" />
  );

/** The teacher's Quiz library on the Library page, with editors opening as pages. */
export const QuizLibraryPageView: React.FC<{
  widget: WidgetData;
  backLabel: string;
}> = ({ widget, backLabel }) => {
  const page = useMemo(() => ({ backLabel }), [backLabel]);
  return <TeacherQuizWidget widget={widget} page={page} />;
};
