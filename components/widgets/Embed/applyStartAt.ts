import { isYouTubeHost } from './isYouTubeHost';

export function applyStartAt(
  embedUrl: string,
  startAtSeconds?: number
): string {
  if (!startAtSeconds || startAtSeconds <= 0 || !embedUrl) return embedUrl;
  try {
    const u = new URL(embedUrl);
    if (!isYouTubeHost(u.hostname) || !u.pathname.startsWith('/embed/'))
      return embedUrl;
    u.searchParams.set('start', String(Math.floor(startAtSeconds)));
    return u.toString();
  } catch {
    return embedUrl;
  }
}
