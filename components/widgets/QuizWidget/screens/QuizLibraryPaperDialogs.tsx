import React from 'react';
import {
  PAPER_HANDWRITING_AI_FEATURE,
  PAPER_KEPT_PAGES_FEATURE,
} from '@/utils/paperWritten';
import { readTestAndKey } from '@/utils/quizDocumentImport/readTestAndKey';
import { extractQuizFromDocument } from '@/utils/quizDocumentImport/aiReaderApi';
import { functions } from '@/config/firebase';
import { uploadPaperCrop } from '../utils/uploadPaperCrop';
import { PaperPrintModal } from '../components/PaperPrintModal';
import {
  PaperImportModal,
  type PaperImportRequestExtra,
  type PaperImportWrittenResult,
} from '../components/PaperImportModal';
import { PaperReprintModal } from '../components/PaperReprintModal';
import { PaperGroupReprintModal } from '../components/PaperGroupReprintModal';
import {
  firestoreDocData,
  readPaperImportQuota,
} from '@/utils/paperImportQuota';
import { PaperQuestionTextModal } from '../components/PaperQuestionTextModal';
import { AnswerKeyFillModal } from '../components/AnswerKeyFill';
import { httpsCallable } from 'firebase/functions';
import type {
  ImportPaperResponsesResult,
  ImportPaperSheetPayload,
} from '@/utils/paperImportPlan';
import { savePaperBatch, savePendingReview } from '@/utils/paperBatchStore';
import { QuizPrintedQueueDialog } from './QuizSharedDialogs';

import type { QuizWidgetController } from '../controller/useQuizWidgetController';

export const QuizLibraryPaperDialogs: React.FC<{
  controller: QuizWidgetController;
}> = ({ controller }) => {
  const {
    addToast,
    user,
    isAdmin,
    canAccessFeature,
    rosters,
    paperPrint,
    paperAssign,
  } = controller;
  const { canImportDocuments, canUseAiReader } = controller.can;

  const { saveQuiz, isDriveConnected } = controller.quizLibrary;

  const { pickScanFromDrive } = controller.pickers;

  const { isDistrictCopy } = controller.district;
  const { assignments } = controller.assignmentsApi;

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
  } = paperPrint;
  const {
    paperPrintQuiz,
    paperPrintMeta,
    paperPrintResolved,
    paperPrintClasses,
    paperImport,
    setPaperImport,
    paperAssignPlc,
  } = paperAssign;

  const { quizExport } = controller.actions;

  return (
    <>
      {paperPrintQuiz && paperPrintMeta && user?.uid && (
        <PaperPrintModal
          quiz={paperPrintQuiz}
          assign={{
            plcs: paperAssignPlc ? [paperAssignPlc.plc] : [],
            initialSharing: {
              plcMode: !!paperAssignPlc,
              plcId: paperAssignPlc?.plc.id ?? '',
            },
            initialClasses: paperPrintClasses,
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
          onUploadCrop={uploadPaperCrop}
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
