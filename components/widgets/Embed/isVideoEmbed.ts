const VIDEO_PLAYER_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'player.vimeo.com',
  'vids.google.com',
]);

const VIDEO_PLAYER_SRC =
  /^[^>]*?\ssrc=["']?(?:https?:)?\/\/(?:(?:www|m)\.)?(?:youtube\.com\/embed\/|youtube-nocookie\.com\/embed\/|player\.vimeo\.com\/video\/)/;

const hasVideoPlayerIframe = (html: string): boolean => {
  const lower = html.toLowerCase();
  let pos = 0;
  for (;;) {
    const start = lower.indexOf('<iframe', pos);
    if (start === -1) return false;
    const end = lower.indexOf('>', start);
    const attrs = lower.slice(start + 7, end === -1 ? undefined : end);
    if (VIDEO_PLAYER_SRC.test(attrs)) return true;
    if (end === -1) return false;
    pos = end + 1;
  }
};

export const isVideoEmbed = (
  mode: string,
  embedUrl: string,
  html: string
): boolean => {
  if (mode === 'code') return hasVideoPlayerIframe(html);
  try {
    return VIDEO_PLAYER_HOSTS.has(new URL(embedUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
};
