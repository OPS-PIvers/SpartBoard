export function getLocalIsoDate(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalTimestampForFilename(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${getLocalIsoDate(now)}T${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
}

export function combineDateAndTime(
  date: string | undefined,
  time: string | undefined
): number | null {
  if (!date || !time) return null;
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!dateMatch || !timeMatch) return null;
  const y = Number(dateMatch[1]);
  const mo = Number(dateMatch[2]);
  const d = Number(dateMatch[3]);
  const h = Number(timeMatch[1]);
  const mi = Number(timeMatch[2]);
  if (
    !Number.isFinite(y) ||
    !Number.isFinite(mo) ||
    !Number.isFinite(d) ||
    !Number.isFinite(h) ||
    !Number.isFinite(mi)
  ) {
    return null;
  }
  if (mo < 1 || mo > 12) return null;
  if (d < 1 || d > 31) return null;
  if (h < 0 || h > 23) return null;
  if (mi < 0 || mi > 59) return null;
  const dt = new Date(y, mo - 1, d, h, mi, 0, 0);
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== mo - 1 ||
    dt.getDate() !== d ||
    dt.getHours() !== h ||
    dt.getMinutes() !== mi
  ) {
    return null;
  }
  const ms = dt.getTime();
  return Number.isFinite(ms) ? ms : null;
}

export const DEFAULT_DUE_TIME = '23:59';

export function splitDueAtToInputs(
  dueAt: number | null | undefined,
  hasTime?: boolean
): {
  date: string;
  time: string;
} {
  if (typeof dueAt !== 'number' || !Number.isFinite(dueAt) || dueAt <= 0) {
    return { date: '', time: DEFAULT_DUE_TIME };
  }
  const d = new Date(dueAt);
  if (Number.isNaN(d.getTime())) return { date: '', time: DEFAULT_DUE_TIME };
  if (!hasTime) {
    return { date: d.toISOString().slice(0, 10), time: DEFAULT_DUE_TIME };
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

export function dueInputsToEpoch(date: string, time: string): number | null {
  if (!date) return null;
  return combineDateAndTime(date, time || DEFAULT_DUE_TIME);
}

export const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
