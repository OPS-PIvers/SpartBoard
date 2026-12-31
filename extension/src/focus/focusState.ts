import {
  FOCUS_LEVELS,
  FOCUS_MAX_SITES,
  type FocusActiveSession,
  type FocusLevel,
  type FocusReportedStatus,
  type FocusStatusReply,
} from '@/functions/src/shared/focus/contract';
import {
  matchFocusUrl,
  normalizeFocusSites,
} from '@/functions/src/shared/focus/allowlist';
import { profileFromEmail } from '@/components/tours/web/extensionProtocol';

export const FOCUS_STATE_KEY = 'focus';
export const FOCUS_ENDED_KEY = 'focusEnded';

export interface FocusLocalState {
  session: FocusActiveSession;
  offsetMs: number;
  reported: FocusReportedStatus | null;
  reportedAt: number;
  reportedHost: string | null;
  blockedTries: number;
  reportedTries?: number;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const finite = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

export function parseStatusReply(raw: unknown): FocusStatusReply | null {
  if (!isPlainObject(raw) || !finite(raw.serverNow)) return null;
  if (raw.session === null) return { session: null, serverNow: raw.serverNow };
  const s = raw.session;
  if (
    !isPlainObject(s) ||
    typeof s.sessionId !== 'string' ||
    s.sessionId === '' ||
    s.sessionId.length > 200 ||
    typeof s.teacherName !== 'string' ||
    !FOCUS_LEVELS.includes(s.level as FocusLevel) ||
    !Array.isArray(s.sites) ||
    !finite(s.endsAt) ||
    typeof s.released !== 'boolean' ||
    typeof s.showLiveSite !== 'boolean'
  ) {
    return null;
  }
  return {
    serverNow: raw.serverNow,
    session: {
      sessionId: s.sessionId,
      teacherName: s.teacherName.slice(0, 120),
      level: s.level as FocusLevel,
      sites: normalizeFocusSites(s.sites).slice(0, FOCUS_MAX_SITES),
      endsAt: s.endsAt,
      released: s.released,
      showLiveSite: s.showLiveSite,
    },
  };
}

export const isDistrictEmail = (email: string | undefined) =>
  profileFromEmail(email) === 'staff';

export const msLeft = (state: FocusLocalState, deviceNow: number) =>
  Math.max(0, state.session.endsAt - (deviceNow + state.offsetMs));

export const minutesLeft = (state: FocusLocalState, deviceNow: number) =>
  Math.ceil(msLeft(state, deviceNow) / 60_000);

export const isEnforcing = (
  state: FocusLocalState | null | undefined,
  deviceNow: number
): boolean =>
  !!state && !state.session.released && msLeft(state, deviceNow) > 0;

export const badgeText = (
  state: FocusLocalState | null | undefined,
  deviceNow: number
) =>
  state && isEnforcing(state, deviceNow)
    ? `${minutesLeft(state, deviceNow)}m`
    : '';

const BROWSER_SCHEMES = new Set(['chrome:', 'chrome-search:', 'chrome-error:']);

export function isBlockedTopLevel(
  url: string,
  sites: FocusActiveSession['sites'],
  origins: readonly string[],
  ownPages: string,
  opened: boolean
): boolean {
  if (!url) return false;
  const verdict = matchFocusUrl(url, sites, origins);
  if (verdict !== 'not-web') return verdict === 'blocked';
  if (ownPages && url.startsWith(ownPages)) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return true;
  }
  const scheme = parsed.protocol.toLowerCase();
  if (BROWSER_SCHEMES.has(scheme)) return false;
  if (scheme === 'about:')
    return !opened || parsed.pathname.toLowerCase() !== 'blank';
  if (scheme === 'blob:' || scheme === 'filesystem:') {
    let inner: URL;
    try {
      inner = new URL(parsed.pathname);
    } catch {
      return true;
    }
    if (inner.protocol !== 'https:' && inner.protocol !== 'http:') return true;
    return matchFocusUrl(`${inner.origin}/`, sites, origins) !== 'allowed';
  }
  return true;
}

export function statusFor(
  url: string | undefined,
  session: FocusActiveSession,
  origins: readonly string[],
  ownPages: string,
  fullscreen = true,
  opened = false
): FocusReportedStatus {
  if (session.level === 'lock' && !session.released && !fullscreen)
    return 'away';
  return url && isBlockedTopLevel(url, session.sites, origins, ownPages, opened)
    ? 'away'
    : 'on-task';
}

export function liveHostFor(
  url: string | undefined,
  session: FocusActiveSession
): string | null {
  if (!session.showLiveSite || !url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? parsed.hostname.toLowerCase()
      : null;
  } catch {
    return null;
  }
}

export const siteUrl = (site: { host: string; path: string }) =>
  `https://${site.host}${site.path}`;
