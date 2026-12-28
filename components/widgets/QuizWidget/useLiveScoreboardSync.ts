import { useEffect, useLayoutEffect, useRef } from 'react';
import type {
  ClassRoster,
  QuizConfig,
  ScoreboardConfig,
  ScoreboardTeam,
  WidgetData,
} from '@/types';
import type { useDashboard } from '@/context/useDashboard';
import type { useAssignmentPseudonymsMulti } from '@/hooks/useAssignmentPseudonyms';
import type { useQuizSessionTeacher } from '@/hooks/useQuizSession';
import type { FibGradingContext } from '@/utils/quizFibAnswers';
import { isGameSession } from '@/utils/reviewResults';
import { SCOREBOARD_COLORS } from '@/config/scoreboard';
import type { useLiveSessionQuiz } from './useLiveSessionQuiz';
import {
  buildPinToNameMap,
  buildScoreboardTeams,
  liveScoreboardTarget,
  getEarnedPoints,
  getMaxAnsweredPoints,
  isGamificationActive,
} from './utils/quizScoreboard';
import {
  resolveResponseDisplayName,
  responseTeamId,
  responseColorIndex,
} from './utils/resolveDisplayName';

type TeacherSession = ReturnType<typeof useQuizSessionTeacher>;
type Dashboard = ReturnType<typeof useDashboard>;

const pinNamesFor = (
  rosters: ClassRoster[],
  periodNames: QuizConfig['periodNames'],
  periodName: QuizConfig['periodName']
) =>
  buildPinToNameMap(rosters, periodNames ?? (periodName ? [periodName] : []));

interface LiveScoreboardSyncArgs {
  enabled: boolean;
  widgetId: string;
  config: QuizConfig;
  widgets: WidgetData[] | undefined;
  responses: TeacherSession['responses'];
  liveQuizData: ReturnType<typeof useLiveSessionQuiz>;
  liveSession: TeacherSession['session'];
  rosters: ClassRoster[];
  connectedScoreboardId: string | undefined;
  connectionsOn: boolean;
  takenScoreboardIds: Set<string>;
  byStudentUid: ReturnType<typeof useAssignmentPseudonymsMulti>['byStudentUid'];
  fibGrading: FibGradingContext;
  updateWidget: Dashboard['updateWidget'];
  addWidget: Dashboard['addWidget'];
}

