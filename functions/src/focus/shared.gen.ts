// Generated from utils/focus/ by tests/focusSharedCopy.test.ts; rerun it with UPDATE_FOCUS_SHARED_COPY=1.
export type FocusLevel = 'monitor' | 'redirect' | 'lock';

export const FOCUS_LEVELS: readonly FocusLevel[] = [
  'monitor',
  'redirect',
  'lock',
];

export const DEFAULT_FOCUS_LEVEL: FocusLevel = 'redirect';

export interface FocusSite {
  host: string;
  path: string;
}

export const FOCUS_SESSIONS_COLLECTION = 'focus_sessions';
export const FOCUS_STUDENTS_SUBCOLLECTION = 'students';
export const FOCUS_TTL_FIELD = 'focusExpiresAt';
export const FOCUS_PUSH_COLLECTION = 'focus_push_subscriptions';
export const FOCUS_SETTINGS_DOC = 'focus_sessions';

export const FOCUS_MAX_MINUTES = 60;
export const FOCUS_EXTEND_MINUTES = 10;
export const FOCUS_MAX_SITES = 20;
export const FOCUS_NOT_CONNECTED_MS = 3 * 60_000;
export const FOCUS_REPORT_MIN_INTERVAL_MS = 60_000;
export const FOCUS_CHECK_MINUTES = 5;
export const FOCUS_RETENTION_DAYS = 30;

export const FOCUS_ALWAYS_ALLOWED_HOSTS: readonly string[] = [
  'accounts.google.com',
  'launchpad.classlink.com',
];

export interface FocusWindow {
  start: string;
  end: string;
  days: number[];
  timeZone: string;
}

export const DEFAULT_FOCUS_WINDOW: FocusWindow = {
  start: '07:00',
  end: '16:00',
  days: [1, 2, 3, 4, 5],
  timeZone: 'America/Chicago',
};

export interface FocusSettings {
  window: FocusWindow;
  showLiveSite: boolean;
  studentDevices: boolean;
}

export const DEFAULT_FOCUS_SETTINGS: FocusSettings = {
  window: DEFAULT_FOCUS_WINDOW,
  showLiveSite: false,
  studentDevices: false,
};

export interface FocusSessionDoc {
  orgId: string;
  classId: string;
  className: string;
  teacherUid: string;
  teacherName: string;
  teacherUids: string[];
  level: FocusLevel;
  sites: FocusSite[];
  studentUids: string[];
  startedAt: number;
  endsAt: number;
  endedAt: number | null;
  endReason: 'teacher' | 'time' | 'window' | null;
  subMonitorUids?: string[];
  subMonitorUntil?: number;
  subMonitorShares?: Record<string, string>;
  [FOCUS_TTL_FIELD]?: unknown;
}

export type FocusReportedStatus = 'on-task' | 'away';

export type FocusStudentStatus =
  FocusReportedStatus | 'released' | 'other-session' | 'waiting';

export interface FocusStudentDoc {
  status: FocusStudentStatus;
  awaySince: number | null;
  awayMs: number;
  blockedTries: number;
  lastReportAt: number | null;
  protocol: number | null;
  liveHost: string | null;
  otherSessionEndsAt: number | null;
  [FOCUS_TTL_FIELD]?: unknown;
}

export interface FocusStudentSummary {
  status: 'ended';
  awayMs: number;
  blockedTries: number;
  connected: boolean;
  [FOCUS_TTL_FIELD]?: unknown;
}

export interface FocusPushSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface FocusStatusRequest {
  protocol: number;
  push?: FocusPushSubscription | null;
  studentDevice?: true;
}

export interface FocusActiveSession {
  sessionId: string;
  teacherName: string;
  level: FocusLevel;
  sites: FocusSite[];
  endsAt: number;
  released: boolean;
  showLiveSite: boolean;
}

export interface FocusStatusReply {
  session: FocusActiveSession | null;
  serverNow: number;
}

export interface FocusReportRequest {
  sessionId: string;
  protocol: number;
  status: FocusReportedStatus;
  blockedTries: number;
  host?: string | null;
}

export interface FocusReportReply {
  ok: true;
  active: boolean;
}

export interface FocusStartRequest {
  classId: string;
  className: string;
  level: FocusLevel;
  minutes: number;
  sites: FocusSite[];
}

export interface FocusStartReply {
  sessionId: string;
  endsAt: number;
  studentCount: number;
  otherSessionCount: number;
}

export interface FocusExtendRequest {
  sessionId: string;
}

export interface FocusExtendReply {
  endsAt: number;
}

export interface FocusReleaseRequest {
  sessionId: string;
  studentUid?: string;
  shareId?: string;
}

export interface FocusReleaseReply {
  released: number;
}

export interface FocusAddSiteRequest {
  sessionId: string;
  site: FocusSite;
}

export interface FocusAddSiteReply {
  sites: FocusSite[];
}

export interface FocusEndRequest {
  sessionId: string;
  shareId?: string;
}

export interface FocusEndReply {
  endedAt: number;
}

export interface FocusOpenRequest {
  classId: string;
  shareId?: string;
}

export interface FocusOpenReply {
  sessionId: string | null;
}

export type FocusPanelRequest =
  | { action: 'list' }
  | {
      action: 'start';
      classId: string;
      className: string;
      minutes: number;
      sites: FocusSite[];
    }
  | { action: 'extend' | 'release' | 'end'; sessionId: string };

