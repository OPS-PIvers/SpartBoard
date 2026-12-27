import React from 'react';
import { logError } from '@/utils/logError';
import { QuizManager } from '../components/QuizManager';
import { loadAssignedStudentView } from '@/utils/quizAssignedStudentViewLoad';
import { languageDisplayLabel } from '@/utils/languageDisplayLabel';
import {
  versionsFromOverrides,
  versionsWithOptionText,
} from '@/utils/quizStudentViewVersions';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';
import { getQuizBehavior } from '@/utils/quizBehavior';
import { moveDistrictBank } from '@/hooks/useDistrictLibrary';
import { QuizStudentPreview } from './QuizStudentPreview';

import type { QuizWidgetController } from '../controller/useQuizWidgetController';
import { QuizLibraryEditors } from './QuizLibraryEditors';
import { QuizLibraryPaperDialogs } from './QuizLibraryPaperDialogs';

export const QuizLibraryScreen: React.FC<{
  controller: QuizWidgetController;
}> = ({ controller }) => {
  const {
    widget,
    variant,
    local,
    page,
    config,
    isReview,
    addToast,
    setView,
    user,
    canAccessFeature,
    rosters,
    plcs,
    syncedGroups,
    assignPeriodCtx,
    quizAssignmentMode,
    assignedTabLifecycle,
    kindAssignments,
    activeAssignmentLockedCount,
    assignSkippedByAssignmentId,
    addClassesToAssignment,
    paperPrint,
    paperAssign,
  } = controller;
  const { canImportDocuments, canAssignToClassroom } = controller.can;
  const {
    paperSheets,
    paperUid,
    writtenOnPaperOn,
    printedVersionsOn,
    paperCopiesMenuOn,
  } = controller.paperGates;
  const {
    quizzes,
    loading: quizzesLoading,
    error: quizzesError,
    duplicateQuiz,
  } = controller.quizLibrary;

  const {
    setLoadedQuizData,
    setLoadedQuizFileId,
    dataError,
    previewBankSource,
    loadQuiz,
    loadQuizQuietly,
    withSampleBankDraw,
  } = controller.loader;

  const { setBankImportOpen, schoologyInbox, setSchoologyReviewOpen } =
    controller.imports;
  const {
    banks,
    banksLoading,
    loadBankData,
    reorderBanks,
    moveBankToLibraryFolder,
    unshareBankFromPlc,
    sharedBankSources,
    districtBankSources,
    removeDistrictSource,
    setEditingBank,
    setEditingBankMeta,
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
    setDistrictLibraryOpen,
  } = controller.district;
  const { loading: assignmentsLoading } = controller.assignmentsApi;
  const { setEditingAssignment } = controller.settings;
  const { setReopenPickFor, resultsClass } = controller.live;
  const { hasConnectionTabHere, handleUpdateQuizConfig } =
    controller.scoreboard;
  const { bulkPublish, requestPublishScores, onUnpublishScores } =
    controller.publish;
  const {
    folderPlcShare,
    handleStopSharingPlc,
    onShareWithPlc,
    onBulkShareWithPlc,
    setSharePlcResultsTarget,
  } = controller.plcShare;

  const { setEditingQuiz, setEditingMeta, openQuizEditor } = controller.editor;
  const { setPaperOcr, setAnswerKeyFill } = controller.paperTools;
  const { printPaperCopies } = paperPrint;
  const { looseStackQuizIds } = paperAssign;
  const { setAssigningToClassroom } = controller.classroom;
  const { setStudentView } = controller.studentPreview;
  const {
    linkShare,
    quizAssign,
    archiveActions,
    syncActions,
    quizDelete,
    quizDuplicate,
    quizExport,
    reviewLaunch,
    handleReorderQuizzes,
    handleMergeQuizzes,
  } = controller.actions;
  const { openArchiveMonitor, openArchiveResults, deleteQuizAssignment } =
    archiveActions;

  return (
    <>
      <QuizStudentPreview controller={controller} />
      {reviewLaunch.modal}
      <QuizManager
        host={{
          variant,
          clearsConnectionTab: hasConnectionTabHere,
          assignOnOpen: local?.assignOnOpen,
          onAssignOpened: local?.onAssignOpened,
          userId: user?.uid,
          widgetId: widget.id,
          periodAccess: assignPeriodCtx,
          defaultTeacherName: user?.displayName ?? undefined,
          assignmentMode: quizAssignmentMode,
          onError: (message) => addToast(message, 'error'),
          rosters,
          config,
        }}
        tabs={{
          managerTab: config.managerTab ?? 'library',
          pageTitle: page
            ? config.managerTab === 'banks'
              ? 'Question banks'
              : 'Quizzes'
            : undefined,
          onTabChange: (tab) => handleUpdateQuizConfig({ managerTab: tab }),
        }}
        library={{
          quizzes,
          folderDeleteActions: quizDelete.folderDeleteActions,
          loading: quizzesLoading,
          error: quizzesError ?? dataError,
          onReorderQuizzes: user?.uid ? handleReorderQuizzes : undefined,
          onLoadQuizData: loadQuizQuietly,
          assignedLoaders: controller.assignedLoaders,
          onNew: () => {
            const now = Date.now();
            setEditingQuiz({
              id: crypto.randomUUID(),
              title: '',
              questions: [],
              createdAt: now,
              updatedAt: now,
            });
            setEditingMeta(null);
          },
          onImport: () => setView('import'),
          onAddAnswerKey: canImportDocuments
            ? async (meta) => {
                const data = await loadQuiz(meta);
                if (data) setAnswerKeyFill({ quiz: data, meta });
              }
            : undefined,
          onExport: quizExport.onExport,
          onEdit: openQuizEditor,
          onPreview: async (meta) => {
            const data = await loadQuiz(meta);
            if (!data) return;
            setLoadedQuizFileId(null);
            setLoadedQuizData(await withSampleBankDraw(data));
            setView('preview');
          },
          onStudentView: canAccessFeature('quiz-student-view')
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
            : undefined,
          onResults: archiveActions.openLatestResults,
          onMergeQuizzes: handleMergeQuizzes,
          onDelete: quizDelete.onDelete,
          onDuplicate: (meta) => void quizDuplicate.duplicate(meta),
          isDuplicating: quizDuplicate.isDuplicating,
          onBulkDelete: quizDelete.onBulkDelete,
        }}
        assign={{
          onStartReview: isReview
            ? (meta) => void reviewLaunch.open(meta)
            : undefined,
          skippedTargetsByAssignmentId: assignSkippedByAssignmentId,
          onAssign: quizAssign.onAssign,
          onCreateViewOnlyShare: linkShare.onCreateViewOnlyShare,
        }}
        paper={{
          onAssignOnPaper:
            paperSheets.enabled && !isReview && user?.uid
              ? paperAssign.openPrint
              : undefined,
          onImportPaperResponses:
            paperSheets.enabled && !isReview && user?.uid
              ? paperAssign.openImport
              : undefined,
          onReprintPaperSheets: paperUid ? paperPrint.reprintSheets : undefined,
          onImportLooseStack: paperUid
            ? paperAssign.openLooseStackImport
            : undefined,
          onPrintPaperCopies: paperCopiesMenuOn
            ? (assignment) =>
                void printPaperCopies(assignment).catch((err: unknown) =>
                  addToast(
                    err instanceof Error
                      ? err.message
                      : 'Could not print these copies.',
                    'error'
                  )
                )
            : undefined,
          hasLooseStack: (quizId) => looseStackQuizIds.has(quizId),
          writtenOnPaperAvailable: writtenOnPaperOn,
          printedVersionsAvailable: printedVersionsOn,
          onReadPaperQuestions: paperSheets.enabled
            ? async (meta) => {
                const data = await loadQuiz(meta);
                if (data) setPaperOcr({ quiz: data, meta });
              }
            : undefined,
        }}
        assigned={{
          onAddClassesToAssignment: addClassesToAssignment,
          classLifecycle: assignedTabLifecycle,
          assignments: kindAssignments,
          assignmentsLoading,
          activeAssignmentLockedCount,
          onArchiveCopyUrl: (a) => {
            const url = `${window.location.origin}/quiz?code=${a.code}`;
            if (typeof navigator !== 'undefined' && navigator.clipboard) {
              void navigator.clipboard
                .writeText(url)
                .then(() => addToast('Student link copied!', 'success'))
                .catch(() => addToast(`Student link: ${url}`, 'info'));
            } else {
              addToast(`Student link: ${url}`, 'info');
            }
          },
          onArchiveMonitor: async (a, classKey = null) => {
            resultsClass.setClass(a.id, classKey);
            await openArchiveMonitor(a);
          },
          onArchiveReopenStudents: (a, classKey = null) => {
            resultsClass.setClass(a.id, null);
            void openArchiveMonitor(a).then((ok) => {
              if (ok) setReopenPickFor({ assignmentId: a.id, classKey });
            });
          },
          onArchiveStudentView: canAccessFeature('quiz-student-view')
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
            : undefined,
          onArchiveStart: archiveActions.startAssignment,
          onArchiveResults: async (a, classKey = null) => {
            resultsClass.setClass(a.id, classKey);
            await openArchiveResults(a);
          },
          onArchiveEditSettings: isReview
            ? undefined
            : (a) => {
                setEditingAssignment(a);
              },
          onArchiveSharePlcResults: (a) => setSharePlcResultsTarget(a),
          onArchiveStopSharingPlc: handleStopSharingPlc,
          onArchiveAssignToClassroom: canAssignToClassroom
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
            : undefined,
          onArchiveShare: linkShare.onArchiveShare,
          onArchivePublishScores: requestPublishScores,
          onArchivePublishMany: bulkPublish.request,
          onArchiveUnpublishScores: onUnpublishScores,
          onArchivePauseResume: archiveActions.pauseOrResume,
          onArchiveDeactivate: archiveActions.deactivate,
          onArchiveReopen: archiveActions.reopen,
          onArchiveDeleteMany: archiveActions.deleteManyAssignments,
          onArchiveDelete: async (a) => {
            await deleteQuizAssignment(a);
          },
        }}
        sharing={{
          onShare: linkShare.onShare,
          onShareWithPlc,
          onBulkShareWithPlc,
          folderPlcShare,
          syncedGroups,
          ...syncActions,
        }}
        bankLibrary={{
          bankFolderDeleteActions: bankDelete.folderActions(banks),
          banks,
          banksLoading,
          sharedBankSources,
          onPreviewBank: previewBankSource,
          onImportBank: () => setBankImportOpen(true),
          schoologyInboxCount: schoologyInbox.items.length,
          onOpenSchoologyInbox: () => setSchoologyReviewOpen(true),
          onNewBank: () => {
            const now = Date.now();
            setEditingBankMeta(null);
            setEditingBank({
              id: crypto.randomUUID(),
              title: '',
              questions: [],
              createdAt: now,
              updatedAt: now,
            });
          },
          onEditBank: async (meta) => {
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
          },
          onDuplicateBank: bankDuplicate.duplicate,
          onDeleteBank: bankDelete.deleteOne,
          onBulkDeleteBanks: bankDelete.deleteMany,
          onReorderBanks: user?.uid ? reorderBanks : undefined,
          onMoveBankToLibraryFolder: user?.uid
            ? moveBankToLibraryFolder
            : undefined,
          onShareBankWithPlc: (meta) => setShareBankTarget(meta),
          onUnshareBankFromPlc: async (meta, plcId) => {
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
          },
        }}
        district={{
          districtBankSources,
          onRemoveDistrictBank: removeDistrictSource,
          districtFolders: districtFoldersOn ? districtFolders : null,
          districtItemFolderIds,
          onMoveDistrictBank: user
            ? (source, folderId) =>
                moveDistrictBank(user.uid, source.bankId, folderId)
            : undefined,
          districtLibraryCount: districtItems.length,
          onOpenDistrictLibrary: () => setDistrictLibraryOpen(true),
          isDistrictCopy,
          onMakeOwnCopy: async (meta) => {
            try {
              const copy = await duplicateQuiz(meta);
              addToast(`Made your own copy, "${copy.title}".`, 'success');
            } catch (err) {
              addToast(
                err instanceof Error ? err.message : 'Could not make a copy.',
                'error'
              );
            }
          },
        }}
      />
      <QuizLibraryEditors controller={controller} />
      <QuizLibraryPaperDialogs controller={controller} />
    </>
  );
};
