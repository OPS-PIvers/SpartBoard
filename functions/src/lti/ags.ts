import { signToolJwt } from './toolKey';
import { OPAQUE_REDIRECT_TYPE } from './config';
import { safeErr } from '../safeLog';

const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer';
const NET_TIMEOUT_MS = 15000;
const TOKEN_REFRESH_MARGIN_MS = 60_000;

interface TokenCacheEntry {
  token: string;
  expiresAt: number;
}
const tokenCache = new Map<string, TokenCacheEntry>();

export function _resetAgsTokenCache(): void {
  tokenCache.clear();
}

export interface AgsTokenOptions {
  clientId: string;
  tokenUrl: string;
  privatePem: string;
  scopes: string[];
}

export async function getAgsAccessToken(
  opts: AgsTokenOptions
): Promise<string> {
  const scopeKey = opts.scopes.slice().sort().join(' ');
  const cacheKey = `${opts.clientId}\n${opts.tokenUrl}\n${scopeKey}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + TOKEN_REFRESH_MARGIN_MS)
    return cached.token;

  const assertion = await signToolJwt(opts.privatePem, {
    issuer: opts.clientId,
    subject: opts.clientId,
    audience: opts.tokenUrl,
    expiresInSec: 300,
  });

  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_assertion_type: ASSERTION_TYPE,
    client_assertion: assertion,
    scope: opts.scopes.join(' '),
  });

  const res = await fetch(opts.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(NET_TIMEOUT_MS),
    redirect: 'manual',
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const reason =
      res.type === OPAQUE_REDIRECT_TYPE
        ? 'refused redirect (SSRF guard)'
        : `${res.status}`;
    const suffix = text ? `: ${text.slice(0, 300)}` : '';
    throw new Error(`AGS token exchange failed (${reason})${suffix}`);
  }
  const json = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!json.access_token) {
    throw new Error('AGS token response missing access_token');
  }
  const ttlMs =
    (typeof json.expires_in === 'number' ? json.expires_in : 3600) * 1000;
  tokenCache.set(cacheKey, {
    token: json.access_token,
    expiresAt: Date.now() + ttlMs,
  });
  return json.access_token;
}

export function scoresUrl(lineitemUrl: string): string {
  const q = lineitemUrl.indexOf('?');
  const query = q < 0 ? '' : lineitemUrl.slice(q);
  const base = (q < 0 ? lineitemUrl : lineitemUrl.slice(0, q)).replace(
    /\/+$/,
    ''
  );
  return `${base}/scores${query}`;
}

export interface AgsScore {
  userId: string;
  scoreGiven?: number;
  scoreMaximum: number;
  comment?: string;
}

export interface PostScoreInput {
  lineitemUrl: string;
  accessToken: string;
  score: AgsScore;
  timestamp: string;
}

export async function postScore(
  opts: PostScoreInput
): Promise<{ ok: boolean; status: number; isRedirect: boolean }> {
  const { scoreGiven } = opts.score;
  const payload = {
    userId: opts.score.userId,
    ...(scoreGiven === undefined
      ? { activityProgress: 'Initialized', gradingProgress: 'NotReady' }
      : {
          scoreGiven,
          scoreMaximum: opts.score.scoreMaximum,
          activityProgress: 'Completed',
          gradingProgress: 'FullyGraded',
        }),
    timestamp: opts.timestamp,
    ...(opts.score.comment ? { comment: opts.score.comment } : {}),
  };
  try {
    const res = await fetch(scoresUrl(opts.lineitemUrl), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${opts.accessToken}`,
        'Content-Type': 'application/vnd.ims.lis.v1.score+json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(NET_TIMEOUT_MS),
      redirect: 'manual',
    });
    if (!res.ok) {
      await res.text().catch(() => '');
      const isRedirect = res.type === OPAQUE_REDIRECT_TYPE;
      if (isRedirect) {
        console.warn('[ags] postScore refused redirect (SSRF guard)');
      }
      return { ok: false, status: res.status, isRedirect };
    }
    await res.text().catch(() => '');
    return { ok: true, status: res.status, isRedirect: false };
  } catch (err) {
    console.warn('[ags] postScore failed (network/timeout):', safeErr(err));
    return { ok: false, status: 0, isRedirect: false };
  }
}

type PostScoreOpts = Parameters<typeof postScore>[0];
type PostScoreResult = Awaited<ReturnType<typeof postScore>>;

export const isRetryableScoreStatus = (r: PostScoreResult): boolean =>
  !r.ok &&
  !r.isRedirect &&
  (r.status === 0 || r.status === 408 || r.status === 429 || r.status >= 500);

export const SCORE_RETRY_DELAYS_MS = [2000, 5000, 10000];
const SCORE_SPACING_MS = 150;

export function pacedScorePoster(opts: {
  deadline: number;
  post?: (o: PostScoreOpts) => Promise<PostScoreResult>;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
  spacingMs?: number;
}): (o: PostScoreOpts) => Promise<PostScoreResult> {
  const post = opts.post ?? postScore;
  const now = opts.now ?? Date.now;
  const wait =
    opts.wait ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const spacing = opts.spacingMs ?? SCORE_SPACING_MS;
  let nextSlot = 0;
  const slot = async (): Promise<void> => {
    const t = now();
    const at = Math.max(t, nextSlot);
    nextSlot = at + spacing;
    if (at > t) await wait(at - t);
  };
  return async (o) => {
    let r: PostScoreResult = { ok: false, status: 0, isRedirect: false };
    for (let attempt = 0; ; attempt++) {
      await slot();
      if (now() > opts.deadline) return r;
      r = await post(o);
      const delay = SCORE_RETRY_DELAYS_MS[attempt];
      if (
        !isRetryableScoreStatus(r) ||
        delay === undefined ||
        now() + delay > opts.deadline
      ) {
        return r;
      }
      await wait(delay + Math.floor(Math.random() * 500));
    }
  };
}
