// onCall wrappers for Support notes; the logic is in notes.ts and the Drive reads use each writer's stored token.
import { onCall } from 'firebase-functions/v2/https';
import * as admin from '../firebaseAdmin';
import '../functionsInit';
import { ALLOWED_ORIGINS } from '../classlinkShared';
import {
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
} from '../secrets';
import { assertViewAsAllowed } from '../viewAsGuard';
import { CLASS_LIVE_SECRETS, classLive } from './classLive';
import {
  handleDeleteSupportNote,
  handleEditSupportNote,
  handleListSupportNotes,
  handleSaveSupportNote,
  handleSupportNotesLatest,
  handleSupportNotesUnread,
  type NotesDeps,
  type OwnFileCheck,
} from './notes';
import { SUPPORT_NOTE_MAX_TEXT } from './shared.gen';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
// Four bytes a character at most, so no valid note is refused.
const MAX_BYTES = SUPPORT_NOTE_MAX_TEXT * 4;
const META_FIELDS = 'trashed,size,mimeType,ownedByMe,shared';

interface NoteFileMeta {
  trashed?: boolean;
  size?: string;
  mimeType?: string;
  ownedByMe?: boolean;
  shared?: boolean;
}

const driveGet = async (token: string, path: string) => {
  const res = await fetch(`${DRIVE_API}/files/${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
  });
  // A missing file is expected; anything else is worth seeing in the logs.
  if (!res.ok && res.status !== 404)
    console.warn('[supportNotes] Drive read failed', res.status);
  return res;
};

async function fileMeta(
  token: string,
  fileId: string
): Promise<NoteFileMeta | null> {
  const res = await driveGet(
    token,
    `${encodeURIComponent(fileId)}?fields=${META_FIELDS}`
  );
  return res.ok ? ((await res.json()) as NoteFileMeta) : null;
}

const usable = (meta: NoteFileMeta | null): meta is NoteFileMeta =>
  meta !== null &&
  meta.trashed !== true &&
  meta.ownedByMe === true &&
  Number(meta.size ?? 0) <= MAX_BYTES;

/** Null when the writer has no stored Drive access. */
async function writerToken(uid: string): Promise<string | null> {
  const { driveTokenFor } = await import('../mcp/drive');
  return driveTokenFor(uid).catch(() => null);
}

/** Never logs or caches the text. */
async function readNote(
  writerUid: string,
  fileId: string
): Promise<string | null> {
  const token = await writerToken(writerUid);
  if (!token || !usable(await fileMeta(token, fileId))) return null;
  const res = await driveGet(token, `${encodeURIComponent(fileId)}?alt=media`);
  return res.ok ? res.text() : null;
}

async function checkOwnFile(
  uid: string,
  fileId: string
): Promise<OwnFileCheck> {
  const token = await writerToken(uid);
  if (!token) return 'needs-drive';
  const meta = await fileMeta(token, fileId);
  return usable(meta) &&
    meta.shared !== true &&
    (meta.mimeType ?? '').startsWith('text/plain')
    ? 'ok'
    : 'invalid';
}

async function teacherName(uid: string): Promise<string> {
  try {
    const user = await admin.auth().getUser(uid);
    return user.displayName || user.email?.split('@')[0] || '';
  } catch {
    return '';
  }
}

const OPTIONS = {
  memory: '256MiB' as const,
  timeoutSeconds: 120,
  maxInstances: 20,
  cors: ALLOWED_ORIGINS,
  secrets: [
    ...CLASS_LIVE_SECRETS,
    GOOGLE_OAUTH_CLIENT_ID,
    GOOGLE_OAUTH_CLIENT_SECRET,
    GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
  ],
  invoker: 'public' as const,
};

const deps = (
  db: admin.firestore.Firestore,
  over: Partial<NotesDeps> = {}
): NotesDeps => ({
  now: Date.now(),
  isLive: classLive(db),
  teacherName,
  readNote,
  checkOwnFile,
  driveConnected: async (uid) => (await writerToken(uid)) !== null,
  ...over,
});

export const listSupportNotesV1 = onCall(OPTIONS, async (request) => {
  const viewAs = await assertViewAsAllowed(request, { read: true });
  const db = admin.firestore();
  return handleListSupportNotes(
    db,
    request.auth,
    request.data,
    deps(db, { viewAs: viewAs !== null })
  );
});

// A note is shared with other people, so View as needs it unlocked (outward).
export const saveSupportNoteV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { outward: true });
  const db = admin.firestore();
  return handleSaveSupportNote(
    db,
    request.auth,
    request.data,
    deps(db, { isLive: classLive(db, { throwOnOutage: true }) })
  );
});

export const getSupportNotesUnreadV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { read: true });
  const db = admin.firestore();
  return handleSupportNotesUnread(db, request.auth, deps(db));
});

// Changing a shared note reaches other people, so View as needs it unlocked (outward).
export const editSupportNoteV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { outward: true });
  const db = admin.firestore();
  return handleEditSupportNote(
    db,
    request.auth,
    request.data,
    deps(db, { isLive: classLive(db, { throwOnOutage: true }) })
  );
});

export const deleteSupportNoteV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { outward: true });
  const db = admin.firestore();
  return handleDeleteSupportNote(db, request.auth, request.data, deps(db));
});

// Read-only: lists the newest note per student without marking anything opened.
export const getSupportNotesLatestV1 = onCall(OPTIONS, async (request) => {
  const viewAs = await assertViewAsAllowed(request, { read: true });
  const db = admin.firestore();
  return handleSupportNotesLatest(
    db,
    request.auth,
    request.data,
    deps(db, { viewAs: viewAs !== null })
  );
});
