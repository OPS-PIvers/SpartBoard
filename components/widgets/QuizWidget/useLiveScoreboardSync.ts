import { useEffect, useLayoutEffect, useRef } from 'react';
import type {
  ClassRoster,
  QuizConfig,
  QuizResponse,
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
import {
  isRosterMissing,
  losesName,
  renameTeams,
  teamResponseKey,
  type WrittenTeam,
} from './utils/scoreboardNames';

type TeacherSession = ReturnType<typeof useQuizSessionTeacher>;
type Dashboard = ReturnType<typeof useDashboard>;

const periodsFor = (
  periodNames: QuizConfig['periodNames'],
  periodName: QuizConfig['periodName']
) => periodNames ?? (periodName ? [periodName] : []);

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
  const prevScoringRef = useRef<string>('');
  const prevNamingJsonRef = useRef<string>('');
  const writtenTeamsRef = useRef<WrittenTeam[]>([]);
  const writtenSessionRef = useRef<string | undefined>(undefined);
  const pendingRewriteRef = useRef(false);
  const pendingSyncDueRef = useRef<number | null>(null);
  const creatingScoreboardRef = useRef(false);

  useEffect(() => {
    if (!scoreboardSyncOn || !liveQuizData || !liveSession) {
      prevResponsesJsonRef.current = '';
      pendingSyncDueRef.current = null;
      pendingRewriteRef.current = false;
      return;
    }

    if (writtenSessionRef.current !== liveSession.id) {
      writtenSessionRef.current = liveSession.id;
      writtenTeamsRef.current = [];
      prevResponsesJsonRef.current = '';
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
    const scoring = config.liveScoreboardScoring ?? 'per-question';
    const rescored = prevScoringRef.current !== scoring;
    prevScoringRef.current = scoring;
    const naming = JSON.stringify([
      config.liveScoreboardMode,
      buildPinToNameMap(
        rosters,
        periodsFor(config.periodNames, config.periodName)
      ),
    ]);
    const renamed = prevNamingJsonRef.current !== naming;
    prevNamingJsonRef.current = naming;
    const isFirstRun = prevResponsesJsonRef.current === '' || targetMoved;
    const rewrites =
      isFirstRun || rescored || fingerprint !== prevResponsesJsonRef.current;
    const changed = rewrites || renamed;
    const pendingDue = pendingSyncDueRef.current;
    if (!changed && pendingDue === null) return;
    prevResponsesJsonRef.current = fingerprint;
    if (rewrites) pendingRewriteRef.current = true;
    const delay = changed
      ? isFirstRun || rescored || renamed
        ? 500
        : 2000
      : Math.max(0, (pendingDue ?? 0) - Date.now());
    pendingSyncDueRef.current = Date.now() + delay;

    if (liveScoreboardTimerRef.current) {
      clearTimeout(liveScoreboardTimerRef.current);
    }

    liveScoreboardTimerRef.current = setTimeout(() => {
      pendingSyncDueRef.current = null;
      const rewriting = pendingRewriteRef.current;
      pendingRewriteRef.current = false;
      const currentConfig = configRef.current;
      const scoringMode = currentConfig.liveScoreboardScoring ?? 'per-question';
      const periods = periodsFor(
        currentConfig.periodNames,
        currentConfig.periodName
      );
      const pinToName = buildPinToNameMap(rosters, periods);
      const connectedId = connectedScoreboardRef.current;
      const displayMode =
        currentConfig.liveScoreboardMode ??
        (connectedId && Object.keys(pinToName).length > 0 ? 'name' : 'pin');
      const keepsNameOf = (response: QuizResponse) =>
        currentConfig.liveScoreboardMode !== 'pin' &&
        isRosterMissing(
          rosters,
          response.classPeriod ? [response.classPeriod] : periods
        );
      const ssoNames = byStudentUidRef.current;
      const labelOf = (response: QuizResponse) => {
        const resolvedName = resolveResponseDisplayName(
          response,
          pinToName,
          ssoNames
        );
        return displayMode === 'name' || !response.pin
          ? resolvedName
          : `PIN ${response.pin}`;
      };

      const widgets = widgetsRef.current;
      const existingScoreboard = liveScoreboardTarget(
        widgets,
        connectedId,
        currentConfig.liveScoreboardWidgetId,
        takenScoreboardIdsRef.current,
        widgetId
      );
      const existingConfig = existingScoreboard?.config as
        ScoreboardConfig | undefined;

      if (!rewriting) {
        if (!existingScoreboard) return;
        const relabeled = renameTeams(
          existingConfig?.teams ?? [],
          writtenTeamsRef.current,
          (responseKey, shown) => {
            const response = responses.find(
              (r) => teamResponseKey(r) === responseKey
            );
            if (!response) return undefined;
            const label = labelOf(response);
            return keepsNameOf(response) && losesName(response, label, shown)
              ? undefined
              : label;
          }
        );
        writtenTeamsRef.current = relabeled.written;
        if (relabeled.teams) {
          updateWidget(existingScoreboard.id, {
            config: {
              ...existingScoreboard.config,
              teams: relabeled.teams,
            },
          });
        }
        return;
      }

      let rows: { response: QuizResponse; team: ScoreboardTeam }[];
      if (scoringMode === 'per-question' && !isGameSession(liveSession)) {
        const questions = liveQuizData.questions;
        const gamified = isGamificationActive(liveSession);
        rows = responses.map((r) => {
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
          return {
            response: r,
            team: {
              id: responseTeamId(r),
              name: labelOf(r),
              score,
              color:
                SCOREBOARD_COLORS[
                  responseColorIndex(r, SCOREBOARD_COLORS.length)
                ],
            },
          };
        });
      } else {
        rows = responses.flatMap((response) =>
          buildScoreboardTeams(
            [response],
            liveQuizData.questions,
            displayMode,
            pinToName,
            liveSession,
            ssoNames,
            fibGradingRef.current
          ).map((team) => ({ response, team }))
        );
      }
      rows.sort((a, b) => b.team.score - a.team.score);

      const lastLabels = new Map(
        writtenTeamsRef.current.map((w) => [w.responseKey, w.label])
      );
      const newTeams = rows.map(({ response, team }) => {
        const shown = lastLabels.get(teamResponseKey(response));
        return keepsNameOf(response) && losesName(response, team.name, shown)
          ? { ...team, name: shown }
          : team;
      });
      writtenTeamsRef.current = newTeams.map((team, i) => ({
        teamId: team.id,
        responseKey: teamResponseKey(rows[i].response),
        label: team.name,
      }));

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