export interface FocusPanelClass {
  classId: string;
  name: string;
}

export interface FocusPanelSession {
  sessionId: string;
  classId: string;
  className: string;
  level: FocusLevel;
  sites: FocusSite[];
  endsAt: number;
  studentCount: number;
}

export interface FocusPanelListReply {
  canStart: boolean;
  classes: FocusPanelClass[];
  sessions: FocusPanelSession[];
}

const GOOGLE_FILE_HOSTS = new Set([
  'docs.google.com',
  'drive.google.com',
  'classroom.google.com',
  'sites.google.com',
  'jamboard.google.com',
]);

const GOOGLE_FILE_PATH =
  /^(\/(?:document|spreadsheets|presentation|drawings|forms)\/d\/(?:e\/)?[^/]+|\/file\/d\/[^/]+)(?:\/|$)/;

const GOOGLE_QUERY_ID_PATHS = new Set(['/open', '/uc', '/viewer']);

const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function cleanHost(raw: string): string | null {
  let host = raw.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('www.')) host = host.slice(4);
  const labels = host.split('.');
  if (labels.length < 2 || !labels.every((l) => HOST_LABEL.test(l)))
    return null;
  if (labels.every((l) => /^\d+$/.test(l))) return null;
  return host;
}

export function canonicalFocusPath(host: string, rawPath: string): string {
  let path = rawPath.replace(/\/{2,}/g, '/');
  if (GOOGLE_FILE_HOSTS.has(host)) {
    path = path.replace(/\/u\/\d+(?=\/|$)/g, '');
    const file = GOOGLE_FILE_PATH.exec(path);
    if (file) path = file[1];
  }
  path = path.replace(/\/+$/, '');
  return path === '' || path === '/' ? '' : path;
}

export function parseFocusSite(input: string): FocusSite | null {
  const text = input.trim().replace(/^\*\./, '');
  if (!text || /\s/.test(text)) return null;
  const withScheme =
    /^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^/:]+:\d+(?:[/?#]|$)/.test(text)
      ? text
      : `https://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  const host = cleanHost(url.hostname);
  if (!host) return null;
  const path = canonicalFocusPath(host, url.pathname);
  if (GOOGLE_FILE_HOSTS.has(host) && GOOGLE_QUERY_ID_PATHS.has(path))
    return null;
  return { host, path };
}

export function isFocusSite(value: unknown): value is FocusSite {
  if (!value || typeof value !== 'object') return false;
  const { host, path } = value as Record<string, unknown>;
  if (typeof host !== 'string' || typeof path !== 'string') return false;
  const parsed = parseFocusSite(`https://${host}${path}`);
  return parsed?.host === host && parsed.path === path;
}

export function normalizeFocusSites(values: readonly unknown[]): FocusSite[] {
  const out: FocusSite[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    if (!isFocusSite(value)) continue;
    const key = `${value.host}${value.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ host: value.host, path: value.path });
    if (out.length >= FOCUS_MAX_SITES) break;
  }
  return out;
}

function hostCovers(entryHost: string, host: string): boolean {
  return host === entryHost || host.endsWith(`.${entryHost}`);
}

function pathCovers(entryPath: string, path: string): boolean {
  return (
    entryPath === '' || path === entryPath || path.startsWith(`${entryPath}/`)
  );
}

export type FocusUrlVerdict = 'allowed' | 'blocked' | 'not-web';

export function matchFocusUrl(
  address: string,
  sites: readonly FocusSite[],
  alwaysAllowedOrigins: readonly string[] = []
): FocusUrlVerdict {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return 'not-web';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'not-web';
  if (alwaysAllowedOrigins.includes(url.origin)) return 'allowed';
  const rawHost = url.hostname.toLowerCase().replace(/\.$/, '');
  if (FOCUS_ALWAYS_ALLOWED_HOSTS.includes(rawHost)) return 'allowed';
  const host = rawHost.startsWith('www.') ? rawHost.slice(4) : rawHost;
  const path = canonicalFocusPath(host, url.pathname);
  return sites.some((s) => hostCovers(s.host, host) && pathCovers(s.path, path))
    ? 'allowed'
    : 'blocked';
}

const FOCUS_HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const focusMinutesOf = (hhmm: string): number => {
  const m = FOCUS_HHMM.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

function isFocusTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function validFocusWindow(raw: unknown): FocusWindow | null {
  if (!raw || typeof raw !== 'object') return null;
  const { start, end, days, timeZone } = raw as Record<string, unknown>;
  if (
    typeof start !== 'string' ||
    typeof end !== 'string' ||
    !(focusMinutesOf(start) < focusMinutesOf(end)) ||
    !Array.isArray(days) ||
    days.length === 0 ||
    !days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) ||
    typeof timeZone !== 'string' ||
    !isFocusTimeZone(timeZone)
  ) {
    return null;
  }
  return { start, end, days: [...new Set(days as number[])], timeZone };
}

export function parseFocusSettings(raw: unknown): FocusSettings {
  if (!raw || typeof raw !== 'object') return DEFAULT_FOCUS_SETTINGS;
  const { window, showLiveSite, studentDevices } = raw as Record<
    string,
    unknown
  >;
  return {
    window: validFocusWindow(window) ?? DEFAULT_FOCUS_WINDOW,
    showLiveSite: showLiveSite === true,
    studentDevices: studentDevices === true,
  };
}
