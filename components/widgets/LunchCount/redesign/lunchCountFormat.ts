import type { LunchZoneId } from './useLunchCountModel';
import type { LunchCountSubmittedDetails } from '../../../../types';

export function formatGradeLabel(grade: string): string {
  if (!grade) return '';
  if (grade === 'K' || grade === 'MAC') return grade;
  return `GR${grade}`;
}

export function formatTeacherName(displayName: string): string {
  if (!displayName) return 'Staff';
  const name = displayName.trim();
  if (!name) return 'Staff';

  if (name.includes(',')) {
    const parts = name.split(',').map((s) => s.trim());
    if (parts.length >= 2) {
      const last = parts[0];
      const first = parts[1];
      if (first.length > 0) {
        return `${first[0].toUpperCase()}. ${last}`;
      }
    }
  }

  const parts = name.split(/\s+/);
  if (parts.length >= 2) {
    const first = parts[0];
    const last = parts[parts.length - 1];
    if (first.length > 0) {
      return `${first[0].toUpperCase()}. ${last}`;
    }
  }

  return name;
}

export function formatLunchTime(hour: string, minute: string): string {
  if (!hour) return '';
  const parsedHour = Number(hour);
  if (!Number.isFinite(parsedHour) || parsedHour < 1 || parsedHour > 12) {
    return '';
  }
  const parsedMinute = Number(minute || '0');
  const safeMinute =
    Number.isFinite(parsedMinute) && parsedMinute >= 0 && parsedMinute < 60
      ? parsedMinute
      : 0;
  return `${String(parsedHour)}:${String(safeMinute).padStart(2, '0')}`;
}

export function getCentralDayKey(at: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Chicago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

export function reportClassKey(lunchTime: string, gradeLabel: string): string {
  return `${lunchTime || '??:??'} - ${gradeLabel || 'Grade ?'}`;
}

export function submittedClassKey(
  lunchTime: string,
  gradeLabel: string,
  rosterId: string | null
): string {
  const base = reportClassKey(lunchTime, gradeLabel);
  return rosterId ? `${base} #${rosterId}` : base;
}

export function sheetRowKey(classKey: string, uid: string): string {
  return classKey.includes(' #') ? classKey : `${classKey} #u:${uid}`;
}

interface SubmittedMarker {
  lastSubmittedDate?: string;
  lastSubmittedWidgetId?: string;
  lastSubmittedClasses?: string[];
  lastSubmittedDetails?: Record<string, SentDetails>;
  lastSubmittedPizza?: Record<string, number>;
  lastSubmittedSends?: Record<string, SentRecord>;
}

export type SentDetails = LunchCountSubmittedDetails;

export interface SentRecord {
  sentAt: number;
  notesBlank: boolean;
}

const isSentDetails = (value: unknown): value is SentDetails =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as SentDetails).notes === 'string';

export const sentDetailsEntries = (value: unknown): [string, SentDetails][] =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.entries(value).filter((entry): entry is [string, SentDetails] =>
        isSentDetails(entry[1])
      )
    : [];

export function mergeSentDetails(
  local: unknown,
  incoming: unknown,
  sends?: Record<string, SentRecord>
): Record<string, SentDetails> | undefined {
  const fromLocal = sentDetailsEntries(local);
  const fromIncoming = sentDetailsEntries(incoming);
  if (fromLocal.length === 0 && fromIncoming.length === 0) return undefined;
  const merged: Record<string, SentDetails> = Object.fromEntries(fromLocal);
  for (const [key, value] of fromIncoming) {
    const held = merged[key];
    const want = sends?.[key]?.sentAt;
    if (
      !held ||
      want === undefined ||
      value.sentAt === want ||
      held.sentAt !== want
    )
      merged[key] = value;
  }
  return merged;
}

const detailsFromToday = (
  details: SentDetails | undefined
): SentDetails | undefined =>
  details &&
  (details.sentAt === undefined ||
    getCentralDayKey(new Date(details.sentAt)) === getCentralDayKey())
    ? details
    : undefined;

const currentDetails = (
  config: SubmittedMarker,
  classKey: string
): SentDetails | undefined => {
  const details = detailsFromToday(config.lastSubmittedDetails?.[classKey]);
  const send = config.lastSubmittedSends?.[classKey];
  if (!details || !send || details.sentAt === undefined) return details;
  return details.sentAt === send.sentAt ? details : undefined;
};

const sentToday = (config: SubmittedMarker, widgetId: string): boolean =>
  config.lastSubmittedDate === getCentralDayKey() &&
  config.lastSubmittedWidgetId === widgetId;

