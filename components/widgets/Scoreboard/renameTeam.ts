import type { ScoreboardTeam, SharedGroup } from '@/types';

/** Renames one team; a team linked to a shared group renames that group too, so every widget using it agrees. */
export const renameTeam = (
  teams: ScoreboardTeam[],
  sharedGroups: SharedGroup[] | undefined,
  id: string,
  name: string
): { teams: ScoreboardTeam[]; sharedGroups?: SharedGroup[] } => {
  const team = teams.find((t) => t.id === id);
  const nextTeams = teams.map((t) => (t.id === id ? { ...t, name } : t));
  const groupId = team?.linkedGroupId;
  if (!groupId) return { teams: nextTeams };
  const groups = sharedGroups ?? [];
  return {
    teams: nextTeams,
    sharedGroups: groups.some((g) => g.id === groupId)
      ? groups.map((g) => (g.id === groupId ? { ...g, name } : g))
      : [...groups, { id: groupId, name }],
  };
};
