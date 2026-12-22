import { useCallback, useEffect, useRef } from 'react';
import { WidgetData, QuizConfig, QuizData, ScoreboardConfig } from '@/types';
import { getAssignmentWidgetKind } from '@/utils/quizWidgetKind';
import { useLiveScoreboardSync } from '../useLiveScoreboardSync';
import { useConnectionsEnabled } from '@/hooks/useConnectionsEnabled';
import { followingScoreboard, followLeaderId } from '@/utils/connectionEngine';
import { hasConnectionTab } from '@/components/connections/connectionSummary';
import { openConnectionEditor } from '@/context/connectionsUiStore';
import { useConnectionWidgetTitle } from '@/hooks/useConnectionWidgetTitle';
import { fibGradingFromAssignment } from '@/utils/quizFibAnswers';
import { type QuizAssignment } from '@/types';
import { useAssignmentPseudonymsMulti } from '@/hooks/useAssignmentPseudonyms';

import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { AuthContextType } from '@/context/AuthContextValue';
import type { UseQuizSessionTeacherResult } from '@/hooks/useQuizSession';

interface UseQuizScoreboardLinkArgs {
  widget: WidgetData;
  config: QuizConfig;
  isReview: boolean;
  quizDropsScoreboard: boolean;
  orgId: AuthContextType['orgId'];
  activeDashboard: DashboardContextValue['activeDashboard'];
  rosters: DashboardContextValue['rosters'];
  assignments: QuizAssignment[];
  liveSession: UseQuizSessionTeacherResult['session'];
  liveSessionLoading: boolean;
  responses: UseQuizSessionTeacherResult['responses'];
  liveQuizData: QuizData | null;
  updateWidget: DashboardContextValue['updateWidget'];
  addWidget: DashboardContextValue['addWidget'];
}