export function classLacksSentDetails(
  config: SubmittedMarker,
  widgetId: string,
  classKey: string
): boolean {
  return (
    sentToday(config, widgetId) &&
    (config.lastSubmittedClasses ?? []).includes(classKey) &&
    !currentDetails(config, classKey) &&
    config.lastSubmittedSends?.[classKey]?.notesBlank !== true
  );
}

export function lacksSentDetails(
  config: SubmittedMarker,
  widgetId: string
): boolean {
  return (config.lastSubmittedClasses ?? []).some((key) =>
    classLacksSentDetails(config, widgetId, key)
  );
}

export function hasSubmittedToday(
  config: SubmittedMarker,
  widgetId: string,
  classKey: string
): boolean {
  return (
    sentToday(config, widgetId) &&
    (config.lastSubmittedClasses === undefined ||
      config.lastSubmittedClasses.includes(classKey))
  );
}

export function sentDetailsToday(
  config: SubmittedMarker,
  widgetId: string,
  classKey: string
): SentDetails | undefined {
  if (!sentToday(config, widgetId)) return undefined;
  const pizza = config.lastSubmittedPizza?.[classKey];
  const details = currentDetails(config, classKey);
  if (details)
    return {
      notes: details.notes,
      extraPizza: typeof pizza === 'number' ? pizza : details.extraPizza,
    };
  if (config.lastSubmittedSends?.[classKey]?.notesBlank === true)
    return { notes: '', extraPizza: typeof pizza === 'number' ? pizza : 0 };
  return undefined;
}

export function submittedMarker(
  config: SubmittedMarker,
  widgetId: string,
  dayKey: string,
  classKey: string,
  details: SentDetails
): SubmittedMarker {
  const sameDay =
    config.lastSubmittedDate === dayKey &&
    config.lastSubmittedWidgetId === widgetId;
  const earlier = sameDay ? (config.lastSubmittedClasses ?? []) : [];
  const marker: SubmittedMarker = {
    lastSubmittedDate: dayKey,
    lastSubmittedWidgetId: widgetId,
    lastSubmittedClasses: earlier.includes(classKey)
      ? earlier
      : [...earlier, classKey],
  };
  const sentAt = Date.now();
  return {
    ...marker,
    lastSubmittedDetails: {
      ...(sameDay ? config.lastSubmittedDetails : undefined),
      [classKey]: { ...details, sentAt },
    },
    lastSubmittedPizza: {
      ...(sameDay ? config.lastSubmittedPizza : undefined),
      [classKey]: details.extraPizza,
    },
    lastSubmittedSends: {
      ...(sameDay ? config.lastSubmittedSends : undefined),
      [classKey]: { sentAt, notesBlank: details.notes.trim() === '' },
    },
  };
}

export function getCentralTimestamp(): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Chicago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(new Date());
  } catch (error) {
    console.warn(
      '[LunchCountWidget] Failed to format timestamp in America/Chicago timezone; falling back to local time. Timestamps may not be in Central Time.',
      error
    );
    return new Date().toLocaleString();
  }
}

export type MenuLine =
  | { kind: 'item'; text: string }
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'none' };

export function menuLine(
  name: string | undefined,
  state: {
    hasCache: boolean;
    isSyncing: boolean;
    syncError: string | null | undefined;
    isManualMode: boolean;
    noItemText: string;
  }
): MenuLine {
  if (name) return { kind: 'item', text: name };
  if (state.hasCache) return { kind: 'item', text: state.noItemText };
  if (state.isSyncing) return { kind: 'loading' };
  if (state.syncError) return { kind: 'unavailable' };
  if (state.isManualMode) return { kind: 'none' };
  return { kind: 'loading' };
}

export const COUNT_COLOR: Record<LunchZoneId, string> = {
  hot: 'text-brand-red-primary',
  bento: 'text-emerald-600',
  home: 'text-brand-blue-primary',
};

export const ZONE_TONE: Record<
  LunchZoneId,
  { fill: string; over: string; label: string; text: string }
> = {
  hot: {
    fill: 'bg-brand-red-lighter/40',
    over: 'bg-brand-red-lighter/70 ring-4 ring-inset ring-brand-red-primary',
    label: 'text-brand-red-primary',
    text: 'text-brand-red-dark',
  },
  bento: {
    fill: 'bg-emerald-50',
    over: 'bg-emerald-100 ring-4 ring-inset ring-emerald-600',
    label: 'text-emerald-700',
    text: 'text-emerald-800',
  },
  home: {
    fill: 'bg-brand-blue-lighter',
    over: 'bg-brand-blue-lighter ring-4 ring-inset ring-brand-blue-primary',
    label: 'text-brand-blue-primary',
    text: 'text-brand-blue-dark',
  },
};

export const isMiddleHighSite = (
  site: string | undefined
): site is 'orono-middle-school' | 'orono-high-school' =>
  site === 'orono-middle-school' || site === 'orono-high-school';
