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
  // The Scoreboard the last sync wrote to, so a switched target syncs at once.
  const lastSyncTargetRef = useRef<string | undefined>(undefined);
  const liveScoreboardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const prevResponsesJsonRef = useRef<string>('');
  // When a scheduled sync is due, so a re-run for another reason keeps it.
  const pendingSyncDueRef = useRef<number | null>(null);
  const creatingScoreboardRef = useRef(false);

  useEffect(() => {
    if (!scoreboardSyncOn || !liveQuizData || !liveSession) {
      // Reset fingerprint when disabled so re-enabling triggers an immediate sync
      prevResponsesJsonRef.current = '';
      pendingSyncDueRef.current = null;
      return;
    }

    // Compute a fingerprint including answer content to detect changes.
    // First-run detection uses the empty-prev check below. Use studentUid
    // as the row identity since SSO joiners have no `pin` — anonymous
    // joiners' studentUid is their (stable) anon Firebase Auth uid.
    const fingerprint = responses
      .map(
        (r) =>
          `${r.studentUid}:${r.status}:${r.answers.map((a) => `${a.questionId}=${a.answer}@${a.answeredAt ?? 0}+${a.speedBonus ?? 0}`).join(',')}`
      )
      .sort()
      .join('|');

    // Allow first-run when the scoreboard was just enabled (prev is empty) or the connection moved
    const targetMoved = lastSyncTargetRef.current !== connectedScoreboardId;
    lastSyncTargetRef.current = connectedScoreboardId;
    const isFirstRun = prevResponsesJsonRef.current === '' || targetMoved;
    const changed = isFirstRun || fingerprint !== prevResponsesJsonRef.current;
    const pendingDue = pendingSyncDueRef.current;
    if (!changed && pendingDue === null) return;
    prevResponsesJsonRef.current = fingerprint;
    // A sync the last cleanup cancelled is rescheduled for the time it was due.
    const delay = changed
      ? isFirstRun
        ? 500
        : 2000
      : Math.max(0, (pendingDue ?? 0) - Date.now());
    pendingSyncDueRef.current = Date.now() + delay;

    // Debounce the scoreboard update
    if (liveScoreboardTimerRef.current) {
      clearTimeout(liveScoreboardTimerRef.current);
    }

    liveScoreboardTimerRef.current = setTimeout(
      () => {
        pendingSyncDueRef.current = null;
        const currentConfig = configRef.current;
        const scoringMode =
          currentConfig.liveScoreboardScoring ?? 'per-question';
        const pinToName = buildPinToNameMap(
          rosters,
          currentConfig.periodNames ??
            (currentConfig.periodName ? [currentConfig.periodName] : [])
        );
        const connectedId = connectedScoreboardRef.current;
        // A connection never set the mode, so it starts where the settings select shows it.
        const displayMode =
          currentConfig.liveScoreboardMode ??
          (connectedId && Object.keys(pinToName).length > 0 ? 'name' : 'pin');

        // Include ALL responses — joined students appear at 0 score, in-progress
        // get a running score, completed get their final score.
        const allResponses = responses;

        let newTeams: ScoreboardTeam[];
        // A Review game has no running accuracy; it always syncs its points.
        if (scoringMode === 'per-question' && !isGameSession(liveSession)) {
          // Per-question mode: running accuracy — percentage of answered questions
          // scored correctly (not total quiz points). This gives meaningful live
          // feedback before quiz completion, unlike the final score which divides
          // by total points and would show low percentages for students mid-quiz.
          const questions = liveQuizData.questions;
          const gamified = isGamificationActive(liveSession);
          // SSO `studentRole` rows have no `pin` — fall back to studentUid
          // for both the team id and the color hash, and pull names from
          // the ClassLink lookup. `byStudentUidRef.current` is the latest
          // map, captured here so we don't need to wire it as a debounce
          // dependency.
          const ssoNames = byStudentUidRef.current;
          newTeams = allResponses
            .map((r) => {
              // Deduped the same way getEarnedPoints dedupes its numerator —
              // see getMaxAnsweredPoints's doc for why an undeduped sum here
              // deflates the running accuracy on an arrayUnion race.
              const maxAnsweredPoints = getMaxAnsweredPoints(r, questions);
              const earned = getEarnedPoints(
                r,
                questions,
                liveSession,
                fibGradingRef.current
              );
              // When gamification is active, show raw points to avoid >100% values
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
          // Completion mode: uses total quiz points as denominator, so
          // in-progress students show partial scores proportional to
          // what they've answered out of the entire quiz.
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

        // Find or create scoreboard widget
        const widgets = widgetsRef.current;
        const existingScoreboard = liveScoreboardTarget(
          widgets,
          connectedId,
          currentConfig.liveScoreboardWidgetId,
          takenScoreboardIdsRef.current,
          widgetId
        );

        // A Scoreboard this Review left (connection moved) drops its LIVE badge.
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
          // Manual score history no longer matches quiz-built teams.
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
          // Guard against creating duplicate scoreboards while addWidget is async
          creatingScoreboardRef.current = true;
          addWidget('scoreboard', {
            config: {
              teams: newTeams,
              layout: 'rows',
              liveQuizWidgetId: widgetId,
            },
          });
          // Reset the lock after a tick so subsequent updates can find and update
          // the newly created scoreboard.
          requestAnimationFrame(() => {
            creatingScoreboardRef.current = false;
          });
        }
      },
      delay // Shorter on first enable
    );

    return () => {
      if (liveScoreboardTimerRef.current) {
        clearTimeout(liveScoreboardTimerRef.current);
      }
    };
    // Only re-trigger on actual data changes (responses) and primitive config flags.
    // config object and activeDashboard.widgets are read via refs to avoid
    // infinite re-trigger cycles (this effect writes to both).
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
