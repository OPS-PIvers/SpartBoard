import { FOCUS_ALWAYS_ALLOWED_HOSTS } from '@/functions/src/shared/focus/contract';
import { matchFocusUrl } from '@/functions/src/shared/focus/allowlist';
import {
  isBlockedTopLevel,
  isEnforcing,
  type FocusLocalState,
} from './focusState';

export interface TabInfo {
  id: number;
  windowId: number;
  url: string;
  active: boolean;
  lastAccessed: number;
  opened: boolean;
}

export const isBlocking = (
  state: FocusLocalState | null | undefined,
  now: number
): state is FocusLocalState =>
  !!state && isEnforcing(state, now) && state.session.level !== 'monitor';

export const isLocking = (
  state: FocusLocalState | null | undefined,
  now: number
): state is FocusLocalState =>
  isBlocking(state, now) && state.session.level === 'lock';

export const isBlockedUrl = (
  url: string,
  state: FocusLocalState,
  origins: readonly string[],
  ownPages: string,
  opened = false
) => isBlockedTopLevel(url, state.session.sites, origins, ownPages, opened);

export const focusPageUrl = (base: string, notice = false) =>
  notice ? `${base}?notice=blocked` : base;

export const parkedUrl = (base: string, original: string) =>
  `${base}?parked=${encodeURIComponent(original)}`;

export function parkedOriginal(url: string, base: string): string | null {
  if (!url.startsWith(`${base}?`)) return null;
  const original = new URLSearchParams(url.slice(base.length + 1)).get(
    'parked'
  );
  if (!original) return null;
  try {
    const parsed = new URL(original);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

export const isFocusPage = (url: string, base: string) =>
  url === base || url.startsWith(`${base}?`);

export type ReturnPlan =
  | { kind: 'reload'; tabId: number; url: string }
  | { kind: 'switch'; closeTabId: number; toTabId: number; toWindowId: number }
  | { kind: 'focus-page'; tabId: number };

export function returnPlan(
  tabId: number,
  currentUrl: string | undefined,
  tabs: readonly TabInfo[],
  state: FocusLocalState,
  origins: readonly string[],
  base: string
): ReturnPlan {
  const isWeb = (u: string) => /^https?:/i.test(u);
  const goodWeb = (u: string) =>
    isWeb(u) && matchFocusUrl(u, state.session.sites, origins) === 'allowed';
  if (currentUrl && (goodWeb(currentUrl) || isFocusPage(currentUrl, base)))
    return { kind: 'reload', tabId, url: currentUrl };
  const others = tabs
    .filter(
      (t) =>
        t.id !== tabId &&
        (goodWeb(t.url) ||
          (isFocusPage(t.url, base) && !parkedOriginal(t.url, base)))
    )
    .sort((a, b) => b.lastAccessed - a.lastAccessed);
  const home = tabs.find((t) => t.id === tabId);
  const to =
    others.find((t) => home && t.windowId === home.windowId) ?? others[0];
  return to
    ? {
        kind: 'switch',
        closeTabId: tabId,
        toTabId: to.id,
        toWindowId: to.windowId,
      }
    : { kind: 'focus-page', tabId };
}

export const tabsToPark = (
  tabs: readonly TabInfo[],
  state: FocusLocalState,
  origins: readonly string[],
  ownPages: string
) =>
  tabs.filter((t) => isBlockedUrl(t.url, state, origins, ownPages, t.opened));

export function tabsToRestore(
  tabs: readonly TabInfo[],
  blocking: FocusLocalState | null,
  origins: readonly string[],
  base: string,
  ownPages: string
): { id: number; url: string }[] {
  const out: { id: number; url: string }[] = [];
  for (const t of tabs) {
    const original = parkedOriginal(t.url, base);
    if (!original) continue;
    if (!blocking || !isBlockedUrl(original, blocking, origins, ownPages))
      out.push({ id: t.id, url: original });
  }
  return out;
}

export function lockAllowedHosts(
  state: FocusLocalState,
  origins: readonly string[]
): string[] {
  const hosts = new Set<string>(FOCUS_ALWAYS_ALLOWED_HOSTS);
  for (const site of state.session.sites) hosts.add(site.host);
  for (const origin of origins) {
    try {
      hosts.add(new URL(origin).hostname);
    } catch {
      // A malformed origin can't be allowed anyway.
    }
  }
  return [...hosts].sort();
}
