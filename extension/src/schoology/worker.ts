// Service-worker side of Schoology import (SCHOOLOGY_QUIZ_IMPORT Q4, Q8): inject the button on quiz pages, send to the inbox, open the review.

import type { ApiResult } from '../spartboardApi';
import {
  parseSchoologyMessage,
  type PictureReply,
  type SendReply,
} from './messages';
import { isSchoologyHost, schoologyPage } from './page';
import { MAX_FETCH_BYTES, toBase64, type InboxRequest } from './payload';

export const STATUS_KEY = 'schoologyImportStatus';
const BLOCKED_MESSAGE = 'Your district turned off sending from this page.';
const STATUS_MINUTES = 30;
const FAILED_STATUS_MINUTES = 5;

export interface BoardTab {
  id: number;
  windowId: number;
  origin: string;
  /** URL path; a PLC or gradebook page is never navigated away. */
  path?: string;
  /** Loaded and not discarded, so a script can run in it now. */
  ready: boolean;
  /** Already showing the review URL, so a click needs no second tab. */
  reviewing?: boolean;
}

interface StatusCache {
  enabled: boolean;
  at: number;
}

export interface SchoologyWorkerDeps {
  /** SpartBoard's page origins; the first is where a new review tab opens. */
  origins: readonly string[];
  isStaff: () => Promise<boolean>;
  status: () => Promise<ApiResult<{ enabled: boolean; hasAccount: boolean }>>;
  send: (
    request: InboxRequest
  ) => Promise<ApiResult<{ questions: number; pictures: number }>>;
  loadStatus: () => Promise<StatusCache | undefined>;
  saveStatus: (status: StatusCache) => Promise<void>;
  inject: (tabId: number) => Promise<void>;
  /** True on a page the district's Send block list covers (IMPORT D16); readers are refused there too. */
  blocked?: (url: string) => Promise<boolean>;
  /** Open SpartBoard tabs showing a board, most recent first. */
  boardTabs: () => Promise<BoardTab[]>;
  focus: (tab: BoardTab) => Promise<void>;
  /** Fires the review event in a loaded board; true only when the page heard it. */
  askForReview: (tabId: number) => Promise<boolean>;
  /** Loads `url` in the tab, for a board that was discarded or still loading. */
  navigate: (tabId: number, url: string) => Promise<void>;
  openTab: (url: string) => Promise<void>;
  /** Downloads a question's picture from any site, which the page's CORS can't. */
  fetchPicture?: (url: string, init: RequestInit) => Promise<Response>;
  now: () => number;
}

/** A public web address: no IP literal, local name or intranet host, so a quiz can't reach into the teacher's network. */
export function publicPictureUrl(raw: string, maxLength = 2048): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port || raw.length > maxLength)
    return null;
  const host = url.hostname.toLowerCase().replace(/\.+$/, '');
  if (!host.includes('.') || host.startsWith('[')) return null;
  if (/^[\d.]+$/.test(host)) return null;
  if (
    /(^|\.)(localhost|localdomain|local|internal|lan|home|corp|intranet|test|invalid|arpa)$/.test(
      host
    )
  )
    return null;
  return url;
}

/** Redirects a picture download may take before it is refused. */
const MAX_PICTURE_HOPS = 3;

/** Picture hosts whose own redirects lead to their signed file storage; Drive links redirect to its download host. */
const trustedPictureHost = (host: string): boolean =>
  isSchoologyHost(host) ||
  /^[a-z0-9-]+\.learnosity\.com$/i.test(host) ||
  /^(drive\.google\.com|drive\.usercontent\.google\.com|([a-z0-9-]+\.)+googleusercontent\.com)$/i.test(
    host
  );

/** A stalled picture download gives up so Send never hangs. */
const PICTURE_TIMEOUT_MS = 30_000;

/** The body, refused past `max` bytes without reading the rest. */
async function readCapped(
  res: Response,
  max: number
): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get('Content-Length') ?? '');
  if (Number.isFinite(declared) && declared > max) return null;
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

