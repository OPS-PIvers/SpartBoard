import {
  FOCUS_REPORT_MIN_INTERVAL_MS,
  type FocusPushSubscription,
  type FocusReportRequest,
  type FocusStatusRequest,
} from '@/functions/src/shared/focus/contract';
import type { ApiResult } from '../spartboardApi';
import {
  badgeText,
  isDistrictEmail,
  isEnforcing,
  liveHostFor,
  parseStatusReply,
  statusFor,
  type FocusLocalState,
} from './focusState';

export const TRIES_REPORT_GAP_MS = 5_000;

export const PUSH_RESEND_MS = 24 * 60 * 60_000;

export const REFUSED_RECHECK_MS = 30 * 60_000;

export const STUDENT_DEVICE_RECHECK_MS = 6 * 60 * 60_000;

export interface PushSent {
  endpoint: string;
  at: number;
}

export interface ProfileRefused {
  email: string;
  at: number;
}

export interface FocusClientDeps {
  origins: readonly string[];
  ownPages: string;
  protocol: number;
  email(): Promise<string | undefined>;
  studentDevice?(): Promise<boolean>;
  status(body: FocusStatusRequest): Promise<ApiResult<unknown>>;
  report(body: FocusReportRequest): Promise<ApiResult<unknown>>;
  load(): Promise<FocusLocalState | undefined>;
  save(state: FocusLocalState | null): Promise<void>;
  pushSubscription(): Promise<FocusPushSubscription | null>;
  loadPushSent(): Promise<PushSent | undefined>;
  savePushSent(sent: PushSent): Promise<void>;
  loadRefused(): Promise<ProfileRefused | undefined>;
  saveRefused(refused: ProfileRefused | null): Promise<void>;
  activeUrl(): Promise<string | undefined>;
  activeOpened(): Promise<boolean>;
  activeFullscreen(): Promise<boolean>;
  enforce(state: FocusLocalState | null | undefined): Promise<void>;
  openFocusPage(): Promise<void>;
  setBadge(text: string): Promise<void>;
  loadTries(sessionId: string): Promise<number>;
  saveTries(sessionId: string, tries: number): Promise<void>;
  setTicking(on: boolean): Promise<void>;
  now(): number;
}

const isActiveFalse = (value: unknown) =>
  typeof value === 'object' &&
  value !== null &&
  (value as { active?: unknown }).active === false;

