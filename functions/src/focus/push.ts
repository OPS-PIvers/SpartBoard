import {
  createECDH,
  createPrivateKey,
  sign,
  type KeyObject,
} from 'node:crypto';
import type * as admin from '../firebaseAdmin';
import { GoogleAuth } from 'google-auth-library';
import { FOCUS_PUSH_COLLECTION } from './shared.gen';

type Firestore = admin.firestore.Firestore;

export const FOCUS_VAPID_SECRET = 'FOCUS_VAPID_PRIVATE_KEY';
const VAPID_SUBJECT = 'https://spartboard.web.app';
const PUSH_HOSTS = new Set(['fcm.googleapis.com', 'android.googleapis.com']);
const PUSH_TTL_SECONDS = 60;
const SEND_TIMEOUT_MS = 5_000;
const WAKE_DEADLINE_MS = 4_000;
const KEY_RETRY_MS = 60_000;
const SEND_CONCURRENCY = 50;
const GET_ALL_CHUNK = 100;
const KEY_CACHE_MS = 10 * 60_000;
const DAY_MS = 24 * 3600_000;
export const PUSH_RETENTION_MS = 30 * DAY_MS;
const PUSH_REFRESH_AFTER_MS = 7 * DAY_MS;
export const AUTH_FAIL_DAYS_TO_DROP = 3;
const JWT_LIFETIME_S = 12 * 3600;
const JWT_REUSE_MS = 60 * 60_000;

export interface VapidKey {
  privateKey: KeyObject;
  publicKey: string;
}

const b64url = (buf: Buffer) => buf.toString('base64url');

export function parseVapidPrivateKey(raw: string): VapidKey | null {
  const bytes = Buffer.from(raw.trim(), 'base64url');
  if (
    bytes.length < 16 ||
    bytes.length > 32 ||
    b64url(bytes) !== raw.trim().replace(/=+$/, '')
  )
    return null;
  const d = Buffer.concat([Buffer.alloc(32 - bytes.length), bytes]);
  try {
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(d);
    const point = ecdh.getPublicKey();
    const privateKey = createPrivateKey({
      key: {
        kty: 'EC',
        crv: 'P-256',
        d: b64url(d),
        x: b64url(point.subarray(1, 33)),
        y: b64url(point.subarray(33, 65)),
      },
      format: 'jwk',
    });
    return { privateKey, publicKey: b64url(point) };
  } catch {
    return null;
  }
}

export function vapidJwt(key: VapidKey, audience: string, nowMs: number) {
  const header = b64url(
    Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))
  );
  const claims = b64url(
    Buffer.from(
      JSON.stringify({
        aud: audience,
        exp: Math.floor(nowMs / 1000) + JWT_LIFETIME_S,
        sub: VAPID_SUBJECT,
      })
    )
  );
  const input = `${header}.${claims}`;
  const signature = sign('sha256', Buffer.from(input), {
    key: key.privateKey,
    dsaEncoding: 'ieee-p1363',
  });
  return `${input}.${b64url(signature)}`;
}

export function pushAudience(endpoint: unknown): string | null {
  if (typeof endpoint !== 'string' || endpoint.length > 2048) return null;
  try {
    const url = new URL(endpoint);
    if (
      url.protocol !== 'https:' ||
      url.port !== '' ||
      url.username !== '' ||
      url.password !== '' ||
      !PUSH_HOSTS.has(url.hostname)
    )
      return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function pushSaveAction(
  changed: boolean,
  hasPush: boolean,
  expireAtMs: number | null,
  nowMs: number
): 'keep' | 'write' | 'delete' {
  if (!hasPush) return changed ? 'delete' : 'keep';
  const stale =
    expireAtMs === null ||
    expireAtMs - nowMs < PUSH_RETENTION_MS - PUSH_REFRESH_AFTER_MS;
  return changed || stale ? 'write' : 'keep';
}

export interface FocusPushDeps {
  now: () => number;
  vapidKey: () => Promise<VapidKey | null>;
  fetch: typeof fetch;
}

export interface FocusWakeResult {
  sent: number;
  dropped: number;
  failed: number;
}

async function eachLimited<T>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<void>
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await run(items[next++]);
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker)
  );
}

export async function wakeFocusStudents(
  db: Firestore,
  studentUids: readonly string[],
  deps: FocusPushDeps
): Promise<FocusWakeResult> {
  const result: FocusWakeResult = { sent: 0, dropped: 0, failed: 0 };
  const uids = [...new Set(studentUids)];
  if (uids.length === 0) return result;
  const deadline = AbortSignal.timeout(WAKE_DEADLINE_MS);
  const expired = new Promise<'expired'>((resolve) =>
    deadline.addEventListener('abort', () => resolve('expired'), {
      once: true,
    })
  );
  const work = sendWakes(db, uids, deps, result, deadline);
  if ((await Promise.race([work, expired])) === 'expired') {
    result.failed += 1;
    console.log('[focusPush] wake hit its deadline');
  }
  if (result.failed || result.dropped) console.log('[focusPush]', result);
  return result;
}

