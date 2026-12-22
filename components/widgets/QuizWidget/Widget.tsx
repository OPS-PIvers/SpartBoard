import { Button } from '@/components/common/Button';
import React, { lazy, Suspense, useMemo } from 'react';
import { WidgetData, QuizConfig, QuizWidgetKind } from '@/types';
import { getAssignmentWidgetKind } from '@/utils/quizWidgetKind';
import { normalizeQuizView } from '@/utils/quizView';
import {
  PAPER_HANDWRITING_AI_FEATURE,
  PAPER_KEPT_PAGES_FEATURE,
} from '@/utils/paperWritten';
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
import { type SharedBoardQuizPayload } from '@/utils/sharedBoardItems';
import { loadCatalogCodes } from '@/hooks/useStandardsCatalog';
import { unfrozenAssignmentCount } from '@/utils/quizAssignBankDraw';
import { BankEditorModal } from './components/BankEditorModal';
import { logError } from '@/utils/logError';
import { attachDocumentImages as attachImagesToQuiz } from '@/utils/quizDocumentImport';
import { readTestAndKey } from '@/utils/quizDocumentImport/readTestAndKey';
import { fetchImageThroughServer } from '@/utils/quizDocumentImport/remoteImageFetcher';
import { CartridgeBankImportModal } from './components/CartridgeBankImportModal';
import { SchoologyInboxModal } from './components/SchoologyInboxModal';
import {
  completeImportHandoff,
  takeImportHandoff,
} from '@/components/import/importHandoff';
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
import { QuizEditorModal } from './components/QuizEditorModal';
import { QuizPreview } from './components/QuizPreview';
import { QuizResults } from './components/QuizResults';
import { QuizAssignmentImportSetupModal } from '@/components/quiz/QuizAssignmentImportSetupModal';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { ViewAsDriveEmptyState } from '@/components/viewAs/ViewAsDriveEmptyState';
import { AssignToClassroomModal } from '@/components/classroomAddon/AssignToClassroomModal';
import { loadAssignedStudentView } from '@/utils/quizAssignedStudentViewLoad';
import { languageDisplayLabel } from '@/utils/languageDisplayLabel';
import { QUIZ_TIME_LIMIT_FEATURE } from '@/utils/quizTimeLimit';
import {
  versionsFromOverrides,
  versionsWithOptionText,
} from '@/utils/quizStudentViewVersions';
import { functions, storage } from '@/config/firebase';
import { ref as storageRef, uploadBytes } from 'firebase/storage';
import { releasePaperRow } from '@/hooks/quizSession/joinHelpers';
import { QuizLiveMonitor } from './components/QuizLiveMonitor';
import { PaperPrintModal } from './components/PaperPrintModal';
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
import { AnswerKeyFillModal } from './components/AnswerKeyFill';
import { httpsCallable } from 'firebase/functions';
import type {
  ImportPaperResponsesResult,
  ImportPaperSheetPayload,
} from '@/utils/paperImportPlan';
import { savePaperBatch, savePendingReview } from '@/utils/paperBatchStore';
import { AlertTriangle, LogIn, Gamepad2 } from 'lucide-react';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';
import { getQuizBehavior } from '@/utils/quizBehavior';
import {
  addDistrictBank,
  removeDistrictBank,
  moveDistrictBank,
} from '@/hooks/useDistrictLibrary';
import { DistrictLibraryModal } from './components/DistrictLibraryModal';
import { Spinner } from '@/components/common/Spinner';
import {
  quizItemView,
  useQuizWidgetController,
} from './controller/useQuizWidgetController';
import {
  QuizAssignmentSettings,
  QuizPrintedQueueDialog,
  QuizPublishDialogs,
  QuizSharePlcResultsDialog,
} from './screens/QuizSharedDialogs';
import { QuizAssignmentPageBar } from './screens/QuizAssignmentPageBar';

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
  const controller = useQuizWidgetController({ widget, variant, local, page });
  const {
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
    ensureGoogleScope,
    rosters,
    plcs,
    syncedGroups,
    assignPeriodCtx,
    quizAssignmentMode,
    assignedTabLifecycle,
    kindAssignments,
    activeAssignmentLockedCount,
    assignSkippedByAssignmentId,
    backToLibrary,
    addClassesToAssignment,
    pageFor,
    paperPrint,
    paperAssign,
  } = controller;
  const {
    canUseQuizAi,
    canImportFromSchoology,
    canImportDocuments,
    canUseAiReader,
    bankAiAllowed,
    canAssignToClassroom,
  } = controller.can;
  const {
    paperSheets,
    paperUid,
    writtenOnPaperOn,
    printedVersionsOn,
    studentCopyOn,
    paperCopiesMenuOn,
  } = controller.paperGates;
  const {
    quizzes,
    loading: quizzesLoading,
    error: quizzesError,
    importFromSheet,
    importFromCSV,
    createQuizTemplate,
    loadQuizData,
    saveQuiz,
    duplicateQuiz,
    addLinkedDistrictQuiz,
    isDriveConnected,
  } = controller.quizLibrary;
  const { quizFolders, moveQuizItem, createQuizFolder } =
    controller.quizFolders;
  const {
    loadedQuizData,
    setLoadedQuizData,
    setLoadedQuizFileId,
    loadingQuizData,
    dataError,
    previewBankSource,
    loadQuiz,
    loadQuizQuietly,
    withSampleBankDraw,
  } = controller.loader;
  const {
    driveService,
    pickSheet,
    pickScanFromDrive,
    pickDocument,
    documentImagesRef,
    stimulusUploader,
    attachDocumentImages,
  } = controller.pickers;
  const {
    bankImportOpen,
    setBankImportOpen,
    pendingHandoff,
    bankCartridge,
    setBankCartridge,
    quizCartridge,
    setQuizCartridge,
    savedCartridgeQuizzes,
    schoologyInbox,
    schoologyReviewOpen,
    setSchoologyReviewOpen,
    saveVersionImport,
  } = controller.imports;
  const {
    banks,
    banksLoading,
    saveBank,
    loadBankData,
    reorderBanks,
    moveBankToLibraryFolder,
    shareBankWithPlc,
    unshareBankFromPlc,
    sharedBankSources,
    districtBankSources,
    removeDistrictSource,
    bankApi,
    bankFolders,
    moveBankItem,
    createBankFolder,
    editingBank,
    setEditingBank,
    editingBankMeta,
    setEditingBankMeta,
    shareBankTarget,
    setShareBankTarget,
    bankDelete,
    bankDuplicate,
  } = controller.bankLibrary;
  const {
    isDistrictCopy,
    districtItems,
    districtFoldersOn,
    districtFolders,
    districtItemFolderIds,
    districtBankItemIds,
    districtLibraryOpen,
    setDistrictLibraryOpen,
  } = controller.district;
  const {
    assignments,
    loading: assignmentsLoading,
    pauseAssignment,
    resumeAssignment,
    deactivateAssignment,
    reopenAssignment,
    reopenForStudents,
    setAssignmentRosters,
    setAssignmentExportUrl,
    setAssignmentExportedResponseIds,
    publishResultsForStudents,
    hideResultsForStudents,
    clearResultsOverride,
  } = controller.assignmentsApi;
  const {
    editingAssignment,
    setEditingAssignment,
    inlineSettingsRev,
    pendingAssignmentSetupId,
    clearPendingAssignmentSetup,
  } = controller.settings;
  const {
    session: liveSession,
    responses,
    responsesLoaded: liveResponsesLoaded,
    advanceQuestion,
    endQuizSession,
    removeStudent,
    unlockStudentAttempt,
    submitForStudent,
    unlockResultsForStudent,
    clearHandForStudent,
    allowAnyBrowserForStudent,
    revealAnswer,
    hideAnswer,
    reopenWithCurrentKey,
    reopenPickFor,
    setReopenPickFor,
    quizDropsScoreboard,
    paperRosterIds,
    resultsEnterToken,
    gradeFlow,
  } = controller.live;
  const {
    liveAssessmentOnly,
    hasConnectionTabHere,
    liveScoreboardLink,
    handleUpdateQuizConfig,
  } = controller.scoreboard;
  const { bulkPublish, requestPublishScores, onUnpublishScores } =
    controller.publish;
  const {
    shareWithPlcTitle,
    clearShareWithPlcTargets,
    folderPlcShare,
    handleStopSharingPlc,
    onShareWithPlc,
    onBulkShareWithPlc,
    onConfirmShareWithPlc,
    setSharePlcResultsTarget,
  } = controller.plcShare;
  const { syncConflicts, resolveSyncConflict } = controller.syncConflict;
  const {
    editingQuiz,
    setEditingQuiz,
    editingMeta,
    setEditingMeta,
    openQuizEditor,
    saveEditedQuiz,
    closeQuizEditor,
  } = controller.editor;
  const {
    paperOcr,
    setPaperOcr,
    answerKeyFill,
    setAnswerKeyFill,
    syncPaperRewords,
  } = controller.paperTools;
  const {
    paperGroupReprint,
    setPaperGroupReprint,
    paperReprint,
    setPaperReprint,
    printStudentCopy,
    printPaperCopies,
  } = paperPrint;
  const {
    paperPrintQuiz,
    paperPrintMeta,
    paperPrintResolved,
    paperImport,
    setPaperImport,
    paperAssignPlc,
    looseStackQuizIds,
  } = paperAssign;
  const { assigningToClassroom, setAssigningToClassroom } =
    controller.classroom;
  const { studentView, setStudentView } = controller.studentPreview;
  const {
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
  } = controller.actions;
  const { openArchiveMonitor, openArchiveResults, deleteQuizAssignment } =
    archiveActions;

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

  const assignmentSettingsModal = editingAssignment ? (
    <QuizAssignmentSettings
      controller={controller}
      target={editingAssignment}
    />
  ) : null;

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
          pageViews={
            pageFor ? (
              <QuizAssignmentPageBar
                controller={controller}
                pageFor={pageFor}
                current="results"
              />
            ) : undefined
          }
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
        <QuizPublishDialogs controller={controller} />
        {pageFor && <QuizSharePlcResultsDialog controller={controller} />}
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
          pageViews={
            pageFor ? (
              <QuizAssignmentPageBar
                controller={controller}
                pageFor={pageFor}
                current="students"
              />
            ) : undefined
          }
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
                <QuizAssignmentSettings
                  controller={controller}
                  target={monitorActiveAssignment}
                  inline
                />
              </React.Fragment>
            ) : undefined
          }
        />
        {assignmentSettingsModal}
        <QuizSharePlcResultsDialog controller={controller} />
        <QuizPrintedQueueDialog controller={controller} />
        {pageFor && <QuizPublishDialogs controller={controller} />}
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
          onClose={closeQuizEditor}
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
      <QuizPublishDialogs controller={controller} />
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
      <QuizSharePlcResultsDialog controller={controller} />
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
      <QuizPrintedQueueDialog controller={controller} />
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
