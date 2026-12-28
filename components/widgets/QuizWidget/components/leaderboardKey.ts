import type { QuizLeaderboardEntry } from '@/types';

export const leaderboardKey = (e: QuizLeaderboardEntry): string =>
  e.studentUid ?? e.pin ?? e.name ?? `rank-${e.rank}`;
