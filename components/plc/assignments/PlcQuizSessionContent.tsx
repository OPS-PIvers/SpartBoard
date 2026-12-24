import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';
import type { QuizAssignment, QuizConfig, QuizData } from '@/types';
import type { BankContent } from '@/utils/questionBanks';
import { useAuth } from '@/context/useAuth';
import { useReopenWithCurrentKey } from '@/hooks/quizAssignments/refreshScoreKey';
import { useDashboard } from '@/context/useDashboard';
import { useQuiz } from '@/hooks/useQuiz';
import { useQuizAssignments } from '@/hooks/useQuizAssignments';
import { useQuizSessionTeacher } from '@/hooks/useQuizSession';
import { useQuizGradedResponses } from '@/hooks/useQuizGradedResponses';
import { logError } from '@/utils/logError';
import {
  assignmentFrozenFileId,
  keyFixOptionsFor,
  loadAssignmentAnswerKeyQuiz,
} from '@/utils/quizAssignBankDraw';
import { QuizLiveMonitor } from '@/components/widgets/QuizWidget/components/QuizLiveMonitor';
import { QuizResults } from '@/components/widgets/QuizWidget/components/QuizResults';
import { Spinner } from '@/components/common/Spinner';
import type { ResultsClass } from '@/utils/gradebook/resultsView';
import { firstUngradedAnswer } from '@/utils/gradebook/firstUngradedAnswer';

interface PlcQuizSessionContentProps {
  assignmentId: string;
  view: 'monitor' | 'results';
  gradeStudentUid?: string;
  initialClass?: ResultsClass | null;
  onClose: () => void;
}

const buildConfig = (
  assignment: QuizAssignment,
  view: 'monitor' | 'results'
): QuizConfig => ({
  view,
  selectedQuizId: assignment.quizId,
  selectedQuizTitle: assignment.quizTitle,
  activeAssignmentId: assignment.id,
  activeLiveSessionCode: assignment.code,
  resultsSessionId: null,
  plcMode: !!assignment.plc,
  plcSheetUrl: assignment.plc?.sheetUrl ?? '',
  teacherName: assignment.teacherName ?? '',
  periodName: assignment.periodName ?? '',
  periodNames: assignment.periodNames ?? [],
});

const noBanks = () => Promise.resolve(new Map<string, BankContent>());