export function createSchoologyWorker(deps: SchoologyWorkerDeps) {
  /** The cached answer from `schoologyImportStatusV1`; no button, no reading, without the flag (Q14). */
  async function enabled(): Promise<boolean> {
    if (!(await deps.isStaff())) return false;
    const cached = await deps.loadStatus();
    const ttl =
      (cached?.enabled ? STATUS_MINUTES : FAILED_STATUS_MINUTES) * 60_000;
    if (cached && deps.now() - cached.at < ttl) return cached.enabled;
    const result = await deps.status();
    const on = result.ok && result.value.enabled && result.value.hasAccount;
    await deps.saveStatus({ enabled: on, at: deps.now() });
    return on;
  }

  async function navigated(tabId: number, frameId: number, url: string) {
    if (frameId !== 0 || !schoologyPage(url)) return;
    if (await deps.blocked?.(url)) return;
    if (await enabled()) await deps.inject(tabId);
  }

  const reviewUrl = (origin: string) => `${origin}/?schoologyImport=1`;

  async function openReview(): Promise<void> {
    const [tab] = await deps.boardTabs();
    if (!tab) {
      await deps.openTab(reviewUrl(deps.origins[0]));
      return;
    }
    await deps.focus(tab);
    // An open board hears the event without reloading; one that can't opens the review in a new tab, and a sleeping tab has nothing to lose.
    if (!tab.ready) {
      if (tab.path !== undefined && tab.path !== '/')
        return deps.openTab(reviewUrl(tab.origin));
      return deps.navigate(tab.id, reviewUrl(tab.origin));
    }
    const heard = await deps.askForReview(tab.id).catch(() => false);
    if (!heard && !tab.reviewing) await deps.openTab(reviewUrl(tab.origin));
  }

  /** Handles a message from the content script; null when it isn't one, so another listener may answer. */
  function message(
    raw: unknown,
    senderUrl: string | undefined
  ): Promise<SendReply | PictureReply | { ok: true }> | null {
    const msg = parseSchoologyMessage(raw);
    if (!msg) return null;
    let host: string;
    try {
      host = new URL(senderUrl ?? '').hostname;
    } catch {
      return Promise.resolve({ ok: false, why: 'no-access' });
    }
    if (!isSchoologyHost(host))
      return Promise.resolve({ ok: false, why: 'no-access' });
    if (msg.type === 'schoology/open')
      return openReview().then(() => ({ ok: true as const }));
    if (msg.type === 'schoology/picture') return picture(msg.url);
    const send = async (): Promise<SendReply> => {
      if (await deps.blocked?.(senderUrl ?? ''))
        return { ok: false, why: 'no-access', message: BLOCKED_MESSAGE };
      const result = await deps.send(msg.request);
      return result.ok ? { ok: true, ...result.value } : result;
    };
    return send();
  }

  async function picture(raw: string): Promise<PictureReply> {
    const first = publicPictureUrl(raw);
    const fetchPicture = deps.fetchPicture;
    if (!first || !fetchPicture) return { ok: false };
    let url: URL = first;
    const signal = AbortSignal.timeout(PICTURE_TIMEOUT_MS);
    const done = async (res: Response): Promise<PictureReply> => {
      const bytes = await readCapped(res, MAX_FETCH_BYTES);
      return bytes && bytes.length > 0
        ? { ok: true, data: toBase64(bytes) }
        : { ok: false };
    };
    try {
      // Each redirect hop Chrome shows is checked before it is requested.
      for (let hop = 0; hop <= MAX_PICTURE_HOPS; hop++) {
        const schoology = isSchoologyHost(url.hostname);
        if (schoology && url.protocol !== 'https:') return { ok: false };
        // Only Schoology's own files need the teacher's sign-in; no other site gets their cookies.
        const res = await fetchPicture(url.toString(), {
          credentials: schoology ? 'include' : 'omit',
          redirect: 'manual',
          signal,
        });
        if (res.type === 'opaqueredirect') {
          // Chrome hides where this goes, so only a trusted picture host's redirect is followed; only Schoology's own file links keep the sign-in.
          if (url.protocol !== 'https:' || !trustedPictureHost(url.hostname))
            return { ok: false };
          const followed = await fetchPicture(url.toString(), {
            credentials: schoology ? 'include' : 'omit',
            redirect: 'follow',
            signal,
          });
          // Signed file links can be long.
          if (
            !followed.ok ||
            (followed.url && !publicPictureUrl(followed.url, 16_384))
          )
            return { ok: false };
          return await done(followed);
        }
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get('Location');
          const next: URL | null = location
            ? publicPictureUrl(new URL(location, url).href, 16_384)
            : null;
          if (!next) return { ok: false };
          url = next;
          continue;
        }
        return res.ok ? await done(res) : { ok: false };
      }
      return { ok: false };
    } catch {
      return { ok: false };
    }
  }

  return { enabled, navigated, message, openReview };
}
