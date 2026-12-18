import { isYouTubeHost } from './isYouTubeHost';

export function applyAutoplay(embedUrl: string, autoplay: boolean): string {
  if (!autoplay || !embedUrl) return embedUrl;
  try {
    const u = new URL(embedUrl);
    if (isYouTubeHost(u.hostname)) {
      u.searchParams.set('autoplay', '1');
      u.searchParams.set('mute', '1');
    }
    return u.toString();
  } catch {
    return embedUrl;
  }
}
