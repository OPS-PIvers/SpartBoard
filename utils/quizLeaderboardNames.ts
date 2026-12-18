import type { QuizLeaderboardEntry } from '@/types';

export const LIVE_LEADERBOARD_COLLECTION = 'live';
export const LIVE_LEADERBOARD_DOC = 'leaderboard';

export type LeaderboardNames = Record<string, string>;

export function splitLeaderboardNames(entries: QuizLeaderboardEntry[]): {
  entries: QuizLeaderboardEntry[];
  names: LeaderboardNames;
} {
  const names: LeaderboardNames = {};
  const rows = entries.map(({ name, ...rest }) => {
    if (name && rest.studentUid) names[rest.studentUid] = name;
    return rest;
  });
  return { entries: rows, names };
}

export function readLeaderboardNames(data: unknown): LeaderboardNames {
  const raw = (data as { names?: unknown } | undefined)?.names;
  if (!raw || typeof raw !== 'object') return {};
  const names: LeaderboardNames = {};
  for (const [uid, name] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof name === 'string' && name) names[uid] = name;
  }
  return names;
}

export function withLeaderboardNames(
  entries: QuizLeaderboardEntry[],
  names: LeaderboardNames | null
): QuizLeaderboardEntry[] {
  if (!names) return entries;
  return entries.map((entry) => {
    const name = entry.studentUid ? names[entry.studentUid] : undefined;
    return name && !entry.name ? { ...entry, name } : entry;
  });
}
