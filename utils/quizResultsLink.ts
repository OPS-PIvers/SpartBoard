/** My Assignments View results opens a quiz with this mark: show the submitted attempt, never join. */
export const isQuizResultsLink = (search: string): boolean =>
  new URLSearchParams(search).get('results') === '1';

/** Drops the View results mark so the reload joins a new attempt. */
export function startNewQuizAttempt(): void {
  const url = new URL(window.location.href);
  url.searchParams.delete('results');
  window.location.replace(url.toString());
}

type ReviewFlow =
  { type: 'joined' } | { type: 'reviewUnavailable'; message: string };

/** Opens the submitted attempt read-only; a failure shows why, and never falls through to a join. */
export const reviewQuizResults = (
  subscribe: () => Promise<void>,
  dispatch: (action: ReviewFlow) => void,
  fallback: string
): Promise<void> =>
  subscribe().then(
    () => dispatch({ type: 'joined' }),
    (e: unknown) =>
      dispatch({
        type: 'reviewUnavailable',
        message: e instanceof Error ? e.message : fallback,
      })
  );
