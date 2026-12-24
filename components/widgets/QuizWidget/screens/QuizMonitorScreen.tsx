import { Button } from '@/components/common/Button';
import React from 'react';
import { getAssignmentWidgetKind } from '@/utils/quizWidgetKind';
import { releasePaperRow } from '@/hooks/quizSession/joinHelpers';
import { QuizLiveMonitor } from '../components/QuizLiveMonitor';
import { Spinner } from '@/components/common/Spinner';
import {
  QuizAssignmentSettings,
  QuizPrintedQueueDialog,
  QuizPublishDialogs,
  QuizSharePlcResultsDialog,
} from './QuizSharedDialogs';
import { QuizAssignmentPageBar } from './QuizAssignmentPageBar';
import type { QuizSession } from '@/types';
import type { QuizWidgetController } from '../controller/useQuizWidgetController';

export const QuizMonitorScreen: React.FC<{
  controller: QuizWidgetController;
  liveSession: QuizSession;
}> = ({ controller, liveSession }) => {
  const {
    widget,
    config,
    isReview,
    updateWidget,
    addToast,
    canAccessFeature,
    rosters,
    assignedTabLifecycle,
    pageFor,
    paperPrint,
  } = controller;

  const { studentCopyOn } = controller.paperGates;

  const { loadedQuizData } = controller.loader;

  const {
    assignments,
    pauseAssignment,
    resumeAssignment,
    deactivateAssignment,
    reopenAssignment,
    reopenForStudents,
  } = controller.assignmentsApi;
  const { editingAssignment, inlineSettingsRev } = controller.settings;
  const {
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
    resultsClass,
    quizDropsScoreboard,
    gradeFlow,
  } = controller.live;
  const { liveAssessmentOnly, liveScoreboardLink, handleUpdateQuizConfig } =
    controller.scoreboard;

  const { printStudentCopy } = paperPrint;

  const assignmentSettingsModal = editingAssignment ? (
    <QuizAssignmentSettings
      controller={controller}
      target={editingAssignment}
    />
  ) : null;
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
          className="text-slate-500 max-w-md"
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
        className="flex flex-col items-center justify-center h-full text-slate-500"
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
  const runEnded = liveSession.status === 'ended';
  return (
    <>
      <QuizLiveMonitor
        reopenPicker={
          reopenPickFor?.assignmentId === config.activeAssignmentId &&
          reopenPickFor
            ? {
                classKey: reopenPickFor.classKey,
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
                onStart: () =>
                  runEnded
                    ? reopenAssignment(reopenPickFor.assignmentId)
                    : Promise.resolve(),
                onAbort: () =>
                  runEnded
                    ? deactivateAssignment(reopenPickFor.assignmentId)
                    : Promise.resolve(),
                onConfirm: (uids, until) =>
                  reopenForStudents(reopenPickFor.assignmentId, {
                    uids,
                    letInUids: uids,
                    until,
                    rosters,
                  }),
              }
            : null
        }
        initialClass={resultsClass.classOf(config.activeAssignmentId)}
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
        supportActors={monitorActiveAssignment?.supportActors ?? null}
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
};