export function createFocusClient(deps: FocusClientDeps) {
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(step: () => Promise<T>): Promise<T> => {
    const next = queue.then(step, step);
    queue = next.catch(() => undefined);
    return next;
  };

  const redraw = async (state: FocusLocalState | null | undefined) => {
    const now = deps.now();
    await deps.enforce(state).catch(() => undefined);
    await deps.setTicking(isEnforcing(state, now));
    await deps.setBadge(badgeText(state, now));
  };

  const clear = async () => {
    await deps.save(null);
    await redraw(null);
  };

  const pushToSend = async (): Promise<FocusPushSubscription | undefined> => {
    const sub = await deps.pushSubscription().catch(() => null);
    if (!sub) return undefined;
    const sent = await deps.loadPushSent().catch(() => undefined);
    return sent?.endpoint === sub.endpoint &&
      deps.now() - sent.at < PUSH_RESEND_MS
      ? undefined
      : sub;
  };

  const observe = async (force: boolean, recheck = true) => {
    const state = await deps.load();
    const now = deps.now();
    if (!state || !isEnforcing(state, now)) return;
    const url = await deps.activeUrl().catch(() => undefined);
    const fullscreen =
      state.session.level !== 'lock' ||
      (await deps.activeFullscreen().catch(() => true));
    const opened = await deps.activeOpened().catch(() => false);
    const status = statusFor(
      url,
      state.session,
      deps.origins,
      deps.ownPages,
      fullscreen,
      opened
    );
    const host = liveHostFor(url, state.session);
    const due =
      force ||
      status !== state.reported ||
      host !== state.reportedHost ||
      (state.blockedTries !== (state.reportedTries ?? 0) &&
        now - state.reportedAt >= TRIES_REPORT_GAP_MS) ||
      now - state.reportedAt >= FOCUS_REPORT_MIN_INTERVAL_MS - 5_000;
    if (!due) return;
    const res = await deps.report({
      sessionId: state.session.sessionId,
      protocol: deps.protocol,
      status,
      blockedTries: state.blockedTries,
      host,
    });
    if (!res.ok) return;
    await deps.save({
      ...state,
      reported: status,
      reportedAt: now,
      reportedHost: host,
      reportedTries: state.blockedTries,
    });
    if (recheck && isActiveFalse(res.value)) await check();
  };

  const mayAsk = async (
    email: string | undefined,
    fresh: boolean,
    student: boolean
  ) => {
    if (!email || !isDistrictEmail(email)) return false;
    if (fresh) return true;
    const refused = await deps.loadRefused().catch(() => undefined);
    return (
      refused?.email !== email.toLowerCase() ||
      deps.now() - refused.at >=
        (student ? STUDENT_DEVICE_RECHECK_MS : REFUSED_RECHECK_MS)
    );
  };

  const check = async (fresh = false) => {
    const email = await deps.email().catch(() => undefined);
    const student = (await deps.studentDevice?.().catch(() => true)) ?? false;
    if (!(await mayAsk(email, fresh, student))) {
      if (await deps.load()) await clear();
      return;
    }
    const push = await pushToSend();
    const res = await deps.status({
      protocol: deps.protocol,
      ...(push ? { push } : {}),
      ...(student ? { studentDevice: true as const } : {}),
    });
    const prev = await deps.load();
    if (!res.ok) {
      const refused =
        res.why === 'no-access' ||
        (res.why === 'signed-out' && !isEnforcing(prev, deps.now()));
      if (refused) await clear();
      else await redraw(prev);
      if (res.why === 'no-access' && email)
        await deps
          .saveRefused({ email: email.toLowerCase(), at: deps.now() })
          .catch(() => undefined);
      return;
    }
    await deps.saveRefused(null).catch(() => undefined);
    const reply = parseStatusReply(res.value);
    if (!reply) {
      await redraw(prev);
      return;
    }
    if (push)
      await deps
        .savePushSent({ endpoint: push.endpoint, at: deps.now() })
        .catch(() => undefined);
    if (!reply.session) {
      await clear();
      return;
    }
    const now = deps.now();
    const same = prev?.session.sessionId === reply.session.sessionId;
    const next: FocusLocalState = {
      session: reply.session,
      offsetMs: reply.serverNow - now,
      reported: same ? prev.reported : null,
      reportedAt: same ? prev.reportedAt : 0,
      reportedHost: same ? prev.reportedHost : null,
      blockedTries: same
        ? prev.blockedTries
        : await deps.loadTries(reply.session.sessionId).catch(() => 0),
      reportedTries: same ? prev.reportedTries : 0,
    };
    await deps.save(next);
    await redraw(next);
    if (!isEnforcing(next, now)) return;
    if (!isEnforcing(prev, now) || !same)
      await deps.openFocusPage().catch(() => undefined);
    await observe(!same, false);
  };

  return {
    check: (fresh = false) => serial(() => check(fresh)),
    observe: () => serial(() => observe(false)),
    blocked: () =>
      serial(async () => {
        const state = await deps.load();
        if (!state || !isEnforcing(state, deps.now())) return;
        const tries = state.blockedTries + 1;
        await deps.save({ ...state, blockedTries: tries });
        await deps
          .saveTries(state.session.sessionId, tries)
          .catch(() => undefined);
        await observe(false);
      }),
    tick: () =>
      serial(async () => {
        const state = await deps.load();
        if (!state || !isEnforcing(state, deps.now())) {
          await (state ? check() : redraw(undefined));
          return;
        }
        await redraw(state);
        await observe(false);
      }),
  };
}
