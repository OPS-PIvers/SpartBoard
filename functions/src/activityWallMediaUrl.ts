import { randomUUID } from 'node:crypto';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import { isDistrictStaffEmail } from './districtStaff';
import { memberRole } from './sharedActivityWallEdit';

const MAX_ID_LENGTH = 300;
const MAX_LISTED_SHARES = 3;
const DISTRICT_EMAIL = /^[^@]+@orono\.k12\.mn\.us$/i;
const SAFE_ID = /^[A-Za-z0-9_-]+$/;
const MEDIA_ROOT = 'activity_wall_media';

export interface WallMediaCaller {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  studentRole: boolean;
  anonymous: boolean;
  pinLogin: boolean;
}

export interface WallMediaInput {
  sessionId: string;
  submissionId: string;
}

type Doc = Record<string, unknown>;

export interface WallMediaDeps {
  readDoc: (path: string) => Promise<Doc | null>;
  isStaff: (email: string) => Promise<boolean>;
  downloadUrl: (storagePath: string) => Promise<string>;
}

const isRecord = (value: unknown): value is Doc =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const parseId = (value: unknown, name: string): string => {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAX_ID_LENGTH ||
    !SAFE_ID.test(value)
  )
    throw new HttpsError('invalid-argument', `Invalid ${name}.`);
  return value;
};

export function parseWallMediaInput(raw: unknown): WallMediaInput {
  const data = isRecord(raw) ? raw : {};
  const sessionId = parseId(data.sessionId, 'sessionId');
  if (!sessionId.includes('_'))
    throw new HttpsError('invalid-argument', 'Invalid sessionId.');
  return {
    sessionId,
    submissionId: parseId(data.submissionId, 'submissionId'),
  };
}

export type BoardRole = 'moderator' | 'member' | null;

export function boardShareRole(
  share: Doc | null,
  entry: string,
  uid: string,
  sessionId: string
): BoardRole {
  if (!share) return null;
  const [shareHost] = entry.split('/').slice(1);
  const host = share.originalAuthor;
  if (typeof host !== 'string' || host !== shareHost) return null;
  const role = memberRole(share, uid);
  if (!role) return null;
  const owner = sessionId.split('_')[0];
  const participants = isRecord(share.participants) ? share.participants : {};
  if (!sessionId.startsWith(`${host}_`) && !(owner in participants))
    return null;
  const moderates =
    role === 'host' ||
    (role === 'collaborator' && share.intendedMode !== 'view-only');
  return moderates ? 'moderator' : 'member';
}

async function bestBoardRole(
  deps: WallMediaDeps,
  uid: string,
  sessionId: string
): Promise<BoardRole> {
  const access = await deps.readDoc(
    `activity_wall_sessions/${sessionId}/boardAccess/boards`
  );
  const ids = access?.boardShareIds;
  if (!Array.isArray(ids) || ids.length > MAX_LISTED_SHARES) return null;
  let best: BoardRole = null;
  for (const entry of ids) {
    if (typeof entry !== 'string') continue;
    const shareId = entry.split('/')[0];
    if (!shareId || !SAFE_ID.test(shareId)) continue;
    const share = await deps.readDoc(`shared_boards/${shareId}`);
    const role = boardShareRole(share, entry, uid, sessionId);
    if (role === 'moderator') return role;
    best = role ?? best;
  }
  return best;
}

const uploadPathOf = (
  post: Doc,
  sessionId: string,
  submissionId: string
): string | null => {
  const storagePath = post.storagePath;
  const prefix = `${MEDIA_ROOT}/${sessionId}/${submissionId}/`;
  if (
    typeof storagePath !== 'string' ||
    !storagePath.startsWith(prefix) ||
    storagePath.length === prefix.length ||
    storagePath.slice(prefix.length).includes('/')
  )
    return null;
  return storagePath;
};

export async function handleActivityWallMediaUrl(
  deps: WallMediaDeps,
  caller: WallMediaCaller | null,
  rawInput: unknown
): Promise<{ url: string }> {
  if (!caller) throw new HttpsError('unauthenticated', 'Sign in required.');
  if (caller.anonymous || caller.studentRole || caller.pinLogin)
    throw new HttpsError('permission-denied', 'Teacher sign-in required.');
  if (
    !caller.emailVerified ||
    !DISTRICT_EMAIL.test(caller.email ?? '') ||
    !(await deps.isStaff(caller.email ?? ''))
  )
    throw new HttpsError('permission-denied', 'District account required.');
  const { sessionId, submissionId } = parseWallMediaInput(rawInput);

  const post = await deps.readDoc(
    `activity_wall_sessions/${sessionId}/submissions/${submissionId}`
  );
  const readsWithoutBoard =
    sessionId.startsWith(`${caller.uid}_`) ||
    (post !== null && post.authorUid === caller.uid);
  const role = readsWithoutBoard
    ? 'moderator'
    : await bestBoardRole(deps, caller.uid, sessionId);
  const allowed =
    role === 'moderator' ||
    (role === 'member' && post !== null && post.status === 'approved');
  if (!allowed)
    throw new HttpsError('permission-denied', 'You cannot open this post.');
  const storagePath =
    post === null ? null : uploadPathOf(post, sessionId, submissionId);
  if (storagePath === null)
    throw new HttpsError('not-found', 'This post has no upload.');
  return { url: await deps.downloadUrl(storagePath) };
}

export interface MediaFile {
  exists: () => Promise<[boolean, ...unknown[]]>;
  getMetadata: () => Promise<[{ metadata?: unknown }, ...unknown[]]>;
  setMetadata: (meta: { metadata: Record<string, string> }) => Promise<unknown>;
}

export interface MediaBucket {
  name: string;
  file: (path: string) => MediaFile;
}

export async function storageDownloadUrl(
  bucket: MediaBucket,
  storagePath: string,
  newToken: () => string = randomUUID
): Promise<string> {
  const file = bucket.file(storagePath);
  const [exists] = await file.exists();
  if (!exists) throw new HttpsError('not-found', 'This upload is gone.');
  const [meta] = await file.getMetadata();
  const custom: Doc = isRecord(meta.metadata) ? meta.metadata : {};
  const tokens = custom.firebaseStorageDownloadTokens;
  let token = typeof tokens === 'string' ? (tokens.split(',')[0] ?? '') : '';
  if (!token) {
    token = newToken();
    await file.setMetadata({
      metadata: { firebaseStorageDownloadTokens: token },
    });
  }
  return `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(storagePath)}?alt=media&token=${encodeURIComponent(token)}`;
}

export const activityWallMediaUrlV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const token = request.auth?.token;
    const db = admin.firestore();
    return handleActivityWallMediaUrl(
      {
        readDoc: async (path) => {
          const snap = await db.doc(path).get();
          return snap.exists ? (snap.data() ?? {}) : null;
        },
        isStaff: (email) => isDistrictStaffEmail(db, email),
        downloadUrl: (path) =>
          storageDownloadUrl(admin.storage().bucket(), path),
      },
      request.auth && token
        ? {
            uid: request.auth.uid,
            email: typeof token.email === 'string' ? token.email : null,
            emailVerified: token.email_verified === true,
            studentRole: token.studentRole === true,
            anonymous: token.firebase?.sign_in_provider === 'anonymous',
            pinLogin: token.pinLogin === true,
          }
        : null,
      request.data
    );
  }
);
