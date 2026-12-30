import type { ClassRoster, QuizResponse, ScoreboardTeam } from '@/types';

export interface WrittenTeam {
  teamId: string;
  responseKey: string;
  label: string;
}

export const teamResponseKey = (response: QuizResponse): string =>
  response._responseKey ?? response.studentUid;

export const isRosterMissing = (
  rosters: readonly ClassRoster[],
  periods: readonly string[]
): boolean =>
  periods.some((period) => {
    const roster = rosters.find((r) => r.name === period);
    return !roster || !!roster.loadError || roster.students.length === 0;
  });

export const losesName = (
  response: QuizResponse,
  label: string,
  shown: string | undefined
): shown is string =>
  shown !== undefined && shown !== label && label === `PIN ${response.pin}`;

export function renameTeams(
  teams: readonly ScoreboardTeam[],
  written: readonly WrittenTeam[],
  labelFor: (responseKey: string, shown: string) => string | undefined
): { teams: ScoreboardTeam[] | null; written: WrittenTeam[] } {
  const relabeled = new Map<WrittenTeam, string>();
  let renamed = false;
  const ownersOf = (team: ScoreboardTeam): WrittenTeam[] => {
    const sharing = written.filter((w) => w.teamId === team.id);
    const twins = teams.filter((t) => t.id === team.id);
    if (twins.length === 1 && sharing.length === 1) return sharing;
    const sameName = sharing.filter((w) => w.label === team.name);
    const isOnlyOne =
      sameName.length === 1 &&
      twins.filter((t) => t.name === team.name).length === 1;
    return isOnlyOne ? sameName : sharing;
  };
  const nextTeams = teams.map((team) => {
    const owners = ownersOf(team);
    const labels = owners.map((w) => labelFor(w.responseKey, team.name));
    const [label] = labels;
    if (label === undefined || labels.some((other) => other !== label)) {
      return team;
    }
    owners.forEach((w) => relabeled.set(w, label));
    if (label === team.name) return team;
    renamed = true;
    return { ...team, name: label };
  });
  return {
    teams: renamed ? nextTeams : null,
    written: written.map((w) => ({ ...w, label: relabeled.get(w) ?? w.label })),
  };
}
