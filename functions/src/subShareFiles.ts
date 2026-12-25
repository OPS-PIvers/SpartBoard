import { onCall } from 'firebase-functions/v2/https';
import axios from 'axios';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import {
  shortId,
  denied,
  verifySubCaller,
  verifySubShare,
  type SubShareCaller,
} from './subShareAccess';
import { assertViewAsAllowed } from './viewAsGuard';
import {
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
} from './secrets';

const MAX_ROSTERS = 50;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const DRIVE_TIMEOUT_MS = 10_000;
const DRIVE_FILE_ID = /^[A-Za-z0-9_-]{10,128}$/;
const CACHE_TTL_MS = 60_000;
const MAX_CACHED = 100;
const MAX_CACHE_BYTES = 32 * 1024 * 1024;
const MAX_CACHED_RESULT_BYTES = 4 * 1024 * 1024;

type LoadedFiles = Extract<SubShareFilesResult, { status: 'ok' }>;
export interface SubShareFilesCache {
  entries: Map<string, { at: number; bytes: number; result: LoadedFiles }>;
  bytes: number;
}

export const newSubShareFilesCache = (): SubShareFilesCache => ({
  entries: new Map(),
  bytes: 0,
});

function dropCached(cache: SubShareFilesCache, key: string): void {
  const entry = cache.entries.get(key);
  if (!entry) return;
  cache.bytes -= entry.bytes;
  cache.entries.delete(key);
}

function storeCached(
  cache: SubShareFilesCache,
  key: string,
  at: number,
  result: LoadedFiles
): void {
  dropCached(cache, key);
  const bytes = JSON.stringify(result).length;
  if (bytes > MAX_CACHED_RESULT_BYTES) return;
  for (const oldest of cache.entries.keys()) {
    if (
      cache.entries.size < MAX_CACHED &&
      cache.bytes + bytes <= MAX_CACHE_BYTES
    ) {
      break;
    }
    dropCached(cache, oldest);
  }
  cache.entries.set(key, { at, bytes, result });
  cache.bytes += bytes;
}

const SUB_ROSTER_KEYS = ['version', 'students', 'groups'] as const;

export function subRosterBody(body: unknown): unknown {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return body;
  }
  const envelope = body as Record<string, unknown>;
  return Object.fromEntries(
    SUB_ROSTER_KEYS.flatMap((key) =>
      key in envelope ? [[key, envelope[key]]] : []
    )
  );
}

export interface SubShareFilesDeps {
  now: () => number;
  isStaff: (email: string) => Promise<boolean>;
  getHostToken: (hostUid: string) => Promise<string | null>;
  download: (token: string, fileId: string) => Promise<unknown>;
  cache: SubShareFilesCache;
}

export type SubShareFilesResult =
  | { status: 'needs-host' }
  | {
      status: 'ok';
      rosters: Array<{ id: string; body: unknown }>;
      names: unknown;
      missing: number;
    };

export async function handleLoadSubShareFiles(
  db: admin.firestore.Firestore,
  caller: SubShareCaller | null,
  data: unknown,
  deps: SubShareFilesDeps
): Promise<SubShareFilesResult> {
  const { caller: sub, email } = verifySubCaller(caller ?? null);
  const shareId = shortId((data as { shareId?: unknown })?.shareId, 'shareId');
  if (!(await deps.isStaff(email))) denied('This is for staff accounts.');
  const { share, hostUid } = await verifySubShare(
    db,
    shareId,
    { email, uid: sub.uid },
    deps.now()
  );

  const listed: unknown[] = Array.isArray(share.sharedRosters)
    ? share.sharedRosters
    : [];
  const rosters = listed
    .flatMap((r) => {
      const entry = r as { id?: unknown; driveFileId?: unknown } | null;
      return typeof entry?.id === 'string' &&
        typeof entry.driveFileId === 'string' &&
        DRIVE_FILE_ID.test(entry.driveFileId)
        ? [{ id: entry.id, driveFileId: entry.driveFileId }]
        : [];
    })
    .slice(0, MAX_ROSTERS);
  const namesFileId =
    typeof share.namesFileId === 'string' &&
    DRIVE_FILE_ID.test(share.namesFileId)
      ? share.namesFileId
      : null;
  if (rosters.length === 0 && !namesFileId) {
    return { status: 'ok', rosters: [], names: null, missing: 0 };
  }

  const cacheKey = JSON.stringify([shareId, hostUid, namesFileId, rosters]);
  const cached = deps.cache.entries.get(cacheKey);
  if (cached && deps.now() - cached.at < CACHE_TTL_MS) return cached.result;
  dropCached(deps.cache, cacheKey);

  const token = await deps.getHostToken(hostUid);
  if (!token) return { status: 'needs-host' };

  const [bodies, names] = await Promise.all([
    Promise.all(rosters.map((r) => deps.download(token, r.driveFileId))),
    namesFileId ? deps.download(token, namesFileId) : Promise.resolve(null),
  ]);
  const loaded = rosters.flatMap((r, i) =>
    bodies[i] == null ? [] : [{ id: r.id, body: subRosterBody(bodies[i]) }]
  );
  const missing =
    rosters.length - loaded.length + (namesFileId && names == null ? 1 : 0);
  const result: LoadedFiles = {
    status: 'ok',
    rosters: loaded,
    names: names ?? null,
    missing,
  };
  if (missing === 0) storeCached(deps.cache, cacheKey, deps.now(), result);
  return result;
}

const liveCache = newSubShareFilesCache();

const liveDeps = (db: admin.firestore.Firestore): SubShareFilesDeps => ({
  now: () => Date.now(),
  cache: liveCache,
  isStaff: async (email) => {
    const { isDistrictStaffEmail } = await import('./districtStaff');
    return isDistrictStaffEmail(db, email);
  },
  getHostToken: async (hostUid) => {
    const { DRIVE_FILE_SCOPE, refreshGoogleAccessTokenForUid } =
      await import('./googleOAuth');
    const { isNeedsConsentError } = await import('./needsConsent');
    try {
      const { accessToken } = await refreshGoogleAccessTokenForUid(hostUid, {
        scope: DRIVE_FILE_SCOPE,
        keepStoredOnFailure: true,
      });
      return accessToken;
    } catch (err) {
      if (isNeedsConsentError(err)) return null;
      throw err;
    }
  },
  download: async (token, fileId) => {
    try {
      const res = await axios.get<unknown>(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          params: { alt: 'media', supportsAllDrives: true },
          responseType: 'json',
          timeout: DRIVE_TIMEOUT_MS,
          maxContentLength: MAX_FILE_BYTES,
        }
      );
      return typeof res.data === 'object' ? res.data : null;
    } catch (err) {
      console.warn(
        '[loadSubShareFilesV1] file unreadable',
        axios.isAxiosError(err) ? err.response?.status : String(err)
      );
      return null;
    }
  },
});

export const loadSubShareFilesV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 60,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
    secrets: [
      GOOGLE_OAUTH_CLIENT_ID,
      GOOGLE_OAUTH_CLIENT_SECRET,
      GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
    ],
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const db = admin.firestore();
    return handleLoadSubShareFiles(
      db,
      request.auth
        ? {
            uid: request.auth.uid,
            email: request.auth.token.email ?? null,
            emailVerified: request.auth.token.email_verified === true,
            anonymous:
              request.auth.token.firebase?.sign_in_provider === 'anonymous',
            studentRole: request.auth.token.studentRole === true,
          }
        : null,
      request.data,
      liveDeps(db)
    );
  }
);