export const useQuizScoreboardLink = ({
  widget,
  config,
  isReview,
  quizDropsScoreboard,
  orgId,
  activeDashboard,
  rosters,
  assignments,
  liveSession,
  liveSessionLoading,
  responses,
  liveQuizData,
  updateWidget,
  addWidget,
}: UseQuizScoreboardLinkArgs) => {
  const titleOf = useConnectionWidgetTitle();
  const liveAssessmentOnly =
    !!liveSession && getAssignmentWidgetKind(liveSession) === 'quiz';
  const connectionsOn = useConnectionsEnabled();
  const scoreboardFollow =
    isReview && connectionsOn && activeDashboard
      ? followingScoreboard(
          activeDashboard.connections,
          activeDashboard.widgets,
          widget.id
        )
      : undefined;
  const connectedScoreboardId = scoreboardFollow?.scoreboard.id;
  const hasConnectionTabHere =
    isReview &&
    connectionsOn &&
    !!activeDashboard &&
    hasConnectionTab(
      activeDashboard.connections,
      activeDashboard.widgets,
      widget.id
    );
  const takenScoreboardIds = new Set<string>();
  if (connectionsOn && activeDashboard) {
    for (const w of activeDashboard.widgets) {
      if (w.type !== 'scoreboard') continue;
      const leader = followLeaderId(
        activeDashboard.connections,
        activeDashboard.widgets,
        w.id,
        'teams'
      );
      if (leader && leader !== widget.id) takenScoreboardIds.add(w.id);
    }
  }
  const liveScoreboardLink = scoreboardFollow
    ? {
        name: titleOf(scoreboardFollow.scoreboard),
        onEdit: () => {
          if (!activeDashboard) return;
          openConnectionEditor(
            activeDashboard.id,
            scoreboardFollow.connection,
            activeDashboard.connections ?? []
          );
        },
      }
    : undefined;

  const scoreboardSyncOn =
    !quizDropsScoreboard &&
    ((config.liveScoreboardEnabled ?? false) ||
      (!!connectedScoreboardId &&
        !!liveSession &&
        liveSession.status !== 'ended')) &&
    !liveAssessmentOnly;

  const configRef = useRef(config);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in effects
  configRef.current = config;
  const widgetsRef = useRef(activeDashboard?.widgets);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in effects
  widgetsRef.current = activeDashboard?.widgets;

  const liveClassIds =
    liveSession?.classIds && liveSession.classIds.length > 0
      ? liveSession.classIds
      : liveSession?.classId
        ? [liveSession.classId]
        : [];
  const { byStudentUid } = useAssignmentPseudonymsMulti(
    liveSession?.id ?? null,
    liveClassIds,
    orgId
  );
  const liveAssignment = config.activeAssignmentId
    ? assignments.find((a) => a.id === config.activeAssignmentId)
    : undefined;

  const handleUpdateQuizConfig = useCallback(
    (updates: Partial<QuizConfig>) => {
      updateWidget(widget.id, {
        config: { ...configRef.current, ...updates },
      });
    },
    [updateWidget, widget.id]
  );

  useLiveScoreboardSync({
    enabled: scoreboardSyncOn,
    widgetId: widget.id,
    config,
    widgets: activeDashboard?.widgets,
    responses,
    liveQuizData,
    liveSession,
    rosters,
    connectedScoreboardId,
    connectionsOn,
    takenScoreboardIds,
    byStudentUid,
    fibGrading: fibGradingFromAssignment(liveAssignment),
    updateWidget,
    addWidget,
  });

  useEffect(() => {
    if (!config.liveScoreboardEnabled && !connectedScoreboardId) return;
    const quizStopsSync = quizDropsScoreboard;
    if (!quizStopsSync && !liveSession) return;
    const isEnded = quizStopsSync || liveSession?.status === 'ended';
    const isPaused = liveSession?.status === 'paused';
    if (!isEnded && !isPaused) return;

    const scoreboardId =
      connectedScoreboardId ?? configRef.current.liveScoreboardWidgetId;
    if (scoreboardId) {
      const widgets = widgetsRef.current;
      const scoreboard = widgets?.find((w) => w.id === scoreboardId);
      if (
        scoreboard &&
        (scoreboard.config as ScoreboardConfig).liveQuizWidgetId === widget.id
      ) {
        updateWidget(
          scoreboardId,
          { config: { ...scoreboard.config, liveQuizWidgetId: undefined } },
          { skipHistory: quizStopsSync }
        );
      }
    }
    if (quizStopsSync) {
      updateWidget(
        widget.id,
        { config: { ...configRef.current, liveScoreboardEnabled: false } },
        { skipHistory: true }
      );
    } else if (isEnded && config.liveScoreboardEnabled) {
      handleUpdateQuizConfig({ liveScoreboardEnabled: false });
    }
  }, [
    quizDropsScoreboard,
    liveSession,
    config.liveScoreboardEnabled,
    connectedScoreboardId,
    handleUpdateQuizConfig,
    updateWidget,
    widget.id,
  ]);

  const quizHoldsLiveScoreboard =
    (quizDropsScoreboard ||
      (isReview &&
        connectionsOn &&
        !liveSessionLoading &&
        !scoreboardSyncOn)) &&
    !!activeDashboard?.widgets.some(
      (w) =>
        w.type === 'scoreboard' &&
        (w.config as ScoreboardConfig).liveQuizWidgetId === widget.id
    );
  useEffect(() => {
    if (!quizHoldsLiveScoreboard) return;
    for (const w of widgetsRef.current ?? []) {
      if (
        w.type === 'scoreboard' &&
        (w.config as ScoreboardConfig).liveQuizWidgetId === widget.id
      ) {
        updateWidget(
          w.id,
          { config: { ...w.config, liveQuizWidgetId: undefined } },
          { skipHistory: true }
        );
      }
    }
  }, [quizHoldsLiveScoreboard, updateWidget, widget.id]);

  return {
    liveAssessmentOnly,
    hasConnectionTabHere,
    liveScoreboardLink,
    handleUpdateQuizConfig,
  };
};
