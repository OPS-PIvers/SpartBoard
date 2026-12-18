import type { ScoreboardConfig, WidgetConnection, WidgetData } from '@/types';
import { appendScoreHistory } from '@/components/widgets/Scoreboard/history';
import { followerIds } from '@/utils/connectionEngine';

export const connectedScoreboardIds = (
  connections: WidgetConnection[] | undefined,
  widgets: WidgetData[],
  meterId: string
): string[] => {
  const ids = followerIds(connections, widgets, meterId);
  return widgets
    .filter((w) => w.type === 'scoreboard' && ids.includes(w.id))
    .map((w) => w.id);
};

export const findTeamScoreboard = (
  widgets: readonly WidgetData[],
  scoreboardId: string | null | undefined,
  teamId: string,
  connectedIds: readonly string[] = []
): WidgetData | undefined => {
  const connected = connectedIds.length > 0;
  const pinnedId =
    scoreboardId && (!connected || connectedIds.includes(scoreboardId))
      ? scoreboardId
      : null;
  return widgets.find((w) => {
    if (w.type !== 'scoreboard') return false;
    if (connected && !connectedIds.includes(w.id)) return false;
    if (pinnedId && w.id !== pinnedId) return false;
    const config = w.config as ScoreboardConfig;
    if (config.liveQuizWidgetId) return false;
    return (
      Array.isArray(config.teams) && config.teams.some((t) => t.id === teamId)
    );
  });
};

export const awardPoint = (
  config: ScoreboardConfig,
  teamId: string
): ScoreboardConfig => {
  const teams = Array.isArray(config.teams) ? config.teams : [];
  const before = teams.find((t) => t.id === teamId);
  if (!before) return config;
  const next: ScoreboardConfig = {
    ...config,
    teams: teams.map((t) =>
      t.id === teamId ? { ...t, score: t.score + 1 } : t
    ),
  };
  next.history = appendScoreHistory(config.history, [
    { teamId, from: before.score, to: before.score + 1 },
  ]);
  return next;
};
