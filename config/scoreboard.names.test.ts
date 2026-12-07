import { describe, expect, it } from 'vitest';
import { nextScoreboardTeamName } from './scoreboard';

const numbered = (count: number) => `Team ${count}`;
const lettered = (letter: string) => `Team ${letter}`;
const next = (names: string[]) =>
  nextScoreboardTeamName(names, numbered, lettered);

describe('nextScoreboardTeamName', () => {
  it('numbers new teams', () => {
    expect(next([])).toBe('Team 1');
    expect(next(['Team 1', 'Team 2'])).toBe('Team 3');
  });

  it('reuses the first free number', () => {
    expect(next(['Team 1', 'Team 3'])).toBe('Team 2');
  });

  it('keeps letters on a scoreboard that already uses them', () => {
    expect(next(['Team A', 'Team B'])).toBe('Team C');
    expect(next(['Team A', 'Team C'])).toBe('Team B');
  });

  it('numbers when custom names are all that is left', () => {
    expect(next(['Eagles', 'Hawks'])).toBe('Team 1');
  });

  it('prefers numbers once a numbered team exists', () => {
    expect(next(['Team A', 'Team 1'])).toBe('Team 2');
  });
});
