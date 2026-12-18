/** My Assignments View results opens a quiz with this mark: show the submitted attempt, never join. */
export const isQuizResultsLink = (search: string): boolean =>
  new URLSearchParams(search).get('results') === '1';

/** Drops the View results mark so the reload joins a new attempt. */
export function startNewQuizAttempt(): void {
  const url = new URL(window.location.href);
  url.searchParams.delete('results');
  window.location.replace(url.toString());
}