export function useLiveScoreboardSync({
  enabled: scoreboardSyncOn,
  widgetId,
  config,
  widgets: dashboardWidgets,
  responses,
  liveQuizData,
  liveSession,
  rosters,
  connectedScoreboardId,
  connectionsOn,
  takenScoreboardIds,
  byStudentUid,
  fibGrading,
  updateWidget,
  addWidget,
}: LiveScoreboardSyncArgs): void {
  const connectedScoreboardRef = useRef(connectedScoreboardId);
  const takenScoreboardIdsRef = useRef(takenScoreboardIds);
  const configRef = useRef(config);
  const widgetsRef = useRef(dashboardWidgets);
  const byStudentUidRef = useRef(byStudentUid);
  const fibGradingRef = useRef(fibGrading);
  useLayoutEffect(() => {
    connectedScoreboardRef.current = connectedScoreboardId;
    takenScoreboardIdsRef.current = takenScoreboardIds;
    configRef.current = config;
    widgetsRef.current = dashboardWidgets;
    byStudentUidRef.current = byStudentUid;
    fibGradingRef.current = fibGrading;
  });
  const lastSyncTargetRef = useRef<string | undefined>(undefined);
  const liveScoreboardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const prevResponsesJsonRef = useRef<string>('');
  const prevSettingsJsonRef = useRef<string>('');
  const pendingSyncDueRef = useRef<number | null>(null);
  const creatingScoreboardRef = useRef(false);

  useEffect(() => {
    if (!scoreboardSyncOn || !liveQuizData || !liveSession) {
      prevResponsesJsonRef.current = '';
      pendingSyncDueRef.current = null;
      return;
    }

    const fingerprint = responses
      .map(
        (r) =>
          `${r.studentUid}:${r.status}:${r.answers.map((a) => `${a.questionId}=${a.answer}@${a.answeredAt ?? 0}+${a.speedBonus ?? 0}`).join(',')}`
      )
      .sort()
      .join('|');

    const targetMoved = lastSyncTargetRef.current !== connectedScoreboardId;
    lastSyncTargetRef.current = connectedScoreboardId;
    const settings = JSON.stringify([
      config.liveScoreboardScoring,
      config.liveScoreboardMode,
      pinNamesFor(rosters, config.periodNames, config.periodName),
    ]);
    const settingsChanged = prevSettingsJsonRef.current !== settings;
    prevSettingsJsonRef.current = settings;
    const isFirstRun =
      prevResponsesJsonRef.current === '' || targetMoved || settingsChanged;
    const changed = isFirstRun || fingerprint !== prevResponsesJsonRef.current;
    const pendingDue = pendingSyncDueRef.current;
    if (!changed && pendingDue === null) return;
    prevResponsesJsonRef.current = fingerprint;
    const delay = changed
      ? isFirstRun
        ? 500
        : 2000
      : Math.max(0, (pendingDue ?? 0) - Date.now());
    pendingSyncDueRef.current = Date.now() + delay;

    if (liveScoreboardTimerRef.current) {
      clearTimeout(liveScoreboardTimerRef.current);
    }

    liveScoreboardTimerRef.current = setTimeout(() => {
      pendingSyncDueRef.current = null;
      const currentConfig = configRef.current;
      const scoringMode = currentConfig.liveScoreboardScoring ?? 'per-question';
      const pinToName = pinNamesFor(
        rosters,
        currentConfig.periodNames,
        currentConfig.periodName
      );
      const connectedId = connectedScoreboardRef.current;
      const displayMode =
        currentConfig.liveScoreboardMode ??
        (connectedId && Object.keys(pinToName).length > 0 ? 'name' : 'pin');

      const allResponses = responses;

      let newTeams: ScoreboardTeam[];
      if (scoringMode === 'per-question' && !isGameSession(liveSession)) {
        const questions = liveQuizData.questions;
        const gamified = isGamificationActive(liveSession);
        const ssoNames = byStudentUidRef.current;
        newTeams = allResponses
          .map((r) => {
            const maxAnsweredPoints = getMaxAnsweredPoints(r, questions);
            const earned = getEarnedPoints(
              r,
              questions,
              liveSession,
              fibGradingRef.current
            );
            const score = gamified
              ? earned
              : maxAnsweredPoints > 0
                ? Math.round((earned / maxAnsweredPoints) * 100)
                : 0;
            return { response: r, score };
          })
          .sort((a, b) => b.score - a.score)
          .map(({ response, score }) => {
            const resolvedName = resolveResponseDisplayName(
              response,
              pinToName,
              ssoNames
            );
            const pinModeName = response.pin
              ? `PIN ${response.pin}`
              : resolvedName;
            return {
              id: responseTeamId(response),
              name: displayMode === 'name' ? resolvedName : pinModeName,
              score,
              color:
                SCOREBOARD_COLORS[
                  responseColorIndex(response, SCOREBOARD_COLORS.length)
                ],
            };
          });
      } else {
        newTeams = buildScoreboardTeams(
          allResponses,
          liveQuizData.questions,
          displayMode,
          pinToName,
          liveSession,
          byStudentUidRef.current,
          fibGradingRef.current
        );
      }

      const widgets = widgetsRef.current;
      const existingScoreboard = liveScoreboardTarget(
        widgets,
        connectedId,
        currentConfig.liveScoreboardWidgetId,
        takenScoreboardIdsRef.current,
        widgetId
      );

      for (const w of widgets ?? []) {
        if (
          connectionsOn &&
          w.type === 'scoreboard' &&
          w.id !== existingScoreboard?.id &&
          (w.config as ScoreboardConfig).liveQuizWidgetId === widgetId
        ) {
          updateWidget(
            w.id,
            { config: { ...w.config, liveQuizWidgetId: undefined } },
            { skipHistory: true }
          );
        }
      }

      if (existingScoreboard) {
        const staleHistory = (existingScoreboard.config as ScoreboardConfig)
          .history?.length;
        updateWidget(existingScoreboard.id, {
          config: {
            ...existingScoreboard.config,
            teams: newTeams,
            liveQuizWidgetId: widgetId,
            ...(staleHistory ? { history: [] } : {}),
          },
        });
        if (currentConfig.liveScoreboardWidgetId !== existingScoreboard.id) {
          updateWidget(widgetId, {
            config: {
              ...currentConfig,
              liveScoreboardWidgetId: existingScoreboard.id,
            },
          });
        }
        creatingScoreboardRef.current = false;
      } else if (!creatingScoreboardRef.current) {
        creatingScoreboardRef.current = true;
        addWidget('scoreboard', {
          config: {
            teams: newTeams,
            layout: 'rows',
            liveQuizWidgetId: widgetId,
          },
        });
        requestAnimationFrame(() => {
          creatingScoreboardRef.current = false;
        });
      }
    }, delay);

    return () => {
      if (liveScoreboardTimerRef.current) {
        clearTimeout(liveScoreboardTimerRef.current);
      }
    };
    // Re-run on data and primitive flags only; config and widgets come from refs because this effect writes to them.
  }, [
    scoreboardSyncOn,
    config.liveScoreboardScoring,
    config.liveScoreboardMode,
    config.liveScoreboardWidgetId,
    connectedScoreboardId,
    connectionsOn,
    config.periodNames,
    config.periodName,
    responses,
    liveQuizData,
    liveSession,
    rosters,
    updateWidget,
    addWidget,
    widgetId,
  ]);
}