async function sendWakes(
  db: Firestore,
  uids: readonly string[],
  deps: FocusPushDeps,
  result: FocusWakeResult,
  deadline: AbortSignal
): Promise<void> {
  try {
    const key = await deps.vapidKey();
    if (!key) return;
    const col = db.collection(FOCUS_PUSH_COLLECTION);
    const subs: {
      ref: admin.firestore.DocumentReference;
      endpoint: string;
      audience: string;
      hadAuthFail: boolean;
    }[] = [];
    for (let i = 0; i < uids.length; i += GET_ALL_CHUNK) {
      const refs = uids.slice(i, i + GET_ALL_CHUNK).map((u) => col.doc(u));
      for (const snap of await db.getAll(...refs)) {
        const endpoint: unknown = snap.data()?.endpoint;
        const audience = pushAudience(endpoint);
        if (audience)
          subs.push({
            ref: snap.ref,
            endpoint: endpoint as string,
            audience,
            hadAuthFail: !!snap.data()?.authFail,
          });
      }
    }
    const jwts = new Map<string, string>();
    const now = deps.now();
    await eachLimited(subs, SEND_CONCURRENCY, async (sub) => {
      if (deadline.aborted) return;
      let jwt = jwts.get(sub.audience);
      if (!jwt) {
        jwt = cachedJwt(key, sub.audience, now);
        jwts.set(sub.audience, jwt);
      }
      try {
        const res = await deps.fetch(sub.endpoint, {
          method: 'POST',
          headers: {
            TTL: String(PUSH_TTL_SECONDS),
            Urgency: 'high',
            Authorization: `vapid t=${jwt}, k=${key.publicKey}`,
          },
          redirect: 'error',
          signal: AbortSignal.any([
            deadline,
            AbortSignal.timeout(SEND_TIMEOUT_MS),
          ]),
        });
        if (res.ok) {
          result.sent += 1;
          if (sub.hadAuthFail) await clearAuthFail(db, sub.ref, sub.endpoint);
        } else if (res.status === 404 || res.status === 410) {
          result.dropped += 1;
          await dropIfUnchanged(db, sub.ref, sub.endpoint);
        } else {
          result.failed += 1;
          if (res.status === 400 || res.status === 403)
            await noteAuthFail(db, sub.ref, sub.endpoint, now);
        }
      } catch {
        result.failed += 1;
      }
    });
  } catch (err) {
    console.error('[focusPush] wake failed', (err as Error)?.name ?? 'Error');
    result.failed += 1;
  }
}

async function dropIfUnchanged(
  db: Firestore,
  ref: admin.firestore.DocumentReference,
  endpoint: string
): Promise<void> {
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists && snap.data()?.endpoint === endpoint) tx.delete(ref);
  });
}

export async function noteAuthFail(
  db: Firestore,
  ref: admin.firestore.DocumentReference,
  endpoint: string,
  nowMs: number
): Promise<void> {
  const day = Math.floor(nowMs / DAY_MS);
  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.data()?.endpoint !== endpoint) return;
      const prev = snap.data()?.authFail as
        { days?: number; lastDay?: number } | null | undefined;
      if (prev?.lastDay === day) return;
      const days = (prev?.days ?? 0) + 1;
      if (days >= AUTH_FAIL_DAYS_TO_DROP) tx.delete(ref);
      else tx.update(ref, { authFail: { days, lastDay: day } });
    });
  } catch {
    // A failed count only delays pruning.
  }
}

async function clearAuthFail(
  db: Firestore,
  ref: admin.firestore.DocumentReference,
  endpoint: string
): Promise<void> {
  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists && snap.data()?.endpoint === endpoint)
        tx.update(ref, { authFail: null });
    });
  } catch {
    // The count stays until the next success.
  }
}

const jwtCache = new Map<
  string,
  { jwt: string; at: number; publicKey: string }
>();

function cachedJwt(key: VapidKey, audience: string, now: number): string {
  const hit = jwtCache.get(audience);
  if (hit && hit.publicKey === key.publicKey && now - hit.at < JWT_REUSE_MS)
    return hit.jwt;
  const jwt = vapidJwt(key, audience, now);
  jwtCache.set(audience, { jwt, at: now, publicKey: key.publicKey });
  return jwt;
}

let keyCache: { key: VapidKey | null; at: number } | null = null;
let auth: GoogleAuth | null = null;

export async function loadVapidKeyFromSecretManager(
  now: number
): Promise<VapidKey | null> {
  if (keyCache && now - keyCache.at < KEY_CACHE_MS) return keyCache.key;
  const project = process.env.GCLOUD_PROJECT;
  let key: VapidKey | null = null;
  if (project) {
    auth ??= new GoogleAuth({
      scopes: ['https://www.googleapis.com/auth/cloud-platform'],
    });
    try {
      const client = await auth.getClient();
      const res = await client.request<{ payload?: { data?: string } }>({
        url: `https://secretmanager.googleapis.com/v1/projects/${project}/secrets/${FOCUS_VAPID_SECRET}/versions/latest:access`,
        timeout: SEND_TIMEOUT_MS,
      });
      const data = res.data.payload?.data;
      key = data
        ? parseVapidPrivateKey(Buffer.from(data, 'base64').toString('utf8'))
        : null;
      if (!key) console.error('[focusPush] VAPID secret is not a P-256 key');
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response
        ?.status;
      if (status !== 403 && status !== 404) {
        console.error('[focusPush] VAPID secret read failed', status ?? '');
        const stale = keyCache?.key ?? null;
        keyCache = { key: stale, at: now - KEY_CACHE_MS + KEY_RETRY_MS };
        return stale;
      }
    }
  }
  keyCache = { key, at: now };
  return key;
}

export const liveFocusPushDeps: FocusPushDeps = {
  now: () => Date.now(),
  vapidKey: () => loadVapidKeyFromSecretManager(Date.now()),
  fetch: (...args) => fetch(...args),
};
