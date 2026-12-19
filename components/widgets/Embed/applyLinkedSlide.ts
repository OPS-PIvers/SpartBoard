const LINKED_SLIDE = /[?#&]slide=(id\.[A-Za-z0-9_-]+)/;

export function applyLinkedSlide(
  embedUrl: string,
  originalUrl: string
): string {
  if (!embedUrl || !originalUrl) return embedUrl;
  const slide = LINKED_SLIDE.exec(originalUrl)?.[1];
  if (!slide) return embedUrl;
  try {
    const u = new URL(embedUrl);
    if (
      u.hostname.toLowerCase() !== 'docs.google.com' ||
      !/^\/presentation\/d\/[A-Za-z0-9_-]+\/preview$/.test(u.pathname)
    ) {
      return embedUrl;
    }
    u.searchParams.set('slide', slide);
    u.hash = `slide=${slide}`;
    return u.toString();
  } catch {
    return embedUrl;
  }
}
