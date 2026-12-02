/**
 * Link preview callable for Activity Wall "link" posts (P1-3).
 *
 * `fetchLinkPreview` fetches a URL server-side and returns OpenGraph/title
 * metadata for the client to render as a card. Follows the SSRF guards from
 * `embedProxy.ts` but with an open host list (any public host) instead of a
 * closed allowlist, plus DNS-resolution-based private-IP blocking so a
 * public hostname that resolves to an internal address is also rejected.
 */
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import axios from 'axios';
import { ALLOWED_ORIGINS } from './classlinkShared';
import {
  createPinnedAgent,
  resolveAndValidateHost,
  type ResolvedAddress,
} from './ssrfGuard';
import './functionsInit';
import { assertViewAsAllowed } from './viewAsGuard';
import { decodeHtmlEntities } from './htmlEntities';
import { safeErr } from './safeLog';

const MAX_REDIRECTS = 2;
const MAX_RESPONSE_BYTES = 1_048_576;
const FETCH_TIMEOUT_MS = 5_000;
const RATE_LIMIT_MAX_CALLS = 30;
const RATE_LIMIT_ANON_MAX_CALLS = 10;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_ENTRIES = 5_000;
const GLOBAL_RATE_LIMIT_MAX_CALLS = 300;

export interface LinkPreviewResult {
  title?: string;
  description?: string;
  image?: string;
  domain: string;
  videoId?: string;
}

// Best-effort per-instance rate limit — not shared across instances, but
// cheap and good enough to blunt abuse; documented as such.
const callCounts = new Map<string, number[]>();
let globalCallTimes: number[] = [];

function isRateLimited(
  uid: string,
  now: number,
  isAnonymous: boolean
): boolean {
  globalCallTimes = globalCallTimes.filter(
    (t) => now - t < RATE_LIMIT_WINDOW_MS
  );
  // Rejected calls must not count toward the limits, or a blocked caller
  // keeps the window full and starves everyone else.
  if (globalCallTimes.length >= GLOBAL_RATE_LIMIT_MAX_CALLS) {
    return true;
  }

  const calls = (callCounts.get(uid) ?? []).filter(
    (t) => now - t < RATE_LIMIT_WINDOW_MS
  );
  callCounts.set(uid, calls);
  // Evict other uids whose whole window has expired so the map can't grow unbounded.
  for (const [key, times] of callCounts) {
    if (key !== uid && times.every((t) => now - t >= RATE_LIMIT_WINDOW_MS)) {
      callCounts.delete(key);
    }
  }
  // Best-effort cap: if still oversized (rotating anon uids), drop the oldest entries.
  while (callCounts.size > RATE_LIMIT_MAX_ENTRIES) {
    const oldestKey = callCounts.keys().next().value;
    if (oldestKey === undefined) break;
    callCounts.delete(oldestKey);
  }
  const maxCalls = isAnonymous
    ? RATE_LIMIT_ANON_MAX_CALLS
    : RATE_LIMIT_MAX_CALLS;
  if (calls.length >= maxCalls) {
    return true;
  }
  globalCallTimes.push(now);
  calls.push(now);
  return false;
}

function youtubeVideoId(parsedUrl: URL): string | null {
  const host = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'youtu.be') {
    const id = parsedUrl.pathname.slice(1);
    return id || null;
  }
  if (
    (host === 'youtube.com' || host === 'm.youtube.com') &&
    parsedUrl.pathname === '/watch'
  ) {
    return parsedUrl.searchParams.get('v');
  }
  return null;
}

