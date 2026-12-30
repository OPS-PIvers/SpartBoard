import React from 'react';
import { QuizAssignmentSettingsModal } from '../components/QuizAssignmentSettingsModal';
import { loadServedLocales, servedLocalesOf } from '@/utils/quizServedLocales';
import { SharePlcResultsModal } from '../components/SharePlcResultsModal';
import { PublishScoresModal } from '@/components/common/library/PublishScoresModal';
import { sharedSubmitResults } from '@/utils/submitResultsLevel';
import { sharedVisibility } from '@/components/common/library/assigned/bulkPublish';
import { PublishInProgressDialog } from '@/components/common/library/PublishInProgressDialog';
import { RESULTS_PROTECTION_DEFAULTS, type QuizAssignment } from '@/types';
import {
  PaperPrintModal,
  type PaperCopyStudent,
} from '../components/PaperPrintModal';

import type { QuizWidgetController } from '../controller/useQuizWidgetController';

interface ControllerProps {
  controller: QuizWidgetController;
}

export const QuizPublishDialogs: React.FC<ControllerProps> = ({
  controller,
}) => {
  const { appSettings } = controller;
  const {
    publishInProgressFor,
    setPublishInProgressFor,
    setPublishingAssignment,
    setPublishEndsAssignment,
    publishTargets,
    publishWrittenReturn,
    loadAnswersHeld,
    closePublish,
    onConfirmPublish,
  } = controller.publish;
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
        loadAnswersHeld={loadAnswersHeld}
        onClose={closePublish}
        onConfirm={onConfirmPublish}
      />
    ) : null;
  return (
    <>
      {publishInProgressDialog}
      {publishScoresModal}
    </>
  );
};

export const QuizAssignmentSettings: React.FC<
  ControllerProps & { target: QuizAssignment; inline?: boolean }
> = ({ controller, target, inline = false }) => {
  const { rosters, plcs } = controller;
  const { assignments } = controller.assignmentsApi;
  const { quizzes } = controller.quizLibrary;
  const { loadedQuizData, loadAnswerKeyQuizQuietly } = controller.loader;
  const { session: liveSession } = controller.live;
  const { setSharePlcResultsTarget, handleStopSharingPlc } =
    controller.plcShare;
  const {
    liveTabWarnings,
    setInlineSettingsRev,
    setEditingAssignment,
    saveAssignmentSettings,
  } = controller.settings;
  return (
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
};

export const QuizSharePlcResultsDialog: React.FC<ControllerProps> = ({
  controller,
}) => {
  const { plcs } = controller;
  const {
    sharePlcResultsTarget,
    setSharePlcResultsTarget,
    onConfirmSharePlcResults,
  } = controller.plcShare;
  return sharePlcResultsTarget ? (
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
};

export const QuizPrintedQueueDialog: React.FC<ControllerProps> = ({
  controller,
}) => {
  const { user, rosters, addToast, paperPrint } = controller;
  const {
    printedQueue,
    setPrintedQueue,
    setPaperGroupReprint,
    printModifiedCopies,
    printedQueueGroup,
  } = paperPrint;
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
  return <>{printedQueueModal}</>;
};
