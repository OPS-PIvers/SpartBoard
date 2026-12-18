export type ServerScoreVisibility =
  'none' | 'score-only' | 'score-and-responses' | 'score-responses-and-answers';

const LEVELS: ReadonlySet<string> = new Set<ServerScoreVisibility>([
  'none',
  'score-only',
  'score-and-responses',
  'score-responses-and-answers',
]);

function asVisibility(value: unknown): ServerScoreVisibility {
  return typeof value === 'string' && LEVELS.has(value)
    ? (value as ServerScoreVisibility)
    : 'none';
}

function hasVerdicts(response: Record<string, unknown> | undefined): boolean {
  const answers = response?.answers;
  return (
    Array.isArray(answers) &&
    answers.some(
      (a) =>
        typeof a === 'object' &&
        a !== null &&
        typeof (a as { isCorrect?: unknown }).isCorrect === 'boolean'
    )
  );
}

export function resolveServerResultsVisibility(
  session: Record<string, unknown> | undefined,
  response: Record<string, unknown> | undefined,
  now: number
): { visibility: ServerScoreVisibility; source: 'class' | 'student' } {
  const override = response?.resultsOverride as
    | { mode?: unknown; visibility?: unknown; expiresAt?: unknown }
    | undefined
    | null;
  const expired =
    typeof override?.expiresAt === 'number' && override.expiresAt <= now;
  if (override && typeof override === 'object' && !expired) {
    const visibility =
      override.mode === 'shown' ? asVisibility(override.visibility) : 'none';
    return { visibility, source: 'student' };
  }
  const visibility = asVisibility(session?.scoreVisibility);
  const scoredOnSubmit =
    visibility === 'none' &&
    session?.showScoreOnSubmit === true &&
    response?.status === 'completed' &&
    typeof response.score === 'number';
  if (!scoredOnSubmit) return { visibility, source: 'class' };
  return {
    visibility:
      session?.showRightWrongOnSubmit === true && hasVerdicts(response)
        ? 'score-and-responses'
        : 'score-only',
    source: 'class',
  };
}

export function visibilityIncludesResponses(
  visibility: ServerScoreVisibility
): boolean {
  return (
    visibility === 'score-and-responses' ||
    visibility === 'score-responses-and-answers'
  );
}

export function studentMaySeeHandwriting(
  session: Record<string, unknown> | undefined,
  response: Record<string, unknown> | undefined,
  now: number
): boolean {
  const { visibility } = resolveServerResultsVisibility(session, response, now);
  if (!visibilityIncludesResponses(visibility)) return false;
  const mode = session?.writtenReturnMode ?? 'handwriting';
  return mode === 'handwriting' || mode === 'both';
}