// Linear scans only: the page is attacker-controlled HTML of up to 1 MiB.
const ATTR_RE =
  /([^\s"'<>/=]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

interface LinkPreviewMeta {
  meta: Map<string, string>;
  title: string | null;
}

// ASCII-only lower-casing keeps indices aligned with `html`.
function asciiLower(html: string): string {
  return html.replace(/[A-Z]+/g, (c) => c.toLowerCase());
}

function scanMetaTags(html: string, lower: string): Map<string, string> {
  const meta = new Map<string, string>();
  const len = html.length;
  let pos = 0;
  while (pos < len) {
    const start = lower.indexOf('<meta', pos);
    if (start < 0) break;
    const after = html[start + 5];
    if (after !== undefined && /\w/.test(after)) {
      pos = start + 5;
      continue;
    }
    let j = start + 5;
    let quote: string | null = null;
    for (; j < len; j += 1) {
      const c = html[j];
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '>') {
        break;
      } else if (c === '"' || c === "'") {
        quote = c;
      }
    }
    if (j >= len) break;
    const keys: string[] = [];
    let content: string | null = null;
    for (const m of html.slice(start + 5, j).matchAll(ATTR_RE)) {
      if (m[2] === undefined && m[3] === undefined && m[4] === undefined) {
        continue;
      }
      const name = m[1].toLowerCase();
      const value = m[2] ?? m[3] ?? m[4] ?? '';
      if (name === 'property' || name === 'name') {
        keys.push(value.toLowerCase());
      } else if (name === 'content' && content === null) {
        content = value;
      }
    }
    if (content !== null) {
      for (const key of keys) {
        if (!meta.has(key)) meta.set(key, decodeHtmlEntities(content).trim());
      }
    }
    pos = j + 1;
  }
  return meta;
}

function scanTitleTag(html: string, lower: string): string | null {
  let pos = 0;
  while (pos < html.length) {
    const start = lower.indexOf('<title', pos);
    if (start < 0) return null;
    const gt = html.indexOf('>', start + 6);
    if (gt < 0) return null;
    const lt = html.indexOf('<', gt + 1);
    if (lt >= 0 && lower.startsWith('</title>', lt)) {
      return decodeHtmlEntities(html.slice(gt + 1, lt)).trim();
    }
    // Every `<title` before `gt` shares this `>`, so none of them can match.
    pos = gt + 1;
  }
  return null;
}

export function parseLinkPreviewHtml(html: string): LinkPreviewMeta {
  const lower = asciiLower(html);
  return { meta: scanMetaTags(html, lower), title: scanTitleTag(html, lower) };
}

export const fetchLinkPreview = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 20,
    cors: ALLOWED_ORIGINS,
  },
  async (request): Promise<LinkPreviewResult> => {
    await assertViewAsAllowed(request, { read: true });
    if (!request.auth) {
      throw new HttpsError(
        'unauthenticated',
        'The function must be called while authenticated.'
      );
    }
    const isAnonymous =
      request.auth.token?.firebase?.sign_in_provider === 'anonymous';
    if (isRateLimited(request.auth.uid, Date.now(), isAnonymous)) {
      throw new HttpsError(
        'resource-exhausted',
        'Too many link preview requests. Try again in a few minutes.'
      );
    }

    const data = request.data as { url?: unknown };
    if (typeof data?.url !== 'string' || data.url.length === 0) {
      throw new HttpsError('invalid-argument', 'A url string is required.');
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(data.url);
    } catch {
      throw new HttpsError('invalid-argument', 'Invalid URL provided.');
    }
    if (parsedUrl.protocol !== 'https:') {
      throw new HttpsError('invalid-argument', 'Only HTTPS URLs are allowed.');
    }

    const videoId = youtubeVideoId(parsedUrl);
    if (videoId) {
      return { domain: 'youtube.com', videoId };
    }

    let currentUrl = parsedUrl;
    let html = '';
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      if (currentUrl.protocol !== 'https:') {
        throw new HttpsError(
          'invalid-argument',
          'Only HTTPS URLs are allowed.'
        );
      }
      let addresses: ResolvedAddress[];
      try {
        addresses = await resolveAndValidateHost(currentUrl.hostname);
      } catch {
        throw new HttpsError(
          'invalid-argument',
          'URLs pointing to private or reserved hosts are not allowed.'
        );
      }

      let response;
      try {
        response = await axios.get<string>(currentUrl.toString(), {
          maxContentLength: MAX_RESPONSE_BYTES,
          maxBodyLength: MAX_RESPONSE_BYTES,
          maxRedirects: 0,
          timeout: FETCH_TIMEOUT_MS,
          responseType: 'text',
          // Only 2xx counts as success; 3xx/4xx/5xx all reject with error.response so redirects are handled below.
          validateStatus: (status) => status < 300,
          headers: { 'User-Agent': 'SpartBoardLinkPreview/1.0' },
          httpsAgent: createPinnedAgent(addresses),
        });
      } catch (error: unknown) {
        if (
          axios.isAxiosError(error) &&
          error.response &&
          error.response.status >= 300 &&
          error.response.status < 400
        ) {
          const location = error.response.headers?.location as
            string | undefined;
          if (!location || hop === MAX_REDIRECTS) {
            throw new HttpsError('failed-precondition', 'Too many redirects.');
          }
          try {
            currentUrl = new URL(location, currentUrl);
          } catch {
            throw new HttpsError('failed-precondition', 'Invalid redirect.');
          }
          continue;
        }
        console.error('Link preview fetch error:', safeErr(error));
        // Generic message: the detail is an SSRF signal channel for anonymous callers.
        throw new HttpsError('internal', 'Failed to fetch URL.');
      }

      const contentType = (
        (response.headers?.['content-type'] as string) || ''
      ).toLowerCase();
      if (!contentType.includes('text/html')) {
        throw new HttpsError(
          'invalid-argument',
          'URL did not return an HTML page.'
        );
      }
      html = response.data;
      break;
    }

    const parsed = parseLinkPreviewHtml(html);
    const title = parsed.meta.get('og:title') ?? parsed.title ?? '';
    const description = parsed.meta.get('og:description') ?? '';
    const rawImage = parsed.meta.get('og:image');
    let image: string | undefined;
    if (rawImage) {
      try {
        const imageUrl = new URL(rawImage, currentUrl);
        if (imageUrl.protocol === 'https:') {
          image = imageUrl.toString();
        }
      } catch {
        image = undefined;
      }
    }

    return {
      title: title || undefined,
      description: description || undefined,
      image,
      domain: currentUrl.hostname,
    };
  }
);
