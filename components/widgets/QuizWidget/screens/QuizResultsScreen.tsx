import { resultsClassName } from '@/components/common/library/assigned/resultsClass';
import React from 'react';
import { QuizResults } from '../components/QuizResults';
import {
  QuizAssignmentSettings,
  QuizPublishDialogs,
  QuizSharePlcResultsDialog,
} from './QuizSharedDialogs';
import { QuizAssignmentPageBar } from './QuizAssignmentPageBar';
import type { QuizData } from '@/types';
import type { QuizWidgetController } from '../controller/useQuizWidgetController';

export const QuizResultsScreen: React.FC<{
  controller: QuizWidgetController;
  quiz: QuizData;
}> = ({ controller, quiz }) => {
  const { config, isReview, user, backToLibrary, pageFor } = controller;

  const { paperSheets, printedVersionsOn } = controller.paperGates;

  const {
    assignments,
    setAssignmentExportUrl,
    setAssignmentExportedResponseIds,
    publishResultsForStudents,
    hideResultsForStudents,
    clearResultsOverride,
  } = controller.assignmentsApi;
  const { editingAssignment } = controller.settings;
  const {
    session: liveSession,
    responses,
    removeStudent,
    unlockStudentAttempt,
    submitForStudent,
    unlockResultsForStudent,
    reopenWithCurrentKey,
    paperRosterIds,
    resultsEnterToken,
    resultsClass,
    gradeFlow,
  } = controller.live;

  const { requestPublishScores } = controller.publish;

  const { resultsActions } = controller.actions;

  const assignmentSettingsModal = editingAssignment ? (
    <QuizAssignmentSettings
      controller={controller}
      target={editingAssignment}
    />
  ) : null;
  const activeAssignmentId = config.activeAssignmentId;
  const activeAssignment = activeAssignmentId
    ? assignments.find((a) => a.id === activeAssignmentId)
    : undefined;
  const initialPeriod =
    resultsClassName(resultsClass.classOf(activeAssignmentId), {
      classPeriodByClassId: liveSession?.classPeriodByClassId,
      periodAccess: activeAssignment?.periodAccess,
    }) || undefined;
  return (
    <>
      <QuizResults
        key={`${config.activeAssignmentId ?? 'none'}-${resultsEnterToken}`}
        quiz={quiz}
        onSaveRubric={(rubric) => resultsActions.saveRubric(quiz, rubric)}
        onAttachRubric={
          liveSession && user?.uid === liveSession.teacherUid
            ? (questionId, picked) =>
                resultsActions.attachRubric(
                  liveSession.id,
                  quiz,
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
        overridesByStudentUid={activeAssignment?.overridesByStudentUid ?? null}
        servedLanguageByStudentUid={
          activeAssignment?.servedLanguageByStudentUid ?? null
        }
        initialPeriod={initialPeriod}
        onPeriodChange={(period) => {
          if (activeAssignmentId)
            resultsClass.setClass(
              activeAssignmentId,
              period === 'all' ? null : period
            );
        }}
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
                    quiz,
                    keys,
                    visibility,
                    expiresAt,
                    protection
                  ),
                hide: (keys) =>
                  hideResultsForStudents(activeAssignmentId, keys),
                clear: (keys) =>
                  clearResultsOverride(activeAssignmentId, keys, quiz),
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
};
