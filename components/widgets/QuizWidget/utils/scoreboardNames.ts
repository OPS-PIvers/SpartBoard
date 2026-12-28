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
  const unmatched = [...written];
  const nextWritten: WrittenTeam[] = [];
  let renamed = false;
  const nextTeams = teams.map((team) => {
    const sameName = unmatched.findIndex(
      (w) => w.teamId === team.id && w.label === team.name
    );
    const at =
      sameName >= 0
        ? sameName
        : unmatched.findIndex((w) => w.teamId === team.id);
    if (at < 0) return team;
    const [entry] = unmatched.splice(at, 1);
    const label = labelFor(entry.responseKey, team.name);
    if (label === undefined || label === entry.label) {
      nextWritten.push(entry);
      return team;
    }
    nextWritten.push({ ...entry, label });
    if (label === team.name) return team;
    renamed = true;
    return { ...team, name: label };
  });
  return {
    teams: renamed ? nextTeams : null,
    written: [...nextWritten, ...unmatched],
  };
}
