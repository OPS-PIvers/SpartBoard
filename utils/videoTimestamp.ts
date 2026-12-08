/** MM:SS or M:SS to total seconds; NaN when it isn't one. */
export function mmSsToSeconds(value: string): number {
  const match = /^\s*(\d+)\s*:\s*(\d+)\s*$/.exec(value);
  if (!match) return NaN;
  const m = Number(match[1]);
  const s = Number(match[2]);
  if (s >= 60) return NaN;
  return m * 60 + s;
}

/** Total seconds as MM:SS. */
export function secondsToMmSs(seconds: number): string {
  const m = Math.floor(Math.max(0, seconds) / 60);
  const s = Math.floor(Math.max(0, seconds) % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Total seconds as M:SS, or H:MM:SS past an hour. */
export function formatHms(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const ss = String(safe % 60).padStart(2, '0');
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  return `${m}:${ss}`;
}
