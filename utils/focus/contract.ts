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
