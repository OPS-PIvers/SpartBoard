import {
  FOCUS_MAX_MINUTES,
  FOCUS_MAX_SITES,
  type FocusLevel,
  type FocusPanelClass,
  type FocusPanelListReply,
  type FocusPanelRequest,
  type FocusPanelSession,
  type FocusSite,
} from '@/functions/src/shared/focus/contract';
import {
  isFocusSite,
  parseFocusSite,
} from '@/functions/src/shared/focus/allowlist';
import type { ApiResult } from '../spartboardApi';

export interface FocusPanelMessage {
  type: 'focus/panel';
  body: FocusPanelRequest;
}

export type FocusPanelReply = ApiResult<unknown>;

const ID = /^[^/]{1,128}$/;
const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);

export function parseFocusPanelMessage(msg: unknown): FocusPanelMessage | null {
  if (!isObj(msg) || msg.type !== 'focus/panel' || !isObj(msg.body))
    return null;
  const b = msg.body;
  const wrap = (body: FocusPanelRequest): FocusPanelMessage => ({
    type: 'focus/panel',
    body,
  });
  if (b.action === 'list') return wrap({ action: 'list' });
  if (
    (b.action === 'extend' || b.action === 'release' || b.action === 'end') &&
    isId(b.sessionId)
  )
    return wrap({ action: b.action, sessionId: b.sessionId });
  if (
    b.action === 'start' &&
    isId(b.classId) &&
    typeof b.className === 'string' &&
    b.className.length <= 100 &&
    Number.isInteger(b.minutes) &&
    (b.minutes as number) >= 1 &&
    (b.minutes as number) <= FOCUS_MAX_MINUTES &&
    Array.isArray(b.sites) &&
    b.sites.length >= 1 &&
    b.sites.length <= FOCUS_MAX_SITES &&
    b.sites.every(isFocusSite)
  )
    return wrap({
      action: 'start',
      classId: b.classId,
      className: b.className,
      minutes: b.minutes as number,
      sites: b.sites.map(({ host, path }) => ({ host, path })),
    });
  return null;
}

const LEVELS: readonly FocusLevel[] = ['monitor', 'redirect', 'lock'];

export function parseFocusPanelList(raw: unknown): FocusPanelListReply | null {
  if (
    !isObj(raw) ||
    !Array.isArray(raw.classes) ||
    !Array.isArray(raw.sessions)
  )
    return null;
  const classes = raw.classes.filter(
    (c): c is FocusPanelClass =>
      isObj(c) && isId(c.classId) && typeof c.name === 'string'
  );
  const sessions = raw.sessions.filter(
    (s): s is FocusPanelSession =>
      isObj(s) &&
      isId(s.sessionId) &&
      isId(s.classId) &&
      typeof s.className === 'string' &&
      LEVELS.includes(s.level as FocusLevel) &&
      Array.isArray(s.sites) &&
      s.sites.every(isFocusSite) &&
      typeof s.endsAt === 'number' &&
      typeof s.studentCount === 'number'
  );
  return { canStart: raw.canStart === true, classes, sessions };
}

const keepsPath = (site: FocusSite) =>
  site.host === 'docs.google.com' ||
  site.host === 'sites.google.com' ||
  (site.host === 'drive.google.com' && site.path.startsWith('/file/d/'));

export function siteForTab(url: string | undefined): FocusSite | null {
  const site = url ? parseFocusSite(url) : null;
  if (!site) return null;
  return keepsPath(site) && site.path ? site : { host: site.host, path: '' };
}

export const siteLabel = (site: FocusSite) => `${site.host}${site.path}`;

export function minutesLeft(endsAt: number, now: number): string {
  const min = Math.max(0, Math.ceil((endsAt - now) / 60_000));
  return min <= 1 ? '1 min left' : `${min} min left`;
}
