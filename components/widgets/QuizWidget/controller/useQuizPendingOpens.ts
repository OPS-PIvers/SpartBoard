import React, { useCallback } from 'react';
import { WidgetData, QuizConfig, QuizMetadata, QuizData } from '@/types';
import { useQuizLoader } from '@/hooks/useQuizLoader';
import { type QuizAssignment } from '@/types';
import { usePendingQuizPreview } from '../usePendingQuizPreview';
import { useClaudeReview } from '@/hooks/useClaudeReview';

import type { DashboardContextValue } from '@/context/DashboardContextValue';

interface UseQuizPendingOpensArgs {
  widget: WidgetData;
  config: QuizConfig;
  isReview: boolean;
  quizzes: QuizMetadata[];
  quizzesLoading: boolean;
  assignments: QuizAssignment[];
  kindAssignments: QuizAssignment[];
  assignmentsLoading: boolean;
  clearPendingAssignmentSetup: DashboardContextValue['clearPendingAssignmentSetup'];
  clearPendingAssignmentEdit: DashboardContextValue['clearPendingAssignmentEdit'];
  pendingAssignmentEditId: DashboardContextValue['pendingAssignmentEditId'];
  pendingQuizReveal: DashboardContextValue['pendingQuizReveal'];
  clearPendingQuizReveal: DashboardContextValue['clearPendingQuizReveal'];
  setEditingAssignment: (assignment: QuizAssignment) => void;
  setEditingQuiz: (quiz: QuizData | null) => void;
  setEditingMeta: (meta: QuizMetadata | null) => void;
  updateWidget: DashboardContextValue['updateWidget'];
  loadQuiz: ReturnType<typeof useQuizLoader>['loadQuiz'];
  loadAnswerKeyQuiz: ReturnType<typeof useQuizLoader>['loadAnswerKeyQuiz'];
  withSampleBankDraw: ReturnType<typeof useQuizLoader>['withSampleBankDraw'];
  setLoadedQuizFileId: ReturnType<typeof useQuizLoader>['setLoadedQuizFileId'];
  setLoadedQuizData: ReturnType<typeof useQuizLoader>['setLoadedQuizData'];
  isDistrictCopy: (quiz: QuizMetadata) => boolean;
  setView: (view: QuizConfig['view']) => void;
  claudeReview: ReturnType<typeof useClaudeReview>;
}

export const useQuizPendingOpens = ({
  widget,
  config,
  isReview,
  quizzes,
  quizzesLoading,
  assignments,
  kindAssignments,
  assignmentsLoading,
  clearPendingAssignmentSetup,
  clearPendingAssignmentEdit,
  pendingAssignmentEditId,
  pendingQuizReveal,
  clearPendingQuizReveal,
  setEditingAssignment,
  setEditingQuiz,
  setEditingMeta,
  updateWidget,
  loadQuiz,
  loadAnswerKeyQuiz,
  withSampleBankDraw,
  setLoadedQuizFileId,
  setLoadedQuizData,
  isDistrictCopy,
  setView,
  claudeReview,
}: UseQuizPendingOpensArgs) => {
  React.useEffect(() => {
    return () => {
      clearPendingAssignmentSetup();
      clearPendingAssignmentEdit();
    };
  }, [clearPendingAssignmentSetup, clearPendingAssignmentEdit]);

  React.useEffect(() => {
    if (!pendingAssignmentEditId) return;
    const target = assignments.find((a) => a.id === pendingAssignmentEditId);
    if (!target) return;
    setEditingAssignment(target);
    clearPendingAssignmentEdit();
  }, [
    pendingAssignmentEditId,
    assignments,
    clearPendingAssignmentEdit,
    setEditingAssignment,
  ]);

  const openQuizEditor = useCallback(
    async (meta: QuizMetadata) => {
      const data = await loadQuiz(meta);
      if (data && isDistrictCopy(meta)) {
        setLoadedQuizFileId(null);
        setLoadedQuizData(await withSampleBankDraw(data));
        setView('preview');
        return;
      }
      if (data) {
        setEditingQuiz(data);
        setEditingMeta(meta);
        claudeReview.markReviewed(meta);
      }
    },
    [
      loadQuiz,
      isDistrictCopy,
      withSampleBankDraw,
      setLoadedQuizFileId,
      setLoadedQuizData,
      setView,
      claudeReview,
      setEditingQuiz,
      setEditingMeta,
    ]
  );

  React.useEffect(() => {
    if (!pendingQuizReveal) return;
    if (
      pendingQuizReveal.widgetId === null
        ? isReview
        : pendingQuizReveal.widgetId !== widget.id
    )
      return;
    if (quizzesLoading || assignmentsLoading) return;
    clearPendingQuizReveal();
    const meta = quizzes.find(
      (q) => q.sync?.groupId === pendingQuizReveal.syncGroupId
    );
    const live =
      meta && pendingQuizReveal.target === 'monitor'
        ? kindAssignments.filter(
            (a) => a.quizId === meta.id && a.status === 'active'
          )
        : [];
    if (meta && live.length === 1) {
      const a = live[0];
      void loadAnswerKeyQuiz(meta, a).then((data) => {
        if (!data) return;
        updateWidget(
          widget.id,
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
      });
      return;
    }

    if (meta && live.length === 0) void openQuizEditor(meta);
    updateWidget(widget.id, {
      config: {
        ...config,
        view: 'manager',
        managerTab: live.length > 1 ? 'active' : 'library',
      },
    });
  }, [
    pendingQuizReveal,
    isReview,
    widget.id,
    quizzesLoading,
    assignmentsLoading,
    clearPendingQuizReveal,
    quizzes,
    kindAssignments,
    loadAnswerKeyQuiz,
    openQuizEditor,
    updateWidget,
    config,
  ]);

  usePendingQuizPreview({
    widgetId: widget.id,
    pendingId: config.pendingPreviewQuizId,
    ...{ quizzesLoading, quizzes, loadQuiz },
    showQuiz: async (data) => {
      setLoadedQuizFileId(null);
      setLoadedQuizData(await withSampleBankDraw(data));
    },
  });

  return { openQuizEditor };
};
