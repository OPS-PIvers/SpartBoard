/**
 * PlcQuizSessionContent — the quiz half of the PLC assignment session modal.
 *
 * Extracted verbatim from the former monolithic `PlcAssignmentSessionModal`
 * so the shared `Modal` shell (and the `bg-white` light surface) can be
 * reused by the video-activity path. Behavior is unchanged: given an
 * `assignmentId` (which is also the live quiz-session doc id), it owns its
 * own data via `useQuizSessionTeacher` (session + responses + every action
 * callback), finds the assignment doc via `useQuizAssignments`, and hydrates
 * the answer key from Drive. It then renders the existing `QuizLiveMonitor` /
 * `QuizResults` presentational components.
 *
 * The live-scoreboard toggle is hidden (`hideLiveScoreboard`) because it
 * publishes to a board scoreboard widget that doesn't exist behind this modal.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Loader2 } from 'lucide-react';
import type { QuizAssignment, QuizConfig, QuizData } from '@/types';
import type { BankContent } from '@/utils/questionBanks';
import { useAuth } from '@/context/useAuth';
import { deleteQuizAttempt } from '@/utils/deleteQuizAttempt';
import { useReopenWithCurrentKey } from '@/hooks/quizAssignments/refreshScoreKey';
import { useDashboard } from '@/context/useDashboard';
import { useQuiz } from '@/hooks/useQuiz';
import { useQuizAssignments } from '@/hooks/useQuizAssignments';
import { useQuizSessionTeacher } from '@/hooks/useQuizSession';
import { logError } from '@/utils/logError';
import {
  assignmentFrozenFileId,
  keyFixOptionsFor,
  loadAssignmentAnswerKeyQuiz,
} from '@/utils/quizAssignBankDraw';
import { QuizLiveMonitor } from '@/components/widgets/QuizWidget/components/QuizLiveMonitor';
import { QuizResults } from '@/components/widgets/QuizWidget/components/QuizResults';

interface PlcQuizSessionContentProps {
  /** Assignment UUID — also the live quiz-session doc id. */
  assignmentId: string;
  view: 'monitor' | 'results';
  onClose: () => void;
}

/**
 * Build the synthetic QuizConfig the monitor/results components read. There's
 * no widget on the board to source this from, so it's derived from the
 * assignment doc and held in local ephemeral state (the only writer,
 * `onUpdateConfig`, is the hidden live-scoreboard toggle).
 */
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

/** Bank keys aren't loaded here; bank questions keep their as-assigned keys. */
const noBanks = () => Promise.resolve(new Map<string, BankContent>());

export const PlcQuizSessionContent: React.FC<PlcQuizSessionContentProps> = ({
  assignmentId,
  view,
  onClose,
}) => {
  const { t } = useTranslation();
  const { user, canAccessFeature } = useAuth();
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
  const {
    session,
    responses,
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
  } = useQuizSessionTeacher(assignmentId);

  const assignment = useMemo(
    () => assignments.find((a) => a.id === assignmentId) ?? null,
    [assignments, assignmentId]
  );

  const [quizData, setQuizData] = useState<QuizData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Ephemeral display config — derived from the assignment, with local
  // overrides layered on top. The only writer is the monitor's
  // onUpdateConfig; nothing is persisted (there's no widget behind the modal).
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

  // Frozen assignments grade against the copy saved at assign, under the quiz's current keys and points.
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

  // The owner's reopen grades the resubmit with today's answer settings.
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
    // "End" = deactivate (kills the student URL, preserves responses).
    // Confirmation happens inside QuizLiveMonitor. QuizLiveMonitor only
    // resets its busy flag (try/finally) and doesn't surface rejections, so
    // catch here and keep the modal open if deactivation failed.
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
  const isLoading = !notFound && (!assignment || !config || !quizData);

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
        <Loader2 className="w-8 h-8 animate-spin" aria-hidden="true" />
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
        onDeleteAttempt={
          canAccessFeature('delete-attempt')
            ? (key, attempt) => deleteQuizAttempt(session.id, key, attempt)
            : undefined
        }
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
        <Loader2 className="w-8 h-8 animate-spin" aria-hidden="true" />
        <span className="text-sm">
          {t('plcDashboard.assignmentSession.resuming', {
            defaultValue: 'Resuming session…',
          })}
        </span>
      </div>
    );
  }

  return (
    <QuizResults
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
