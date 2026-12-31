import {
  DEFAULT_FOCUS_WINDOW,
  FOCUS_EXTEND_MINUTES,
  FOCUS_MAX_MINUTES,
  type FocusWindow,
} from '../shared/focus/contract';
import {
  focusMinutesOf as minutesOf,
  validFocusWindow,
} from '../shared/focus/settings';

export function parseFocusWindow(raw: unknown): FocusWindow {
  return validFocusWindow(raw) ?? DEFAULT_FOCUS_WINDOW;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function localClock(
  nowMs: number,
  timeZone: string
): { day: number; seconds: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(nowMs));
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return {
    day: WEEKDAYS.indexOf(get('weekday') ?? ''),
    seconds:
      Number(get('hour')) * 3600 +
      Number(get('minute')) * 60 +
      Number(get('second')),
  };
}

export function focusWindowEndsAt(
  nowMs: number,
  window: FocusWindow
): number | null {
  const { day, seconds } = localClock(nowMs, window.timeZone);
  if (!window.days.includes(day)) return null;
  const start = minutesOf(window.start) * 60;
  const end = minutesOf(window.end) * 60;
  if (seconds < start || seconds >= end) return null;
  return nowMs - (nowMs % 1000) + (end - seconds) * 1000;
}

export type FocusTimeResult =
  | { ok: true; endsAt: number }
  | { ok: false; reason: 'outside-window' | 'bad-length' | 'ended' };

export function focusStartEndsAt(
  nowMs: number,
  minutes: number,
  window: FocusWindow
): FocusTimeResult {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > FOCUS_MAX_MINUTES)
    return { ok: false, reason: 'bad-length' };
  const windowEnd = focusWindowEndsAt(nowMs, window);
  if (windowEnd === null) return { ok: false, reason: 'outside-window' };
  return { ok: true, endsAt: Math.min(nowMs + minutes * 60_000, windowEnd) };
}

export function focusExtendEndsAt(
  nowMs: number,
  currentEndsAt: number,
  window: FocusWindow
): FocusTimeResult {
  const windowEnd = focusWindowEndsAt(nowMs, window);
  if (windowEnd === null || currentEndsAt >= windowEnd)
    return { ok: false, reason: 'outside-window' };
  if (currentEndsAt <= nowMs) return { ok: false, reason: 'ended' };
  return {
    ok: true,
    endsAt: Math.min(currentEndsAt + FOCUS_EXTEND_MINUTES * 60_000, windowEnd),
  };
}
