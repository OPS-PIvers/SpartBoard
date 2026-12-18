export const PRELOAD_RADIUS = 2;

export function preloadWindow(
  current: number,
  count: number,
  isVideo: (i: number) => boolean
): { fetch: number[]; decode: number | null } {
  const fetch: number[] = [];
  for (
    let i = Math.max(0, current - PRELOAD_RADIUS);
    i <= Math.min(count - 1, current + PRELOAD_RADIUS);
    i++
  ) {
    if (i !== current && !isVideo(i)) fetch.push(i);
  }
  const next = current + 1;
  return {
    fetch,
    decode: next < count && !isVideo(next) ? next : null,
  };
}