export const PlcQuizSessionContent: React.FC<PlcQuizSessionContentProps> = ({
  assignmentId,
  view,
  gradeStudentUid,
  initialClass,
  onClose,
}) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { addToast, rosters } = useDashboard();
  const { loadQuizData } = useQuiz(user?.uid);
  const {
    assignments,
    loading: assignmentsLoading,
    pauseAssignment,
    resumeAssignment,
    deactivateAssignment,
    updateAssignmentSettings,
    setAssignmentExportUrl,
    setAssignmentExportedResponseIds,
    publishResultsForStudents,
    hideResultsForStudents,
    clearResultsOverride,
  } = useQuizAssignments(user?.uid);
  const assignment = useMemo(
    () => assignments.find((a) => a.id === assignmentId) ?? null,
    [assignments, assignmentId]
  );

  const {
    session,
    responses: ownResponses,
    responsesLoaded,
    advanceQuestion,
    endQuizSession,
    removeStudent,
    unlockStudentAttempt,
    reopenStudentAttempt,
    submitForStudent,
    unlockResultsForStudent,
    clearHandForStudent,
    revealAnswer,
    hideAnswer,
  } = useQuizSessionTeacher(assignmentId, assignment?.overridesByStudentUid);
  const responses = useQuizGradedResponses(session?.id, ownResponses);

  const [quizData, setQuizData] = useState<QuizData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [configOverrides, setConfigOverrides] = useState<Partial<QuizConfig>>(
    {}
  );
  const config = useMemo<QuizConfig | null>(
    () =>
      assignment
        ? { ...buildConfig(assignment, view), ...configOverrides }
        : null,
    [assignment, view, configOverrides]
  );

  const libraryFileId = assignment?.quizDriveFileId;
  const frozenFileId = assignmentFrozenFileId(assignment);
  const keyFixSameText = keyFixOptionsFor(assignment).sameTextOnly;
  const driveFileId = frozenFileId ?? libraryFileId;
  useEffect(() => {
    if (!driveFileId) return;
    let cancelled = false;
    void (
      libraryFileId
        ? loadAssignmentAnswerKeyQuiz(
            libraryFileId,
            frozenFileId,
            { loadQuizData, loadBankContentsForQuiz: noBanks },
            { sameTextOnly: keyFixSameText }
          )
        : loadQuizData(driveFileId)
    )
      .then((data) => {
        if (cancelled) return;
        setQuizData(data);
        setLoadError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        logError('PlcQuizSessionContent.loadQuiz', err, { assignmentId });
        setLoadError(
          t('plcDashboard.assignmentSession.loadFailed', {
            defaultValue: 'Could not load this quiz from Google Drive.',
          })
        );
      });
    return () => {
      cancelled = true;
    };
  }, [
    driveFileId,
    libraryFileId,
    frozenFileId,
    keyFixSameText,
    loadQuizData,
    assignmentId,
    t,
  ]);

  const reopenWithCurrentKey = useReopenWithCurrentKey(
    reopenStudentAttempt,
    session,
    user?.uid,
    () => Promise.resolve(quizData)
  );

  const handleUpdateConfig = useCallback((updates: Partial<QuizConfig>) => {
    setConfigOverrides((prev) => ({ ...prev, ...updates }));
  }, []);

  const handleEnd = useCallback(async () => {
    try {
      if (assignment) {
        await deactivateAssignment(assignment.id);
      } else {
        await endQuizSession();
      }
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : t('plcDashboard.assignmentSession.endFailed', {
              defaultValue: 'Failed to end assignment.',
            }),
        'error'
      );
      return;
    }
    onClose();
  }, [assignment, deactivateAssignment, endQuizSession, addToast, t, onClose]);

  const handlePause = useCallback(async () => {
    if (!assignment) return;
    try {
      await pauseAssignment(assignment.id);
      addToast(
        t('plcDashboard.assignmentSession.paused', {
          defaultValue: 'Assignment paused.',
        }),
        'success'
      );
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : t('plcDashboard.assignmentSession.pauseFailed', {
              defaultValue: 'Failed to pause assignment.',
            }),
        'error'
      );
    }
  }, [assignment, pauseAssignment, addToast, t]);

  const handleResume = useCallback(async () => {
    if (!assignment) return;
    try {
      await resumeAssignment(assignment.id);
      addToast(
        t('plcDashboard.assignmentSession.resumed', {
          defaultValue: 'Assignment resumed.',
        }),
        'success'
      );
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : t('plcDashboard.assignmentSession.resumeFailed', {
              defaultValue: 'Failed to resume assignment.',
            }),
        'error'
      );
    }
  }, [assignment, resumeAssignment, addToast, t]);

  const notFound = !assignmentsLoading && !assignment;
  const isLoading =
    !notFound &&
    (!assignment ||
      !config ||
      !quizData ||
      (!!gradeStudentUid && !responsesLoaded));

  if (notFound) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center text-center gap-3 px-6 text-slate-600">
        <AlertTriangle className="w-8 h-8 text-amber-500" />
        <p className="font-bold text-brand-blue-dark">
          {t('plcDashboard.assignmentSession.notFoundTitle', {
            defaultValue: 'Assignment unavailable',
          })}
        </p>
        <p className="text-sm text-slate-500 max-w-md">
          {t('plcDashboard.assignmentSession.notFoundBody', {
            defaultValue: 'It may have been deleted.',
          })}
        </p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center text-center gap-3 px-6 text-slate-600">
        <AlertTriangle className="w-8 h-8 text-amber-500" />
        <p className="font-bold text-brand-blue-dark">{loadError}</p>
      </div>
    );
  }

  if (isLoading || !assignment || !config || !quizData) {
    return (
      <div
        role="status"
        className="h-full w-full flex flex-col items-center justify-center gap-3 text-slate-500"
      >
        <Spinner size="lg" />
        <span className="text-sm">
          {t('plcDashboard.assignmentSession.loading', {
            defaultValue: 'Loading…',
          })}
        </span>
      </div>
    );
  }

  if (view === 'monitor') {
    return session ? (
      <QuizLiveMonitor
        session={session}
        responses={responses}
        quizData={quizData}
        config={config}
        rosters={rosters}
        rosterTargets={assignment}
        responsesLoaded={responsesLoaded}
        hideLiveScoreboard
        onAdvance={async () => {
          await advanceQuestion();
        }}
        onEnd={handleEnd}
        onPause={handlePause}
        onResume={handleResume}
        onUpdateConfig={handleUpdateConfig}
        onRemoveStudent={removeStudent}
        onUnlockStudent={unlockStudentAttempt}
        onReopenStudent={reopenWithCurrentKey}
        onSubmitForStudent={submitForStudent}
        onUnlockResultsForStudent={unlockResultsForStudent}
        onClearHand={clearHandForStudent}
        onRevealAnswer={revealAnswer}
        onHideAnswer={hideAnswer}
        onBack={onClose}
      />
    ) : (
      <div
        role="status"
        className="h-full w-full flex flex-col items-center justify-center gap-3 text-slate-500"
      >
        <Spinner size="lg" />
        <span className="text-sm">
          {t('plcDashboard.assignmentSession.resuming', {
            defaultValue: 'Resuming session…',
          })}
        </span>
      </div>
    );
  }

  const className = initialClass
    ? (session?.classPeriodByClassId?.[initialClass.key] ??
      assignment.periodAccess?.[initialClass.key]?.label ??
      initialClass.name)
    : undefined;
  const gradedElsewhere =
    !!gradeStudentUid &&
    responses.find((r) => r.studentUid === gradeStudentUid)?.classPeriod !==
      className;

  return (
    <QuizResults
      initialPeriod={gradedElsewhere ? undefined : className}
      openGraderOnEnter={
        gradeStudentUid
          ? firstUngradedAnswer(
              quizData,
              responses,
              gradeStudentUid,
              session?.paperWrittenQuestionIds
            )
          : undefined
      }
      quiz={quizData}
      responses={responses}
      config={config}
      session={session}
      paperCopyBatchIds={assignment.paperCopyBatchIds}
      tabWarningsEnabled={session?.tabWarningsEnabled ?? true}
      onBack={onClose}
      onDeleteResponse={removeStudent}
      onUnlockResultsForStudent={unlockResultsForStudent}
      localizedFibAnswers={assignment.localizedFibAnswers ?? null}
      lenientFibLocales={assignment.lenientFibLocales ?? null}
      overridesByStudentUid={assignment.overridesByStudentUid ?? null}
      servedLanguageByStudentUid={assignment.servedLanguageByStudentUid ?? null}
      overridesBySourcedId={assignment.overridesBySourcedId ?? null}
      initialExportUrl={assignment.exportUrl ?? null}
      plcSheetUrl={assignment.plc?.sheetUrl ?? null}
      initialExportedResponseIds={assignment.exportedResponseIds ?? null}
      initialExportedAttempts={assignment.exportedAttempts ?? null}
      onExportUrlSaved={(url) => setAssignmentExportUrl(assignment.id, url)}
      onExportedResponseIdsSaved={(ids, attempts) =>
        setAssignmentExportedResponseIds(assignment.id, ids, attempts)
      }
      studentResultsActions={{
        publish: async (keys, visibility, expiresAt, protection) => {
          return publishResultsForStudents(
            assignment.id,
            quizData,
            keys,
            visibility,
            expiresAt,
            protection
          );
        },
        hide: (keys) => hideResultsForStudents(assignment.id, keys),
        clear: async (keys) => {
          return clearResultsOverride(assignment.id, keys, quizData);
        },
      }}
      onPlcSheetUrlReplaced={async (newUrl) => {
        if (assignment.plc) {
          try {
            await updateAssignmentSettings(assignment.id, {
              plc: { ...assignment.plc, sheetUrl: newUrl },
            });
          } catch (err) {
            logError('PlcQuizSessionContent.plcSheetUrlReplaced', err, {
              assignmentId,
            });
          }
        }
      }}
    />
  );
};
