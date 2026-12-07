// Shared color palette for Scoreboard team chips and Randomizer group
// headers. Roughly hue-ordered so the picker reads as a rainbow strip.
export const SCOREBOARD_COLORS = [
  'bg-sky-500',
  'bg-blue-500',
  'bg-indigo-500',
  'bg-violet-500',
  'bg-purple-500',
  'bg-fuchsia-500',
  'bg-pink-500',
  'bg-rose-500',
  'bg-red-500',
  'bg-orange-500',
  'bg-amber-500',
  'bg-yellow-500',
  'bg-lime-500',
  'bg-green-500',
  'bg-emerald-500',
  'bg-teal-600',
  'bg-cyan-500',
  'bg-slate-600',
] as const;

export type ScoreboardColor = (typeof SCOREBOARD_COLORS)[number];

/** Dark text in each team color, for team-colored text on white. */
export const SCOREBOARD_TEXT_COLORS: Record<ScoreboardColor, string> = {
  'bg-sky-500': 'text-sky-700',
  'bg-blue-500': 'text-blue-700',
  'bg-indigo-500': 'text-indigo-700',
  'bg-violet-500': 'text-violet-700',
  'bg-purple-500': 'text-purple-700',
  'bg-fuchsia-500': 'text-fuchsia-700',
  'bg-pink-500': 'text-pink-700',
  'bg-rose-500': 'text-rose-700',
  'bg-red-500': 'text-red-700',
  'bg-orange-500': 'text-orange-700',
  'bg-amber-500': 'text-amber-700',
  'bg-yellow-500': 'text-yellow-700',
  'bg-lime-500': 'text-lime-700',
  'bg-green-500': 'text-green-700',
  'bg-emerald-500': 'text-emerald-700',
  'bg-teal-600': 'text-teal-700',
  'bg-cyan-500': 'text-cyan-700',
  'bg-slate-600': 'text-slate-700',
};

export const DEFAULT_SCOREBOARD_COLOR: ScoreboardColor = 'bg-blue-500';

const KNOWN_SCOREBOARD_COLORS = new Set<string>(SCOREBOARD_COLORS);

// Module-level "already warned" set so a corrupted-data session that
// renders 30 teams with the same unknown color value only emits one
// console.warn instead of 30. Resets across page loads.
const warnedUnknownColors = new Set<string>();

/**
 * Normalize a persisted color string to a known Scoreboard palette value.
 * Unknown values fall back to the default and emit a one-time
 * `console.warn` so a palette rename / migration miss / third-party
 * import lands on the developer console instead of silently rendering
 * white text on no background.
 */
export function normalizeScoreboardColor(
  color: string | null | undefined
): ScoreboardColor {
  if (color && KNOWN_SCOREBOARD_COLORS.has(color)) {
    return color as ScoreboardColor;
  }
  if (color && !warnedUnknownColors.has(color)) {
    warnedUnknownColors.add(color);
    console.warn(
      `[scoreboard] Unknown team color "${color}" — falling back to ${DEFAULT_SCOREBOARD_COLOR}. This is almost certainly stale persisted data; check for a palette change.`
    );
  }
  return DEFAULT_SCOREBOARD_COLOR;
}

// Spreadsheet-style team label continuing the default A/B: A…Z, AA, AB, …
export function scoreboardTeamLetter(index: number): string {
  let remaining = index;
  let label = '';
  do {
    label = String.fromCharCode(65 + (remaining % 26)) + label;
    remaining = Math.floor(remaining / 26) - 1;
  } while (remaining >= 0);
  return label;
}

const normName = (name: string) => name.trim().toLocaleLowerCase();

/** First free default team name; boards that already use letter names keep using letters. */
export function nextScoreboardTeamName(
  existingNames: readonly string[],
  numbered: (count: number) => string,
  lettered: (letter: string) => string
): string {
  const taken = new Set(existingNames.map(normName));
  const span = existingNames.length + 26;
  let lettersInUse = false;
  let numbersInUse = false;
  for (let i = 0; i < span; i += 1) {
    if (taken.has(normName(lettered(scoreboardTeamLetter(i))))) {
      lettersInUse = true;
    }
    if (taken.has(normName(numbered(i + 1)))) numbersInUse = true;
  }
  const nameAt = (i: number) =>
    lettersInUse && !numbersInUse
      ? lettered(scoreboardTeamLetter(i))
      : numbered(i + 1);
  let index = 0;
  while (taken.has(normName(nameAt(index)))) index += 1;
  return nameAt(index);
}
