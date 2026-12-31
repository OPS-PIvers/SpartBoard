import {
  FOCUS_REPORT_MIN_INTERVAL_MS,
  type FocusActiveSession,
  type FocusPushSubscription,
  type FocusReportReply,
  type FocusReportRequest,
  type FocusReportedStatus,
  type FocusSessionDoc,
  type FocusStatusReply,
  type FocusStudentDoc,
} from '../shared/focus/contract';

export class FocusCallError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

const fail = (status: number, message: string) =>
  new FocusCallError(status, message);

const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_PROTOCOL = 10_000;
const MAX_BLOCKED_TRIES = 100_000;
export const FOCUS_REPORT_BURST_MS = 5_000;
const REPORT_SLACK_MS = 10_000;
const PUSH_HOSTS = new Set(['fcm.googleapis.com', 'android.googleapis.com']);
const PUSH_KEY = /^[A-Za-z0-9_-]+={0,2}$/;
const HOST = /^(?=.{1,253}$)[a-z0-9-]+(\.[a-z0-9-]+)*$/;

const isInt = (v: unknown, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;

export function parsePushSubscription(
  raw: unknown
): FocusPushSubscription | null {
  if (!raw || typeof raw !== 'object') return null;
  const { endpoint, keys } = raw as { endpoint?: unknown; keys?: unknown };
  if (typeof endpoint !== 'string' || endpoint.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (
    url.protocol !== 'https:' ||
    url.port !== '' ||
    url.username !== '' ||
    url.password !== '' ||
    !PUSH_HOSTS.has(url.hostname)
  )
    return null;
  if (!keys || typeof keys !== 'object') return null;
  const { p256dh, auth } = keys as { p256dh?: unknown; auth?: unknown };
  if (
    typeof p256dh !== 'string' ||
    typeof auth !== 'string' ||
    p256dh.length > 200 ||
    auth.length > 100 ||
    !PUSH_KEY.test(p256dh) ||
    !PUSH_KEY.test(auth)
  )
    return null;
  return { endpoint, keys: { p256dh, auth } };
}

export interface ParsedStatusRequest {
  protocol: number;
  push: FocusPushSubscription | null | undefined;
}

export const STUDENT_DEVICES_OFF = 'Focus is off for student devices.';

export const isStudentDeviceRequest = (body: unknown): boolean =>
  !!body &&
  typeof body === 'object' &&
  (body as { studentDevice?: unknown }).studentDevice === true;

export function parseStatusRequest(body: unknown): ParsedStatusRequest {
  const b = (body && typeof body === 'object' ? body : {}) as Record<
    string,
    unknown
  >;
  if (!isInt(b.protocol, MAX_PROTOCOL)) throw fail(400, 'Malformed request.');
  const push =
    b.push === null
      ? null
      : b.push === undefined
        ? undefined
        : (parsePushSubscription(b.push) ?? undefined);
  return { protocol: b.protocol, push };
}

export function normalizeReportedHost(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const host = raw.trim().toLowerCase().replace(/\.$/, '');
  return HOST.test(host) ? host : null;
}

export function parseReportRequest(body: unknown): FocusReportRequest {
  const b = (body && typeof body === 'object' ? body : {}) as Record<
    string,
    unknown
  >;
  if (
    typeof b.sessionId !== 'string' ||
    !SESSION_ID.test(b.sessionId) ||
    !isInt(b.protocol, MAX_PROTOCOL) ||
    (b.status !== 'on-task' && b.status !== 'away') ||
    !isInt(b.blockedTries, MAX_BLOCKED_TRIES)
  )
    throw fail(400, 'Malformed request.');
  return {
    sessionId: b.sessionId,
    protocol: b.protocol,
    status: b.status,
    blockedTries: b.blockedTries,
    host: normalizeReportedHost(b.host),
  };
}

export const isSessionRunning = (s: FocusSessionDoc, now: number): boolean =>
  s.endedAt === null && typeof s.endsAt === 'number' && s.endsAt > now;

export interface SessionCandidate {
  id: string;
  session: FocusSessionDoc;
  student: Pick<FocusStudentDoc, 'status'> | null;
}

const byStart = (a: SessionCandidate, b: SessionCandidate) =>
  a.session.startedAt - b.session.startedAt || (a.id < b.id ? -1 : 1);

export function pickSession(
  candidates: SessionCandidate[],
  now: number
): { pick: SessionCandidate; promote: boolean } | null {
  const running = candidates.filter((c) => isSessionRunning(c.session, now));
  const holding = running
    .filter(
      (c) =>
        c.student?.status !== 'other-session' &&
        c.student?.status !== 'released'
    )
    .sort(byStart);
  if (holding.length) return { pick: holding[0], promote: false };
  const waiting = running
    .filter((c) => c.student?.status === 'other-session')
    .sort(byStart);
  return waiting.length ? { pick: waiting[0], promote: true } : null;
}

export function toActiveSession(
  pick: SessionCandidate,
  showLiveSite: boolean
): FocusActiveSession {
  const { session } = pick;
  return {
    sessionId: pick.id,
    teacherName: session.teacherName,
    level: session.level,
    sites: session.sites,
    endsAt: session.endsAt,
    released: pick.student?.status === 'released',
    showLiveSite,
  };
}

export type ReportWrite = Pick<
  FocusStudentDoc,
  | 'status'
  | 'awaySince'
  | 'awayMs'
  | 'blockedTries'
  | 'lastReportAt'
  | 'protocol'
  | 'liveHost'
>;

export function applyReport(
  prev: FocusStudentDoc | null,
  req: FocusReportRequest,
  now: number,
  showLiveSite: boolean
): { write: ReportWrite | null; active: boolean } {
  const prevStatus = prev?.status ?? 'waiting';
  if (prevStatus === 'released' || prevStatus === 'other-session')
    return { write: null, active: false };
  const liveHost = showLiveSite ? (req.host ?? null) : null;
  const prevTries = isInt(prev?.blockedTries, MAX_BLOCKED_TRIES)
    ? prev.blockedTries
    : 0;
  const blockedTries = Math.max(prevTries, req.blockedTries);
  const last =
    typeof prev?.lastReportAt === 'number' ? prev.lastReportAt : null;
  if (last !== null && now >= last) {
    const changed =
      prevStatus !== req.status ||
      blockedTries !== prevTries ||
      liveHost !== (prev?.liveHost ?? null);
    const gap = now - last;
    if (
      prevStatus === req.status &&
      (gap < FOCUS_REPORT_BURST_MS ||
        (!changed && gap < FOCUS_REPORT_MIN_INTERVAL_MS - REPORT_SLACK_MS))
    )
      return { write: null, active: true };
  }
  let awayMs = typeof prev?.awayMs === 'number' ? prev.awayMs : 0;
  let awaySince = typeof prev?.awaySince === 'number' ? prev.awaySince : null;
  const status: FocusReportedStatus = req.status;
  if (status === 'away') {
    if (awaySince === null) awaySince = now;
  } else if (awaySince !== null) {
    awayMs += Math.max(0, now - awaySince);
    awaySince = null;
  }
  return {
    write: {
      status,
      awaySince,
      awayMs,
      blockedTries,
      lastReportAt: now,
      protocol: req.protocol,
      liveHost,
    },
    active: true,
  };
}

export interface FocusStudentStore {
  openSessionsFor: (uid: string, now: number) => Promise<SessionCandidate[]>;
  promote: (sessionId: string, uid: string, now: number) => Promise<boolean>;
  savePush: (
    uid: string,
    push: FocusPushSubscription | null,
    now: number
  ) => Promise<void>;
  showLiveSite: () => Promise<boolean>;
  report: (
    sessionId: string,
    uid: string,
    apply: (
      session: FocusSessionDoc | null,
      student: FocusStudentDoc | null
    ) => { write: ReportWrite | null; active: boolean }
  ) => Promise<boolean>;
}

export async function focusStatus(
  body: unknown,
  uid: string,
  store: FocusStudentStore,
  now: number
): Promise<FocusStatusReply> {
  const req = parseStatusRequest(body);
  const [candidates, showLiveSite] = await Promise.all([
    store.openSessionsFor(uid, now),
    store.showLiveSite(),
    req.push === undefined
      ? null
      : store.savePush(uid, req.push, now).catch((err: unknown) => {
          console.error(
            '[focusStudent] push save failed:',
            err instanceof Error ? err.name : 'unknown'
          );
        }),
  ]);
  const picked = pickSession(candidates, now);
  if (!picked) return { session: null, serverNow: now };
  if (picked.promote) {
    if (!(await store.promote(picked.pick.id, uid, now)))
      return { session: null, serverNow: now };
    return {
      session: toActiveSession(
        { ...picked.pick, student: { status: 'waiting' } },
        showLiveSite
      ),
      serverNow: now,
    };
  }
  return {
    session: toActiveSession(picked.pick, showLiveSite),
    serverNow: now,
  };
}

export async function focusReport(
  body: unknown,
  uid: string,
  store: FocusStudentStore,
  now: number
): Promise<FocusReportReply> {
  const req = parseReportRequest(body);
  const showLiveSite = await store.showLiveSite();
  const active = await store.report(req.sessionId, uid, (session, student) => {
    if (
      !session ||
      !Array.isArray(session.studentUids) ||
      !session.studentUids.includes(uid) ||
      !isSessionRunning(session, now)
    )
      return { write: null, active: false };
    return applyReport(student, req, now, showLiveSite);
  });
  return { ok: true, active };
}
