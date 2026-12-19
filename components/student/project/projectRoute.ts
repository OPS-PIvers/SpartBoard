export const PROJECT_ROUTE_PREFIX = '/project/';

export const projectHref = (runId: string): string =>
  `${PROJECT_ROUTE_PREFIX}${encodeURIComponent(runId)}`;

export function parseProjectRunId(pathname: string): string | null {
  if (!pathname.startsWith(PROJECT_ROUTE_PREFIX)) return null;
  const raw = pathname.slice(PROJECT_ROUTE_PREFIX.length).split('/')[0] ?? '';
  if (!raw) return null;
  try {
    return decodeURIComponent(raw) || null;
  } catch {
    return null;
  }
}

export function projectBackHref(referrer: string, origin: string): string {
  try {
    const url = new URL(referrer);
    if (url.origin === origin && /^\/my-assignments(\/|$)/.test(url.pathname)) {
      return url.pathname;
    }
  } catch {
    // No or malformed referrer.
  }
  return '/my-assignments';
}
