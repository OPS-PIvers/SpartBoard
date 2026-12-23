import { doc, getDoc } from 'firebase/firestore';
import type {
  QuizAssignment,
  QuizConfig,
  QuizData,
  QuizMetadata,
} from '@/types';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { DialogContextValue } from '@/context/DialogContextValue';
import type { UseQuizAssignmentsResult } from '@/hooks/useQuizAssignments';
import { QUIZ_SESSIONS_COLLECTION } from '@/hooks/useQuizSession';
import { latestArchivedAssignment } from '@/components/widgets/QuizWidget/utils/latestArchivedAssignment';
import { db, functions } from '@/config/firebase';
import { logError } from '@/utils/logError';
import {
  offerToolColumnRemoval,
  offerToolColumnsRemoval,
  sessionHasToolColumn,
} from '@/utils/schoologyToolColumns';
import { isStaffAudience } from '@/utils/staffAudience';

async function isStaffQuizAssignment(a: QuizAssignment): Promise<boolean> {
  if (isStaffAudience(a)) return true;
  try {
    const snap = await getDoc(doc(db, QUIZ_SESSIONS_COLLECTION, a.id));
    return isStaffAudience(snap.data());
  } catch {
    return false;
  }
}

interface UseQuizArchiveActionsArgs {
  widgetId: string;
  config: QuizConfig;
  quizzes: QuizMetadata[];
  kindAssignments: QuizAssignment[];
  addToast: DashboardContextValue['addToast'];
  updateWidget: DashboardContextValue['updateWidget'];
  showConfirm: DialogContextValue['showConfirm'];
  loadAnswerKeyQuiz: (
    meta: QuizMetadata,
    assignment: QuizAssignment
  ) => Promise<QuizData | null>;
  pauseAssignment: UseQuizAssignmentsResult['pauseAssignment'];
  resumeAssignment: UseQuizAssignmentsResult['resumeAssignment'];
  deactivateAssignment: UseQuizAssignmentsResult['deactivateAssignment'];
  reopenAssignment: UseQuizAssignmentsResult['reopenAssignment'];
  deleteAssignment: UseQuizAssignmentsResult['deleteAssignment'];
  setEditingAssignment: (assignment: QuizAssignment) => void;
}

export const useQuizArchiveActions = ({
  widgetId,
  config,
  quizzes,
  kindAssignments,
  addToast,
  updateWidget,
  showConfirm,
  loadAnswerKeyQuiz,
  pauseAssignment,
  resumeAssignment,
  deactivateAssignment,
  reopenAssignment,
  deleteAssignment,
  setEditingAssignment,
}: UseQuizArchiveActionsArgs) => {
  const openArchiveMonitor = async (a: QuizAssignment): Promise<boolean> => {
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
      widgetId,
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
      widgetId,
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

  const openLatestResults = async (meta: QuizMetadata) => {
    const a = latestArchivedAssignment(kindAssignments, meta.id);
    if (!a) {
      addToast('This quiz has no finished assignment yet.', 'info');
      return;
    }
    const data = await loadAnswerKeyQuiz(meta, a);
    if (!data) return;
    updateWidget(
      widgetId,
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
  };

  const startAssignment = async (a: QuizAssignment) => {
    const periods = a.periodNames ?? (a.periodName ? [a.periodName] : []);
    if (periods.length === 0 && !(await isStaffQuizAssignment(a))) {
      addToast(
        'Select at least one class period before starting. Open Settings to add periods.',
        'error'
      );
      setEditingAssignment(a);
      return;
    }
    const meta = quizzes.find((q) => q.id === a.quizId);
    if (!meta) {
      addToast('Quiz is no longer in your library — cannot start.', 'error');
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
    if (a.openedAt != null) addToast('Assignment resumed.', 'success');
    updateWidget(
      widgetId,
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
  };

  const pauseOrResume = async (a: QuizAssignment) => {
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
  };

  const deactivate = async (a: QuizAssignment) => {
    const isViewOnlyAssignment = a.mode === 'view-only';
    try {
      await deactivateAssignment(a.id);
      addToast(
        isViewOnlyAssignment
          ? 'Share ended.'
          : `${a.quizTitle} is closed for all classes.`,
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
  };

  const reopen = async (a: QuizAssignment) => {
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
  };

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

  const deleteManyAssignments = async (list: QuizAssignment[]) => {
    const columns: string[] = [];
    const results = await Promise.allSettled(
      list.map(async (a) => {
        const hadColumn = await sessionHasToolColumn('quiz', a.id);
        await deleteAssignment(a.id);
        if (hadColumn) columns.push(a.id);
      })
    );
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
  };

  return {
    openArchiveMonitor,
    openArchiveResults,
    openLatestResults,
    startAssignment,
    pauseOrResume,
    deactivate,
    reopen,
    deleteQuizAssignment,
    deleteManyAssignments,
  };
};
