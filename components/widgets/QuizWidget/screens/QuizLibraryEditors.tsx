import React from 'react';
import { unfrozenAssignmentCount } from '@/utils/quizAssignBankDraw';
import { BankEditorModal } from '../components/BankEditorModal';
import { logError } from '@/utils/logError';
import { PlcSyncConflictPrompt } from '@/components/plc/sync/PlcSyncConflictPrompt';
import { PlcShareTargetModal } from '@/components/plc/PlcShareTargetModal';
import { QuizEditorModal } from '../components/QuizEditorModal';
import { QuizAssignmentImportSetupModal } from '@/components/quiz/QuizAssignmentImportSetupModal';
import { AssignToClassroomModal } from '@/components/classroomAddon/AssignToClassroomModal';
import { getQuizBehavior } from '@/utils/quizBehavior';
import {
  addDistrictBank,
  removeDistrictBank,
} from '@/hooks/useDistrictLibrary';
import { DistrictLibraryModal } from '../components/DistrictLibraryModal';
import {
  QuizAssignmentSettings,
  QuizPublishDialogs,
  QuizSharePlcResultsDialog,
} from './QuizSharedDialogs';
import { LibraryPageFrame } from './LibraryPageFrame';

import type { QuizWidgetController } from '../controller/useQuizWidgetController';

export const QuizLibraryEditors: React.FC<{
  controller: QuizWidgetController;
}> = ({ controller }) => {
  const { page, isReview, addToast, user, rosters, plcs } = controller;
  const { canImportDocuments, bankAiAllowed, canAssignToClassroom } =
    controller.can;

  const { quizzes, addLinkedDistrictQuiz } = controller.quizLibrary;
  const { quizFolders, moveQuizItem } = controller.quizFolders;

  const { pickScanFromDrive } = controller.pickers;

  const {
    banks,
    saveBank,
    shareBankWithPlc,
    bankApi,
    bankFolders,
    moveBankItem,
    editingBank,
    setEditingBank,
    editingBankMeta,
    setEditingBankMeta,
    shareBankTarget,
    setShareBankTarget,
  } = controller.bankLibrary;
  const {
    districtItems,
    districtFoldersOn,
    districtFolders,
    districtBankItemIds,
    districtLibraryOpen,
    setDistrictLibraryOpen,
  } = controller.district;
  const { assignments, setAssignmentRosters } = controller.assignmentsApi;
  const {
    editingAssignment,
    setEditingAssignment,
    pendingAssignmentSetupId,
    clearPendingAssignmentSetup,
  } = controller.settings;

  const { shareWithPlcTitle, clearShareWithPlcTargets, onConfirmShareWithPlc } =
    controller.plcShare;
  const { syncConflicts, resolveSyncConflict } = controller.syncConflict;
  const { editingQuiz, editingMeta, saveEditedQuiz, closeQuizEditor } =
    controller.editor;

  const { assigningToClassroom, setAssigningToClassroom } =
    controller.classroom;

  const assignmentSettingsModal = editingAssignment ? (
    <QuizAssignmentSettings
      controller={controller}
      target={editingAssignment}
    />
  ) : null;

  return (
    <>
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
    </>
  );
};
