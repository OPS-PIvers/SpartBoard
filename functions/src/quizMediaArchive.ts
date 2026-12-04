/**
 * `archiveQuizMediaArtifact` — transcodes one committed student audio take from
 * the Firebase Storage transit buffer to M4A/AAC and archives it into the
 * assigning teacher's own Google Drive, then deletes the Storage object.
 *
 * Firebase Storage is never the durable home for quiz media: Drive is. A failed
 * archive leaves `artifactArchive[id].archiveStatus` at `'failed'` (and
 * `hasStuckArchive: true` on the response) so the client retry and the hourly
 * `sweepStuckQuizArchives` sweep can pick it up, and so the student still sees
 * the question as not yet submitted.
 *
 * Modeled on the deleted `archiveActivityWallPhoto` callable for the Drive
 * folder/upload mechanics, with one deliberate difference: this callable mints
 * its own access token via `refreshGoogleAccessTokenForUid(teacherUid)` instead
 * of taking a client-supplied one, because archival must work with no teacher
 * present. `makeDriveFilePublic` is never called — playback is gated through a
 * callable (Brief 3.6), not a public link.
 */
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import * as admin from './firebaseAdmin';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import ffmpegStatic from 'ffmpeg-static';
import ffmpeg from 'fluent-ffmpeg';
import {
  deriveTeacherTier,
  isBetaTeacher,
  isGlobalFeatureGranted,
  loadTeacherBuildings,
  meetsMinTierServer,
  permissionAudienceAllows,
} from './featureGrant';
import { isNeedsConsentError } from './needsConsent';
import { ALLOWED_ORIGINS } from './classlinkShared';
import {
  DRIVE_FILE_SCOPE,
  refreshGoogleAccessTokenForUid,
} from './googleOAuth';
import { defaultDriveUploader } from './driveUpload';
import {
  PAPER_PAGE_PREFIX,
  PAPER_PAGE_SCANS,
  PAPER_PRIVATE_SUBCOLLECTION,
  PAPER_WRITTEN_CROP_PREFIX,
  paperCropStoragePath,
  paperPageStoragePath,
  serverSeat,
} from './paperWrittenTypes';
import {
  loadTargetDirectory,
  uidForRef,
  type StudentTargetRef,
} from './studentAssignmentTargets';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
  STUDENT_PSEUDONYM_HMAC_SECRET,
  GOOGLE_OAUTH_CLIENT_ID,
} from './secrets';
import './functionsInit';
import { withQuizSessionContent } from './quizSessionContent';
import { assertViewAsAllowed } from './viewAsGuard';
import { canonicalizeBuildingIdsServer } from './buildingIds';
import { safeErr } from './safeLog';
import { isSafeArtifactMapKey } from './pendingTakes';

const GOOGLE_OAUTH_CLIENT_SECRET = defineSecret('GOOGLE_OAUTH_CLIENT_SECRET');
const GOOGLE_OAUTH_REFRESH_TOKEN_KEY = defineSecret(
  'GOOGLE_OAUTH_REFRESH_TOKEN_KEY'
);

/** Just the Google OAuth trio — all a Drive-read entry point needs. */
export const QUIZ_MEDIA_GOOGLE_SECRETS = [
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
];

/** Every secret this module's entry points need, including the sweep's. */
export const QUIZ_MEDIA_ARCHIVE_SECRETS = [
  ...QUIZ_MEDIA_GOOGLE_SECRETS,
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
  STUDENT_PSEUDONYM_HMAC_SECRET,
];

/** Storage transit root. Mirrors the `storage.rules` path this brief specifies. */
export const QUIZ_MEDIA_STORAGE_ROOT = 'quiz_response_media';
/** Matches the 5 MB `storage.rules` cap; a 300 s 32 kbps take is ~1.2 MB. */
export const MAX_QUIZ_MEDIA_BYTES = 5 * 1024 * 1024;
/** Fail-closed `GlobalFeature` id; a missing permission record means denied. */
export const QUIZ_MEDIA_FEATURE_ID = 'quiz-media-response';
export const QUIZ_WHITEBOARD_FEATURE_ID = 'quiz-whiteboard-response';
/** Mirrors the 2 MB cap on `paper_written_crops/` in `storage.rules`. */
export const MAX_HANDWRITING_CROP_BYTES = 2 * 1024 * 1024;
const HANDWRITING_MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/webp': '.webp',
  'image/png': '.png',
};
/** Mirrors the `image/png` cap on `quiz_response_media/` in `storage.rules`. */
export const MAX_WHITEBOARD_PICTURE_BYTES = 10 * 1024 * 1024;
/** Mirrors the `application/json` cap; the client log budget stops at 4 MB. */
export const MAX_WHITEBOARD_LOG_BYTES = 5 * 1024 * 1024;
/** The two files a whiteboard take stores besides its audio. */
export type WhiteboardPart = 'picture' | 'log';
export const WHITEBOARD_PART_FILES: Readonly<
  Record<
    WhiteboardPart,
    { mimeType: string; extension: string; maxBytes: number }
  >
> = {
  picture: {
    mimeType: 'image/png',
    extension: '.png',
    maxBytes: MAX_WHITEBOARD_PICTURE_BYTES,
  },
  log: {
    mimeType: 'application/json',
    extension: '.json',
    maxBytes: MAX_WHITEBOARD_LOG_BYTES,
  },
};

export function isWhiteboardPart(part: unknown): part is WhiteboardPart {
  return part === 'picture' || part === 'log';
}
/** Output bitrate — plenty for a 32 kbps speech source, kept fixed on purpose. */
export const ARCHIVE_AUDIO_BITRATE = '64k';
/**
 * Hours, not days — the owner constraint that supersedes the map's 7-day text.
 * Lives here (not in the sweep) because the archival core's concurrency claim
 * needs the same window to tell a live sibling run from an abandoned one.
 */
export const STUCK_ARCHIVE_AGE_MS = 2 * 60 * 60 * 1000;
/**
 * Failed attempts before archival gives up and settles at `'lost'`. Without a
 * ceiling a permanently unarchivable artifact re-queued a straggler email on
 * every hourly sweep forever (GitHub issue #2735).
 */
export const MAX_ARCHIVE_ATTEMPTS = 5;
/** How long a recording waits in Storage for its teacher to reconnect Drive before it settles at 'lost'. */
export const RECORDING_DRIVE_HOLD_MS = 60 * 24 * 60 * 60 * 1000;
const ABANDONED_ARCHIVE_MESSAGE =
  'Archiving never finished after repeated attempts.';
const QUIZ_DRIVE_FOLDER = 'Quiz Responses';
/** Kept scan pages file one level below the quiz's own folder. */
const KEPT_PAGES_DRIVE_FOLDER = 'Pages';

type Firestore = admin.firestore.Firestore;

export interface ArchiveArtifactRequest {
  sessionId: string;
  responseKey: string;
  questionId: string;
  artifactId: string;
  /** Set by server callers that already know the object; the core refuses any other. */
  expectedStoragePath?: string;
}

interface StoredArtifact {
  id?: unknown;
  kind?: unknown;
  storagePath?: unknown;
  mimeType?: unknown;
  uploadState?: unknown;
  part?: unknown;
}

interface StoredAnswer {
  questionId?: unknown;
  artifacts?: unknown;
  takeIndex?: unknown;
}

/** Name parts resolved server-side; never taken from the request payload. */
export interface StudentNameParts {
  givenName: string;
  familyName: string;
}

export interface ArchiveDeps {
  db: Firestore;
  /** Reads object size + contentType; returns null when the object is gone. */
  statObject: (
    storagePath: string
  ) => Promise<{ size: number; contentType: string } | null>;
  downloadObject: (storagePath: string) => Promise<Buffer>;
  deleteObject: (storagePath: string) => Promise<void>;
  transcodeToM4a: (input: Buffer) => Promise<Buffer>;
  getAccessToken: (teacherUid: string) => Promise<string>;
  uploadToDrive: (
    accessToken: string,
    bytes: Buffer,
    mimeType: string,
    fileName: string,
    folderPath: string
  ) => Promise<{ id: string }>;
  /** Resolves for an already-absent file; used only to undo a lost delete race. */
  deleteDriveFile: (accessToken: string, fileId: string) => Promise<void>;
  resolveStudentName: (
    teacherUid: string,
    studentUid: string
  ) => Promise<StudentNameParts | null>;
  isFeatureGranted: (teacherUid: string) => Promise<boolean>;
  /** Both flags, via `isQuizWhiteboardResponseGranted`; whiteboard files need it. */
  isWhiteboardGranted: (teacherUid: string) => Promise<boolean>;
  now: () => number;
}

// ── Pure helpers (exported for tests) ──────────────────────────────────────

/**
 * `artifacts[]` is student-written and Firestore rules cannot validate array
 * element shape, so every reader re-derives the expected prefix itself. The
 * segment is the response key; `legacyStudentUid` still matches objects
 * uploaded before the path was rekeyed.
 */
export function hasQuizMediaStoragePrefix(
  storagePath: string,
  sessionId: string,
  responseKey: string,
  legacyStudentUid?: string
): boolean {
  if (!sessionId) return false;
  const segments = [responseKey, legacyStudentUid].filter(
    (segment): segment is string =>
      typeof segment === 'string' && segment !== ''
  );
  return segments.some((segment) => {
    const prefix = `${QUIZ_MEDIA_STORAGE_ROOT}/${sessionId}/${segment}/`;
    if (!storagePath.startsWith(prefix)) return false;
    const tail = storagePath.slice(prefix.length);
    return tail.length > 0 && !tail.includes('/') && !tail.includes('..');
  });
}

/** `paper_written_crops/{teacherUid}/{scanId}/{seat}/{questionId}.webp|.png`, owned by this teacher. */
export function hasPaperCropStoragePrefix(
  storagePath: string,
  teacherUid: string,
  questionId: string
): boolean {
  if (!teacherUid || !questionId) return false;
  const parts = storagePath.split('/');
  if (parts.length !== 5) return false;
  const [root, uid, scanId, seat, file] = parts;
  return (
    root === PAPER_WRITTEN_CROP_PREFIX &&
    uid === teacherUid &&
    scanId !== '' &&
    !scanId.startsWith('.') &&
    /^[1-9]\d*$/.test(seat) &&
    Object.values(HANDWRITING_MIME_EXTENSIONS).some(
      (ext) => file === `${questionId}${ext}`
    )
  );
}

/** `paper_pages/{teacherUid}/{scanId}/{seat}/{page}.webp`, owned by this teacher (PNG keeps the name). */
export function hasPaperPageStoragePrefix(
  storagePath: string,
  teacherUid: string
): boolean {
  if (!teacherUid) return false;
  const parts = storagePath.split('/');
  if (parts.length !== 5) return false;
  const [root, uid, scanId, seat, file] = parts;
  return (
    root === PAPER_PAGE_PREFIX &&
    uid === teacherUid &&
    /^[A-Za-z0-9-]{1,64}$/.test(scanId) &&
    /^[1-9]\d*$/.test(seat) &&
    /^[1-9]\d?\.webp$/.test(file)
  );
}

/** `pg_{scanId}_{page}` split into its parts; null for any id the import would not mint. */
export function parsePaperPageArtifactId(
  artifactId: string
): { scanId: string; page: number } | null {
  const m = /^pg_([A-Za-z0-9-]{1,64})_([1-9]\d?)$/.exec(artifactId);
  return m ? { scanId: m[1], page: Number(m[2]) } : null;
}

/** The kept page with this id in the response's server-written `paperPages`. */
export function findPaperPageArtifact(
  response: Record<string, unknown> | undefined,
  artifactId: string
): StoredArtifact | null {
  const pages = Array.isArray(response?.paperPages)
    ? (response.paperPages as StoredArtifact[])
    : [];
  return (
    pages.find((a) => a?.id === artifactId && a.kind === 'paper-page') ?? null
  );
}

/** True when the import recorded this kept page on this response, per the server-only scan lookup. */
export async function isOwnPaperPagePath(
  db: Firestore,
  input: {
    teacherUid: string;
    sessionId: string;
    responseKey: string;
    artifactId: string;
    storagePath: string;
  }
): Promise<boolean> {
  const parsed = parsePaperPageArtifactId(input.artifactId);
  if (
    !parsed ||
    !hasPaperPageStoragePrefix(input.storagePath, input.teacherUid)
  )
    return false;
  const snap = await db
    .collection('users')
    .doc(input.teacherUid)
    .collection(PAPER_PAGE_SCANS)
    .doc(parsed.scanId)
    .get();
  return paperPageInScanSeats(snap.data()?.seats, input, parsed);
}

/** The pure check behind `isOwnPaperPagePath`, for callers that cache the scan record. */
export function paperPageInScanSeats(
  seats: unknown,
  input: {
    teacherUid: string;
    sessionId: string;
    responseKey: string;
    storagePath: string;
  },
  parsed: { scanId: string; page: number }
): boolean {
  if (typeof seats !== 'object' || seats === null) return false;
  return Object.entries(seats as Record<string, unknown>).some(
    ([seatText, target]) => {
      const t = target as { sessionId?: unknown; responseKey?: unknown } | null;
      return (
        /^[1-9]\d*$/.test(seatText) &&
        t?.sessionId === input.sessionId &&
        t.responseKey === input.responseKey &&
        paperPageStoragePath(
          input.teacherUid,
          parsed.scanId,
          Number(seatText),
          parsed.page
        ) === input.storagePath
      );
    }
  );
}

/** Artifact kinds that live in Storage in transit and archive to Drive. */
export type ArchivableKind =
  'audio' | 'handwriting' | 'whiteboard' | 'paper-page';

export function isArchivableKind(kind: unknown): kind is ArchivableKind {
  return (
    kind === 'audio' ||
    kind === 'handwriting' ||
    kind === 'whiteboard' ||
    kind === 'paper-page'
  );
}

/** Teacher-uploaded paper scan images: owned by the session teacher, never flag-gated past import. */
const isPaperImageKind = (kind: unknown): boolean =>
  kind === 'handwriting' || kind === 'paper-page';

/** Kind-aware transit-path check shared by the archive, cleanup and delete paths. */
export function isArtifactStoragePathValid(input: {
  kind: unknown;
  storagePath: string;
  sessionId: string;
  responseKey: string;
  studentUid?: string;
  teacherUid: string;
  questionId: string;
}): boolean {
  if (input.kind === 'handwriting') {
    return hasPaperCropStoragePrefix(
      input.storagePath,
      input.teacherUid,
      input.questionId
    );
  }
  if (input.kind === 'paper-page') {
    return hasPaperPageStoragePrefix(input.storagePath, input.teacherUid);
  }
  return hasQuizMediaStoragePrefix(
    input.storagePath,
    input.sessionId,
    input.responseKey,
    input.studentUid
  );
}

/** Committed takes (answer entries) for a question, excluding the take that holds this artifact. */
export function countCommittedTakes(
  answers: readonly StoredAnswer[],
  questionId: string,
  excludeArtifactId: string
): number {
  let count = 0;
  for (const answer of answers) {
    if (answer?.questionId !== questionId) continue;
    const artifacts = Array.isArray(answer.artifacts)
      ? (answer.artifacts as StoredArtifact[])
      : [];
    if (artifacts.some((a) => a?.id === excludeArtifactId)) continue;
    if (artifacts.some((a) => a?.uploadState !== 'failed')) count++;
  }
  return count;
}

/** `null`/absent `takeLimit` is unlimited — the shipped default. */
export function exceedsTakeLimit(
  existingTakes: number,
  takeLimit: number | null | undefined
): boolean {
  if (typeof takeLimit !== 'number' || !Number.isFinite(takeLimit))
    return false;
  return existingTakes + 1 > takeLimit;
}

const FORBIDDEN_DRIVE_NAME_CHARS = new Set([
  '\\',
  '/',
  ':',
  '*',
  '?',
  '"',
  '<',
  '>',
  '|',
]);

/** Drive names must not carry path separators or leading dots. */
export function sanitizeDriveNameSegment(raw: string): string {
  const cleaned = Array.from(raw)
    .filter(
      (ch) => ch.charCodeAt(0) >= 0x20 && !FORBIDDEN_DRIVE_NAME_CHARS.has(ch)
    )
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');
  return cleaned.slice(0, 60);
}

/** `{LastName}_{FirstName}`, else the sanitized fallback label; shared by every archive file name. */
function archivePersonLabel(
  name: StudentNameParts | null,
  fallbackLabel: string
): string {
  const family = sanitizeDriveNameSegment(name?.familyName ?? '');
  const given = sanitizeDriveNameSegment(name?.givenName ?? '');
  return family || given
    ? [family, given].filter(Boolean).join('_').replace(/ /g, '')
    : sanitizeDriveNameSegment(fallbackLabel) || 'Student';
}

/**
 * `{LastName}_{FirstName}__Q{n}_take{k}.m4a`. The real name only exists once
 * the file crosses into Drive; Firebase transit stays pseudonymous.
 */
export function buildArchiveFileName(
  name: StudentNameParts | null,
  fallbackLabel: string,
  questionLabel: string,
  extension = '.m4a',
  takeNumber: number | null = null
): string {
  const take = takeNumber === null ? '' : `_take${takeNumber}`;
  return `${archivePersonLabel(name, fallbackLabel)}__${questionLabel}${take}${extension}`;
}

/** `{LastName}_{FirstName}_p{page}.webp` for a kept scan page. */
export function buildPaperPageFileName(
  name: StudentNameParts | null,
  fallbackLabel: string,
  page: number,
  extension: string
): string {
  return `${archivePersonLabel(name, fallbackLabel)}_p${page}${extension}`;
}

const MAX_TAKE_NUMBER = 9999;

/** The take's 1-based number: its stored `takeIndex`, else its position among the question's entries. */
export function takeNumberFor(
  answers: readonly StoredAnswer[],
  questionId: string,
  artifactId: string
): number {
  let position = 0;
  for (const answer of answers) {
    if (answer?.questionId !== questionId) continue;
    position++;
    const list = Array.isArray(answer.artifacts)
      ? (answer.artifacts as StoredArtifact[])
      : [];
    if (!list.some((a) => a?.id === artifactId)) continue;
    const stored = answer.takeIndex;
    return typeof stored === 'number' &&
      Number.isInteger(stored) &&
      stored >= 1 &&
      stored <= MAX_TAKE_NUMBER
      ? stored
      : position;
  }
  return 1;
}

/** 1-based position in `publicQuestions`, or the sanitized id when unknown. */
export function questionLabelFor(
  publicQuestions: readonly { id?: unknown }[] | undefined,
  questionId: string
): string {
  const index = (publicQuestions ?? []).findIndex((q) => q?.id === questionId);
  if (index >= 0) return `Q${index + 1}`;
  return `Q${sanitizeDriveNameSegment(questionId) || 'unknown'}`;
}

/** This response's own crop for a question, rebuilt from server-only fields; null when it has none. */
export async function ownPaperCropPath(
  responseRef: admin.firestore.DocumentReference,
  response: Record<string, unknown>,
  teacherUid: string,
  questionId: string
): Promise<string | null> {
  if (!teacherUid || !questionId || questionId.includes('/')) return null;
  const privateSnap = await responseRef
    .collection(PAPER_PRIVATE_SUBCOLLECTION)
    .doc(questionId)
    .get();
  const scanId: unknown = privateSnap.data()?.scanId;
  const privateSeat: unknown = privateSnap.data()?.seat;
  // The import's own seat for this scan; a later re-import can move `paperSeat`.
  const seat = serverSeat(
    privateSeat,
    response.paperSeat,
    response.paperWrittenSeat
  );
  if (
    typeof seat !== 'number' ||
    !Number.isInteger(seat) ||
    seat < 1 ||
    typeof scanId !== 'string' ||
    !scanId ||
    scanId.includes('/') ||
    scanId.startsWith('.')
  ) {
    return null;
  }
  return paperCropStoragePath(teacherUid, scanId, seat, questionId);
}

/** `isArtifactStoragePathValid`, and a crop or kept page must be this response's own seat and scan. */
export async function isArtifactStoragePathOwned(
  input: Parameters<typeof isArtifactStoragePathValid>[0] & {
    responseRef: admin.firestore.DocumentReference;
    response: Record<string, unknown>;
    /** Kept pages only: proven through the scan lookup, so both are required. */
    artifactId?: string;
    db?: Firestore;
  }
): Promise<boolean> {
  if (!isArtifactStoragePathValid(input)) return false;
  if (input.kind === 'paper-page') {
    return (
      !!input.db &&
      !!input.artifactId &&
      isOwnPaperPagePath(input.db, {
        teacherUid: input.teacherUid,
        sessionId: input.sessionId,
        responseKey: input.responseKey,
        artifactId: input.artifactId,
        storagePath: input.storagePath,
      })
    );
  }
  if (input.kind !== 'handwriting') return true;
  const own = await ownPaperCropPath(
    input.responseRef,
    input.response,
    input.teacherUid,
    input.questionId
  );
  return own !== null && input.storagePath === own;
}

/** True when any entry in the merged map still needs the sweep's attention. Terminal `'lost'` never does. */
export function computeHasStuckArchive(
  archive:
    | Record<
        string,
        {
          archiveStatus?: unknown;
          storageCleanupPending?: unknown;
          orphanedDriveFileId?: unknown;
        }
      >
    | undefined
): boolean {
  return Object.values(archive ?? {}).some(
    (entry) =>
      entry?.archiveStatus === 'syncing' ||
      entry?.archiveStatus === 'failed' ||
      entry?.archiveStatus === 'deleting' ||
      entry?.storageCleanupPending === true ||
      typeof entry?.orphanedDriveFileId === 'string'
  );
}

/** The one artifact this request addresses, or null when the id is unknown. */
export function findStoredArtifact(
  answers: readonly StoredAnswer[],
  questionId: string,
  artifactId: string
): StoredArtifact | null {
  for (const answer of answers) {
    if (answer?.questionId !== questionId) continue;
    const list = Array.isArray(answer.artifacts)
      ? (answer.artifacts as StoredArtifact[])
      : [];
    const match = list.find((a) => a?.id === artifactId);
    if (match) return match;
  }
  return null;
}

/** `classlink:{sourcedId}` / `test:{email}` — the inverse of `refKey()`. */
export function parseRefKey(key: string): StudentTargetRef | null {
  if (key.startsWith('classlink:')) {
    const sourcedId = key.slice('classlink:'.length);
    return sourcedId ? { kind: 'classlink', sourcedId } : null;
  }
  if (key.startsWith('test:')) {
    const email = key.slice('test:'.length);
    return email ? { kind: 'test', email } : null;
  }
  return null;
}

// ── Default dependency implementations ─────────────────────────────────────

/** Compliance delete of an id read from a response doc: refuses any file outside the quiz archive folder. */
export const deleteQuizArchiveDriveFile = (
  accessToken: string,
  fileId: string
): Promise<void> =>
  defaultDriveUploader.deleteFileInAppFolder(
    accessToken,
    fileId,
    QUIZ_DRIVE_FOLDER,
    // `{quiz}/Pages/` holds kept scan pages, one level below the quiz folder.
    3
  );

// Twice the longest recording a question allows (AUDIO_LIMIT_SECONDS_MAX, 300 s), so real takes never hit it.
export const MAX_TRANSCODE_AUDIO_SECONDS = 600;
// 64 kbps for the ceiling is about 4.8 MB; the cap only stops a runaway encode.
const MAX_TRANSCODE_OUTPUT_BYTES = 8 * 1024 * 1024;
// Well inside the 120 s callable and the sweep's per-run budget.
export const TRANSCODE_WALL_CLOCK_MS = 60_000;

/** A take that decodes past MAX_TRANSCODE_AUDIO_SECONDS; no retry can archive it. */
export class AudioTooLongError extends Error {}

/** Seconds in the last `time=HH:MM:SS.xx` ffmpeg printed, or 0. */
export function lastTranscodedSeconds(stderr: string): number {
  const marks = [...stderr.matchAll(/time=(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/g)];
  const last = marks[marks.length - 1];
  return last ? +last[1] * 3600 + +last[2] * 60 + +last[3] : 0;
}

/** webm never survives to Drive; AAC in an M4A container always previews. */
export async function transcodeBufferToM4a(
  input: Buffer,
  wallClockMs = TRANSCODE_WALL_CLOCK_MS
): Promise<Buffer> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'quizmedia-'));
  const inputPath = path.join(dir, 'in.bin');
  const outputPath = path.join(dir, 'out.m4a');
  try {
    await fs.writeFile(inputPath, input);
    // The runtime image has no ffmpeg on PATH, so falling through is a silent hang.
    if (!ffmpegStatic) {
      throw new Error('ffmpeg-static binary missing from the deployed package');
    }
    ffmpeg.setFfmpegPath(ffmpegStatic);
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const settle = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) reject(err);
        else resolve();
      };
      const command = ffmpeg(inputPath)
        .noVideo()
        .audioCodec('aac')
        .audioBitrate(ARCHIVE_AUDIO_BITRATE)
        .format('mp4')
        .outputOptions(
          '-movflags',
          '+faststart',
          '-t',
          String(MAX_TRANSCODE_AUDIO_SECONDS + 1),
          '-fs',
          String(MAX_TRANSCODE_OUTPUT_BYTES)
        )
        .on('error', (err: Error) => settle(err))
        .on('end', (_stdout: string | null, stderr: string | null) =>
          settle(
            lastTranscodedSeconds(stderr ?? '') > MAX_TRANSCODE_AUDIO_SECONDS
              ? new AudioTooLongError(
                  'Recording is longer than any take allows.'
                )
              : undefined
          )
        );
      const timer = setTimeout(() => {
        settle(new Error('Audio transcode timed out.'));
        command.kill('SIGKILL');
      }, wallClockMs);
      command.save(outputPath);
    });
    return await fs.readFile(outputPath);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export {
  canonicalizeBuildingIdsServer,
  isNeedsConsentError,
  deriveTeacherTier,
  isBetaTeacher,
  isGlobalFeatureGranted,
  loadTeacherBuildings,
  meetsMinTierServer,
  permissionAudienceAllows,
};

/**
 * Fail-closed gate, mirroring `resolvePermissionAccess` in
 * `context/AuthContext.tsx`: enabled → admin bypass → access level → `minTier`
 * → `buildings`. Unlike the generic `canAccessFeature` default, a missing
 * `global_permissions/quiz-media-response` record denies access. The subject is
 * always the session teacher, since the gate asks whether this teacher's org
 * turned the feature on.
 */
export async function isQuizMediaResponseGranted(
  db: Firestore,
  teacherEmail: string | null,
  teacherUid: string
): Promise<boolean> {
  return isGlobalFeatureGranted(
    db,
    QUIZ_MEDIA_FEATURE_ID,
    teacherEmail,
    teacherUid
  );
}

/** Whiteboard takes need both flags (QUIZ_WHITEBOARD_RESPONSE D22); both fail closed. */
export async function isQuizWhiteboardResponseGranted(
  db: Firestore,
  teacherEmail: string | null,
  teacherUid: string
): Promise<boolean> {
  if (!(await isQuizMediaResponseGranted(db, teacherEmail, teacherUid))) {
    return false;
  }
  return isGlobalFeatureGranted(
    db,
    QUIZ_WHITEBOARD_FEATURE_ID,
    teacherEmail,
    teacherUid
  );
}

/**
 * Real name for the Drive filename, resolved through the same authorization
 * `setAssignmentTargetsV1` uses — a teacher can never name-resolve a student
 * they cannot target. Returns null for anonymous PIN joiners, whose names live
 * only in the teacher's Drive roster.
 */
export async function resolveStudentRealName(
  db: Firestore,
  teacherUid: string,
  studentUid: string
): Promise<StudentNameParts | null> {
  const hmacSecret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
  if (!hmacSecret) return null;
  let teacherEmail: string;
  try {
    teacherEmail = (await admin.auth().getUser(teacherUid)).email ?? '';
  } catch {
    return null;
  }
  if (!teacherEmail) return null;
  const { namesByRefKey } = await loadTargetDirectory(
    db,
    teacherUid,
    teacherEmail,
    {
      classlinkClientId: CLASSLINK_CLIENT_ID.value(),
      classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
      tenantUrl: CLASSLINK_TENANT_URL.value(),
    },
    () => {
      throw new Error('Roster service unavailable.');
    }
  );
  for (const [key, name] of namesByRefKey) {
    const ref = parseRefKey(key);
    if (!ref) continue;
    if (uidForRef(ref, hmacSecret) === studentUid) return name;
  }
  return null;
}

/** Minted token -> teacher uid, so parallel archives for one teacher share folder lookups. */
const tokenOwners = new Map<string, string>();
const MAX_TOKEN_OWNERS = 500;

function rememberTokenOwner(accessToken: string, teacherUid: string): void {
  if (tokenOwners.size >= MAX_TOKEN_OWNERS) {
    const oldest = tokenOwners.keys().next().value;
    if (oldest !== undefined) tokenOwners.delete(oldest);
  }
  tokenOwners.set(accessToken, teacherUid);
}

export function buildDefaultArchiveDeps(): ArchiveDeps {
  const db = admin.firestore();
  const bucket = () => admin.storage().bucket();
  return {
    db,
    statObject: async (storagePath) => {
      const file = bucket().file(storagePath);
      const [exists] = await file.exists();
      if (!exists) return null;
      const [metadata] = await file.getMetadata();
      return {
        size: Number(metadata.size),
        contentType: metadata.contentType ?? '',
      };
    },
    downloadObject: async (storagePath) => {
      const [buffer] = await bucket().file(storagePath).download();
      return buffer;
    },
    deleteObject: async (storagePath) => {
      await bucket().file(storagePath).delete({ ignoreNotFound: true });
    },
    transcodeToM4a: transcodeBufferToM4a,
    getAccessToken: async (teacherUid) => {
      const { accessToken } = await refreshGoogleAccessTokenForUid(teacherUid, {
        scope: DRIVE_FILE_SCOPE,
      });
      rememberTokenOwner(accessToken, teacherUid);
      return accessToken;
    },
    uploadToDrive: (accessToken, bytes, mimeType, fileName, folderPath) =>
      defaultDriveUploader.uploadBlob(
        accessToken,
        bytes,
        mimeType,
        fileName,
        folderPath,
        tokenOwners.get(accessToken)
      ),
    deleteDriveFile: deleteQuizArchiveDriveFile,
    resolveStudentName: (teacherUid, studentUid) =>
      resolveStudentRealName(db, teacherUid, studentUid),
    isFeatureGranted: async (teacherUid) => {
      let email: string | null;
      try {
        email = (await admin.auth().getUser(teacherUid)).email ?? null;
      } catch {
        email = null;
      }
      return isQuizMediaResponseGranted(db, email, teacherUid);
    },
    isWhiteboardGranted: async (teacherUid) => {
      let email: string | null;
      try {
        email = (await admin.auth().getUser(teacherUid)).email ?? null;
      } catch {
        email = null;
      }
      return isQuizWhiteboardResponseGranted(db, email, teacherUid);
    },
    now: () => Date.now(),
  };
}

// ── Archive core (shared by the callable and the sweep) ────────────────────

export interface ArchiveResult {
  /** `'syncing'`: a concurrent invocation owns it. `'awaiting-drive'`: a crop held until the teacher connects Drive. */
  archiveStatus: 'archived' | 'syncing' | 'deleted' | 'awaiting-drive';
  driveFileId?: string;
}

/** A compliance delete owns this artifact; no archive write may resurrect it. */
export function isDeleteTombstoned(entry: {
  archiveStatus?: unknown;
}): boolean {
  return (
    entry.archiveStatus === 'deleting' ||
    entry.archiveStatus === 'deleted' ||
    entry.archiveStatus === 'delete-failed'
  );
}

/**
 * Where a failed attempt leaves the entry. 'lost' is terminal: the sweep skips
 * it, computeHasStuckArchive drops it, and the teacher is mailed about it
 * exactly once, on the run that settles it.
 */
export function resolveFailedArchiveStatus(
  attemptCount: number,
  unrecoverable: boolean
): 'failed' | 'lost' {
  if (unrecoverable) return 'lost';
  return attemptCount >= MAX_ARCHIVE_ATTEMPTS ? 'lost' : 'failed';
}

/** True when the attempt failed only because the teacher's Drive is not connected; `firstNotice` marks the first such failure. */
export function noDriveArchiveNotice(
  error: unknown
): { firstNotice: boolean } | null {
  if (!(error instanceof HttpsError)) return null;
  const details = error.details as
    { needsDrive?: unknown; firstNotice?: unknown } | undefined;
  if (details?.needsDrive !== true) return null;
  return { firstNotice: details.firstNotice === true };
}

/** True when the rejected attempt settled the artifact at the terminal 'lost'. */
export function isLostArchiveError(error: unknown): boolean {
  if (!(error instanceof HttpsError)) return false;
  const details = error.details as { artifactLost?: unknown } | undefined;
  return details?.artifactLost === true;
}

/** A refusal no retry can pass: settles a pending entry ('lost', or 'archived' when Drive already holds the copy, leaving the refused Storage object alone). */
async function settleRefusedArchive(
  deps: ArchiveDeps,
  responseRef: admin.firestore.DocumentReference,
  artifactId: string,
  message: string,
  ownsSource: (path: string) => Promise<boolean>
): Promise<'lost' | 'archived' | null> {
  let recordedSource: string | null = null;
  const outcome = await deps.db.runTransaction(async (tx) => {
    const fresh = await tx.get(responseRef);
    const archive = readArchiveMap(fresh.data());
    const previous = archive[artifactId];
    if (!previous || isDeleteTombstoned(previous)) return null;
    if (typeof previous.driveFileId === 'string') {
      if (previous.archiveStatus === 'archived') return null;
      if (typeof previous.sourcePath === 'string')
        recordedSource = previous.sourcePath;
      archive[artifactId] = { ...previous, archiveStatus: 'archived' };
      tx.set(
        responseRef,
        {
          artifactArchive: {
            [artifactId]: {
              archiveStatus: 'archived',
              archivedAt: deps.now(),
              archiveStartedAt: admin.firestore.FieldValue.delete(),
              lastAttemptAt: admin.firestore.FieldValue.delete(),
              archiveError: admin.firestore.FieldValue.delete(),
              awaitingDriveSince: admin.firestore.FieldValue.delete(),
              driveNoticeSent: admin.firestore.FieldValue.delete(),
            },
          },
          hasStuckArchive: computeHasStuckArchive(archive),
        },
        { merge: true }
      );
      return 'archived' as const;
    }
    archive[artifactId] = { ...previous, archiveStatus: 'lost' };
    tx.set(
      responseRef,
      {
        artifactArchive: {
          [artifactId]: {
            archiveStatus: 'lost',
            archiveError: message.slice(0, 180),
            lastAttemptAt: deps.now(),
          },
        },
        hasStuckArchive: computeHasStuckArchive(archive),
      },
      { merge: true }
    );
    return 'lost' as const;
  });
  // `sourcePath` is teacher-writable: only this response's own proven transit object goes.
  if (outcome === 'archived' && recordedSource) {
    try {
      if (
        (await ownsSource(recordedSource)) &&
        (await deps.statObject(recordedSource))
      )
        await deps.deleteObject(recordedSource);
    } catch {
      await markStorageCleanupPending(deps.db, responseRef, artifactId);
    }
  }
  return outcome;
}

/** Rethrow shape: tags a terminal failure so the sweep can mail it just once. */
function toArchiveFailure(error: unknown, lost: boolean): HttpsError {
  const message =
    error instanceof Error ? error.message : 'Drive archive failed';
  if (!lost) {
    return error instanceof HttpsError
      ? error
      : new HttpsError('internal', message);
  }
  const code = error instanceof HttpsError ? error.code : 'internal';
  return new HttpsError(code, message, { artifactLost: true });
}

type ArchiveEntryShape = {
  archiveStatus?: unknown;
  awaitingDriveSince?: unknown;
  driveNoticeSent?: unknown;
  driveFileId?: unknown;
  sourcePath?: unknown;
  archiveStartedAt?: unknown;
  attemptCount?: unknown;
  storageCleanupPending?: unknown;
  orphanedDriveFileId?: unknown;
};

type ArchiveMap = Record<string, ArchiveEntryShape>;

const readArchiveMap = (
  data: Record<string, unknown> | undefined
): ArchiveMap => ({ ...((data?.artifactArchive ?? {}) as ArchiveMap) });

/** A `'syncing'` entry younger than the sweep window still has a live owner. */
function hasLiveOwner(
  entry: ArchiveEntryShape | undefined,
  now: number
): boolean {
  if (entry?.archiveStatus !== 'syncing') return false;
  if (typeof entry.archiveStartedAt !== 'number') return false;
  return now - entry.archiveStartedAt < STUCK_ARCHIVE_AGE_MS;
}

/**
 * One artifact, start to finish. Throws `HttpsError` on every rejection so the
 * student-triggered call surfaces an actionable code; the sweep catches instead
 * of rethrowing.
 */
export async function archiveQuizArtifactCore(
  input: ArchiveArtifactRequest & { callerUid: string | null },
  deps: ArchiveDeps
): Promise<ArchiveResult> {
  const { db } = deps;
  const { sessionId, responseKey, questionId, artifactId, callerUid } = input;

  const sessionRef = db.collection('quiz_sessions').doc(sessionId);
  const sessionSnap = await sessionRef.get();
  if (!sessionSnap.exists) {
    throw new HttpsError('not-found', 'Quiz session not found.');
  }
  const session = await withQuizSessionContent(
    sessionRef,
    sessionSnap.data() ?? {}
  );
  const teacherUid =
    typeof session.teacherUid === 'string' ? session.teacherUid : '';
  if (!teacherUid) {
    throw new HttpsError('failed-precondition', 'Session has no teacher.');
  }

  const responseRef = sessionRef.collection('responses').doc(responseKey);
  const responseSnap = await responseRef.get();
  if (!responseSnap.exists) {
    throw new HttpsError('not-found', 'Quiz response not found.');
  }
  const response = responseSnap.data() ?? {};
  const studentUid =
    typeof response.studentUid === 'string' ? response.studentUid : '';
  if (!studentUid) {
    throw new HttpsError('failed-precondition', 'Response has no studentUid.');
  }
  const denyCaller = (): never => {
    throw new HttpsError(
      'permission-denied',
      'You can only archive your own recordings.'
    );
  };
  if (
    callerUid !== null &&
    callerUid !== studentUid &&
    callerUid !== teacherUid
  ) {
    denyCaller();
  }

  const answers: StoredAnswer[] = Array.isArray(response.answers)
    ? (response.answers as StoredAnswer[])
    : [];
  // A kept page lives only in the server-written `paperPages`, never in student-writable answers.
  const keptPage = parsePaperPageArtifactId(artifactId);
  const artifact = keptPage
    ? findPaperPageArtifact(response, artifactId)
    : findStoredArtifact(answers, questionId, artifactId);
  if (!artifact || (artifact.kind === 'paper-page') !== (keptPage !== null)) {
    const missing = new HttpsError(
      'not-found',
      'Artifact not found on this response.'
    );
    // A rescan dropped this page: its pending entry can never archive, so it settles rather than retrying hourly.
    if (!keptPage) throw missing;
    throw toArchiveFailure(
      missing,
      (await settleRefusedArchive(
        deps,
        responseRef,
        artifactId,
        missing.message,
        (path) =>
          isOwnPaperPagePath(db, {
            teacherUid,
            sessionId,
            responseKey,
            artifactId,
            storagePath: path,
          })
      )) === 'lost'
    );
  }
  const kind = artifact.kind;
  if (!isArchivableKind(kind)) {
    throw new HttpsError(
      'invalid-argument',
      'Only recorded takes and paper scan images are archived.'
    );
  }
  const paperImage = isPaperImageKind(kind);
  // Audio and whiteboard files are the student's own take; paper crops and pages are the teacher's upload.
  const owner = paperImage ? teacherUid : studentUid;
  if (callerUid !== null && callerUid !== owner) denyCaller();
  const whiteboardPart =
    kind === 'whiteboard' && isWhiteboardPart(artifact.part)
      ? WHITEBOARD_PART_FILES[artifact.part]
      : null;
  if (kind === 'whiteboard' && !whiteboardPart) {
    throw new HttpsError(
      'invalid-argument',
      'Whiteboard files must be a picture or a drawing log.'
    );
  }
  // Paper crops and pages are not gated by a feature: nothing past import checks a flag.
  if (!paperImage && !(await deps.isFeatureGranted(teacherUid))) {
    throw new HttpsError(
      'permission-denied',
      'Media responses are not enabled for this account.'
    );
  }
  if (kind === 'whiteboard' && !(await deps.isWhiteboardGranted(teacherUid))) {
    throw new HttpsError(
      'permission-denied',
      'Whiteboard responses are not enabled for this account.'
    );
  }
  const storagePath =
    typeof artifact.storagePath === 'string' ? artifact.storagePath : '';
  if (
    !isArtifactStoragePathValid({
      kind,
      storagePath,
      sessionId,
      responseKey,
      studentUid,
      teacherUid,
      questionId,
    })
  ) {
    throw new HttpsError(
      'permission-denied',
      'Artifact storage path is outside this response.'
    );
  }

  if (kind === 'handwriting') {
    const answer = answers.find((a) => a?.questionId === questionId) as
      { paperScanId?: unknown } | undefined;
    const liveScanId = answer?.paperScanId;
    // A superseded rescan's crop must never archive under the live answer.
    if (
      typeof liveScanId === 'string' &&
      liveScanId !== storagePath.split('/')[2]
    ) {
      throw new HttpsError(
        'failed-precondition',
        'This crop belongs to an older scan of the answer.'
      );
    }
  }
  // Student-written artifacts can name any crop; only this seat's own live one archives.
  if (
    (input.expectedStoragePath !== undefined &&
      storagePath !== input.expectedStoragePath) ||
    (kind === 'handwriting' &&
      storagePath !==
        (await ownPaperCropPath(
          responseRef,
          response,
          teacherUid,
          questionId
        ))) ||
    (kind === 'paper-page' &&
      !(await isOwnPaperPagePath(db, {
        teacherUid,
        sessionId,
        responseKey,
        artifactId,
        storagePath,
      })))
  ) {
    const refused = new HttpsError(
      'permission-denied',
      'Artifact storage path is outside this response.'
    );
    throw toArchiveFailure(
      refused,
      (await settleRefusedArchive(
        deps,
        responseRef,
        artifactId,
        refused.message,
        (path) =>
          isArtifactStoragePathOwned({
            kind,
            storagePath: path,
            sessionId,
            responseKey,
            studentUid,
            teacherUid,
            questionId,
            responseRef,
            response,
            artifactId,
            db,
          })
      )) === 'lost'
    );
  }

  // The Drive copy is the durable one: once an id exists the file is already
  // there, whatever status a later write failure left behind.
  const finalizeArchived = async (
    driveFileId: string
  ): Promise<ArchiveResult> =>
    finalizeArchivedEntry(
      deps,
      responseRef,
      artifactId,
      driveFileId,
      storagePath,
      teacherUid
    );

  const existingEntry = readArchiveMap(response)[artifactId];
  if (isDeleteTombstoned(existingEntry ?? {})) {
    return { archiveStatus: 'deleted' };
  }
  if (typeof existingEntry?.driveFileId === 'string') {
    return finalizeArchived(existingEntry.driveFileId);
  }

  const publicQuestions = Array.isArray(session.publicQuestions)
    ? (session.publicQuestions as Array<{
        id?: unknown;
        recording?: { takeLimit?: number | null };
      }>)
    : [];
  const questionConfig = publicQuestions.find((q) => q?.id === questionId);
  const takeLimit = questionConfig?.recording?.takeLimit ?? null;
  const existingTakes = countCommittedTakes(answers, questionId, artifactId);
  if (!paperImage && exceedsTakeLimit(existingTakes, takeLimit)) {
    throw new HttpsError(
      'resource-exhausted',
      'This question has reached its take limit.'
    );
  }

  // Check-and-set in one transaction: a concurrent invocation for the same
  // artifact must not reach ffmpeg or Drive at all.
  const startedAt = deps.now();
  const claim = await db.runTransaction(async (tx) => {
    const fresh = await tx.get(responseRef);
    const archive = readArchiveMap(fresh.data());
    const entry = archive[artifactId];
    if (isDeleteTombstoned(entry ?? {})) return { kind: 'deleted' as const };
    if (typeof entry?.driveFileId === 'string') {
      return { kind: 'archived' as const, driveFileId: entry.driveFileId };
    }
    if (hasLiveOwner(entry, startedAt)) return { kind: 'inflight' as const };
    // An earlier claim that never wrote its outcome (killed mid-run) counts as an attempt.
    const abandoned =
      entry?.archiveStatus === 'syncing' &&
      typeof entry.archiveStartedAt === 'number';
    const attemptCount =
      (typeof entry?.attemptCount === 'number' ? entry.attemptCount : 0) +
      (abandoned ? 1 : 0);
    const lost = abandoned && attemptCount >= MAX_ARCHIVE_ATTEMPTS;
    archive[artifactId] = {
      ...entry,
      archiveStatus: lost ? 'lost' : 'syncing',
    };
    tx.set(
      responseRef,
      {
        artifactArchive: {
          [artifactId]: lost
            ? {
                archiveStatus: 'lost',
                attemptCount,
                archiveError: ABANDONED_ARCHIVE_MESSAGE,
                lastAttemptAt: startedAt,
              }
            : {
                archiveStatus: 'syncing',
                archiveStartedAt: startedAt,
                archiveError: admin.firestore.FieldValue.delete(),
                ...(abandoned ? { attemptCount } : {}),
              },
        },
        hasStuckArchive: computeHasStuckArchive(archive),
      },
      { merge: true }
    );
    return { kind: lost ? ('lost' as const) : ('claimed' as const) };
  });
  if (claim.kind === 'lost')
    throw toArchiveFailure(
      new HttpsError('deadline-exceeded', ABANDONED_ARCHIVE_MESSAGE),
      true
    );
  if (claim.kind === 'deleted') return { archiveStatus: 'deleted' };
  if (claim.kind === 'archived') return finalizeArchived(claim.driveFileId);
  if (claim.kind === 'inflight') return { archiveStatus: 'syncing' };

  // Stamped the instant Drive accepts the upload, so every later failure path
  // can persist it and the retry never uploads a duplicate.
  let driveFileId: string | null = null;
  // Set when no future attempt could succeed; forces the terminal 'lost'.
  let unrecoverable = false;
  /** Resolves true when this attempt settled the entry at 'lost'. */
  const writeFailure = async (error: unknown): Promise<boolean> => {
    const message =
      error instanceof Error ? error.message : 'Drive archive failed';
    // `archiveStartedAt` survives and `lastAttemptAt` is stamped, so the sweep
    // measures from this attempt rather than retrying on its very next run.
    const outcome = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(responseRef);
      const archive = readArchiveMap(fresh.data());
      const previous = archive[artifactId] ?? {};
      if (isDeleteTombstoned(previous)) {
        return { tombstoned: true, lost: false };
      }
      const attemptCount =
        (typeof previous.attemptCount === 'number'
          ? previous.attemptCount
          : 0) + 1;
      const archiveStatus = resolveFailedArchiveStatus(
        attemptCount,
        unrecoverable
      );
      archive[artifactId] = {
        ...previous,
        archiveStatus,
        attemptCount,
        ...(driveFileId ? { driveFileId, sourcePath: storagePath } : {}),
      };
      tx.set(
        responseRef,
        {
          artifactArchive: {
            [artifactId]: {
              archiveStatus,
              archiveError: message.slice(0, 180),
              lastAttemptAt: deps.now(),
              attemptCount,
              // Drive answered this attempt, so a later lapse starts a fresh hold and notice.
              awaitingDriveSince: admin.firestore.FieldValue.delete(),
              driveNoticeSent: admin.firestore.FieldValue.delete(),
              ...(driveFileId ? { driveFileId, sourcePath: storagePath } : {}),
            },
          },
          hasStuckArchive: computeHasStuckArchive(archive),
        },
        { merge: true }
      );
      return { tombstoned: false, lost: archiveStatus === 'lost' };
    });
    if (outcome.tombstoned && driveFileId) {
      await discardArchivedCopy(
        deps,
        responseRef,
        artifactId,
        teacherUid,
        driveFileId,
        storagePath
      );
    }
    return outcome.lost;
  };

  /** A crop or kept page with no Drive grant is held in Storage, not failed: no attempt is counted. */
  const writeAwaitingDrive = async (): Promise<ArchiveResult> => {
    const tombstoned = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(responseRef);
      const archive = readArchiveMap(fresh.data());
      const previous = archive[artifactId] ?? {};
      if (isDeleteTombstoned(previous)) return true;
      const since =
        typeof previous.awaitingDriveSince === 'number'
          ? previous.awaitingDriveSince
          : deps.now();
      archive[artifactId] = {
        ...previous,
        archiveStatus: 'awaiting-drive',
        awaitingDriveSince: since,
      };
      tx.set(
        responseRef,
        {
          artifactArchive: {
            [artifactId]: {
              archiveStatus: 'awaiting-drive',
              awaitingDriveSince: since,
              archiveStartedAt: admin.firestore.FieldValue.delete(),
              archiveError: admin.firestore.FieldValue.delete(),
            },
          },
          hasStuckArchive: computeHasStuckArchive(archive),
        },
        { merge: true }
      );
      return false;
    });
    return { archiveStatus: tombstoned ? 'deleted' : 'awaiting-drive' };
  };

  /** A recording whose teacher has no Drive grant waits in Storage: no attempt is counted until the hold runs out. */
  const writeNoDrive = async (error: unknown): Promise<ArchiveResult> => {
    const message =
      error instanceof Error ? error.message : 'Google Drive is not connected';
    const outcome = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(responseRef);
      const archive = readArchiveMap(fresh.data());
      const previous = archive[artifactId] ?? {};
      if (isDeleteTombstoned(previous)) return null;
      const now = deps.now();
      const since =
        typeof previous.awaitingDriveSince === 'number'
          ? previous.awaitingDriveSince
          : now;
      // Only the sweep mails the teacher, so only a sweep call spends the one notice.
      const firstNotice =
        callerUid === null && previous.driveNoticeSent !== true;
      const archiveStatus =
        now - since >= RECORDING_DRIVE_HOLD_MS ? 'lost' : 'failed';
      archive[artifactId] = { ...previous, archiveStatus };
      tx.set(
        responseRef,
        {
          artifactArchive: {
            [artifactId]: {
              archiveStatus,
              archiveError: message.slice(0, 180),
              lastAttemptAt: now,
              awaitingDriveSince: since,
              ...(firstNotice ? { driveNoticeSent: true } : {}),
            },
          },
          hasStuckArchive: computeHasStuckArchive(archive),
        },
        { merge: true }
      );
      return { lost: archiveStatus === 'lost', firstNotice };
    });
    const code =
      error instanceof HttpsError ? error.code : 'failed-precondition';
    if (!outcome) return { archiveStatus: 'deleted' };
    if (outcome.lost) throw toArchiveFailure(error, true);
    throw new HttpsError(code, message, {
      needsDrive: true,
      firstNotice: outcome.firstNotice,
    });
  };

  try {
    const stat = await deps.statObject(storagePath);
    if (!stat) {
      // Nothing can rescue a missing transit object, so stop retrying it.
      unrecoverable = true;
      throw new HttpsError(
        'not-found',
        kind === 'audio'
          ? 'Recorded audio is no longer in Storage.'
          : kind === 'whiteboard'
            ? 'The whiteboard file is no longer in Storage.'
            : kind === 'paper-page'
              ? 'The kept page is no longer in Storage.'
              : 'The answer crop is no longer in Storage.'
      );
    }
    // Kept pages share the crops' 2 MB Storage rule.
    const maxBytes = whiteboardPart
      ? whiteboardPart.maxBytes
      : kind === 'audio'
        ? MAX_QUIZ_MEDIA_BYTES
        : MAX_HANDWRITING_CROP_BYTES;
    if (!Number.isFinite(stat.size) || stat.size > maxBytes) {
      throw new HttpsError(
        'invalid-argument',
        kind === 'audio'
          ? Number.isFinite(stat.size)
            ? 'Recording exceeds the 5 MB archive limit.'
            : 'Recording size unknown; cannot safely archive.'
          : kind === 'whiteboard'
            ? 'Whiteboard file size is unknown or over its limit.'
            : kind === 'paper-page'
              ? 'Kept page size is unknown or over the 2 MB limit.'
              : 'Answer crop size is unknown or over the 2 MB limit.'
      );
    }
    // Storage rules already pin the type; this catches a part/type mismatch.
    if (
      whiteboardPart &&
      stat.contentType.split(';')[0].trim().toLowerCase() !==
        whiteboardPart.mimeType
    ) {
      unrecoverable = true;
      throw new HttpsError(
        'invalid-argument',
        'Whiteboard file type does not match its part.'
      );
    }
    if (
      kind === 'audio' &&
      stat.contentType &&
      !stat.contentType.startsWith('audio/')
    ) {
      throw new HttpsError('invalid-argument', 'Uploaded file is not audio.');
    }
    const cropMimeType = paperImage
      ? stat.contentType ||
        (typeof artifact.mimeType === 'string' ? artifact.mimeType : '')
      : '';
    const cropExtension = HANDWRITING_MIME_EXTENSIONS[cropMimeType];
    if (paperImage && !cropExtension) {
      unrecoverable = true;
      throw new HttpsError(
        'invalid-argument',
        kind === 'paper-page'
          ? 'Kept page is not an image.'
          : 'Answer crop is not an image.'
      );
    }

    // Checked before any download, so a teacher without Drive costs one token read.
    const accessToken = await deps.getAccessToken(teacherUid);

    const sourceBytes = await deps.downloadObject(storagePath);
    const archiveBytes =
      kind === 'audio'
        ? await deps.transcodeToM4a(sourceBytes).catch((err: unknown) => {
            if (!(err instanceof AudioTooLongError)) throw err;
            unrecoverable = true;
            throw new HttpsError('invalid-argument', err.message);
          })
        : sourceBytes;

    const name = await deps.resolveStudentName(teacherUid, studentUid);
    const fallbackLabel =
      typeof response.pin === 'string' && response.pin
        ? `Pin${response.pin}`
        : `Student-${studentUid.slice(0, 8)}`;
    const fileName = keptPage
      ? buildPaperPageFileName(
          name,
          fallbackLabel,
          keptPage.page,
          cropExtension
        )
      : buildArchiveFileName(
          name,
          fallbackLabel,
          questionLabelFor(publicQuestions, questionId),
          kind === 'audio'
            ? '.m4a'
            : (whiteboardPart?.extension ?? cropExtension),
          kind === 'handwriting'
            ? null
            : takeNumberFor(answers, questionId, artifactId)
        );
    // A title that sanitizes to empty would land loose in Quiz Responses/, where deletes are refused.
    const quizTitle =
      (typeof session.quizTitle === 'string'
        ? sanitizeDriveNameSegment(session.quizTitle)
        : '') || 'Untitled Quiz';

    const driveFile = await deps.uploadToDrive(
      accessToken,
      archiveBytes,
      kind === 'audio'
        ? 'audio/mp4'
        : (whiteboardPart?.mimeType ?? cropMimeType),
      fileName,
      keptPage
        ? `${QUIZ_DRIVE_FOLDER}/${quizTitle}/${KEPT_PAGES_DRIVE_FOLDER}`
        : `${QUIZ_DRIVE_FOLDER}/${quizTitle}`
    );
    driveFileId = driveFile.id;
  } catch (error: unknown) {
    if (!driveFileId && isNeedsConsentError(error)) {
      if (paperImage) return writeAwaitingDrive();
      return writeNoDrive(error);
    }
    throw toArchiveFailure(error, await writeFailure(error));
  }

  const uploadedId = driveFileId;
  if (!uploadedId) {
    const noIdError = new Error('Drive upload returned no file id.');
    throw toArchiveFailure(noIdError, await writeFailure(noIdError));
  }

  // Separate try: a rejected terminal write must still record the Drive id.
  try {
    return await finalizeArchived(uploadedId);
  } catch (error: unknown) {
    throw toArchiveFailure(error, await writeFailure(error));
  }
}

/**
 * A compliance delete won the race, so the copy just made must not survive.
 * The id is recorded on the tombstone BEFORE the delete is attempted: a
 * swallowed failure here would leave a live student recording that nothing in
 * the system knows about.
 */
async function discardArchivedCopy(
  deps: ArchiveDeps,
  responseRef: admin.firestore.DocumentReference,
  artifactId: string,
  teacherUid: string,
  driveFileId: string,
  storagePath: string
): Promise<void> {
  await writeArchiveResidue(deps.db, responseRef, artifactId, {
    orphanedDriveFileId: driveFileId,
  });
  let driveDeleted = false;
  try {
    await deps.deleteDriveFile(
      await deps.getAccessToken(teacherUid),
      driveFileId
    );
    driveDeleted = true;
  } catch (error) {
    console.error(
      '[quizMediaArchive] orphaned Drive copy after delete race',
      artifactId,
      safeErr(error)
    );
  }
  let storagePending = false;
  if (storagePath) {
    try {
      await deps.deleteObject(storagePath);
    } catch (error) {
      storagePending = true;
      console.error(
        '[quizMediaArchive] orphaned transit object after delete race',
        artifactId,
        safeErr(error)
      );
    }
  }
  await writeArchiveResidue(deps.db, responseRef, artifactId, {
    ...(driveDeleted ? { orphanedDriveFileId: null } : {}),
    ...(storagePending ? { storageCleanupPending: true as const } : {}),
  });
}

/** Bookkeeping the delete side has to finish; written even onto a tombstone. */
async function writeArchiveResidue(
  db: Firestore,
  responseRef: admin.firestore.DocumentReference,
  artifactId: string,
  fields: {
    orphanedDriveFileId?: string | null;
    storageCleanupPending?: true;
  }
): Promise<void> {
  if (Object.keys(fields).length === 0) return;
  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(responseRef);
    const archive = readArchiveMap(fresh.data());
    const entry: ArchiveEntryShape = { ...(archive[artifactId] ?? {}) };
    const patch: Record<string, unknown> = {};
    if (fields.orphanedDriveFileId === null) {
      delete entry.orphanedDriveFileId;
      patch.orphanedDriveFileId = admin.firestore.FieldValue.delete();
    } else if (typeof fields.orphanedDriveFileId === 'string') {
      entry.orphanedDriveFileId = fields.orphanedDriveFileId;
      patch.orphanedDriveFileId = fields.orphanedDriveFileId;
    }
    if (fields.storageCleanupPending) {
      entry.storageCleanupPending = true;
      patch.storageCleanupPending = true;
    }
    archive[artifactId] = entry;
    tx.set(
      responseRef,
      {
        artifactArchive: { [artifactId]: patch },
        hasStuckArchive: computeHasStuckArchive(archive),
      },
      { merge: true }
    );
  });
}

/** Terminal `'archived'` write plus the retryable Storage delete. */
async function finalizeArchivedEntry(
  deps: ArchiveDeps,
  responseRef: admin.firestore.DocumentReference,
  artifactId: string,
  driveFileId: string,
  storagePath: string,
  teacherUid: string
): Promise<ArchiveResult> {
  const { db } = deps;
  const tombstoned = await db.runTransaction(async (tx) => {
    const fresh = await tx.get(responseRef);
    const archive = readArchiveMap(fresh.data());
    if (isDeleteTombstoned(archive[artifactId] ?? {})) return true;
    archive[artifactId] = {
      ...(archive[artifactId] ?? {}),
      archiveStatus: 'archived',
      driveFileId,
    };
    tx.set(
      responseRef,
      {
        artifactArchive: {
          [artifactId]: {
            archiveStatus: 'archived',
            driveFileId,
            sourcePath: storagePath,
            archivedAt: deps.now(),
            archiveStartedAt: admin.firestore.FieldValue.delete(),
            lastAttemptAt: admin.firestore.FieldValue.delete(),
            archiveError: admin.firestore.FieldValue.delete(),
            awaitingDriveSince: admin.firestore.FieldValue.delete(),
            driveNoticeSent: admin.firestore.FieldValue.delete(),
          },
        },
        hasStuckArchive: computeHasStuckArchive(archive),
      },
      { merge: true }
    );
    return false;
  });
  if (tombstoned) {
    await discardArchivedCopy(
      deps,
      responseRef,
      artifactId,
      teacherUid,
      driveFileId,
      storagePath
    );
    return { archiveStatus: 'deleted' };
  }
  try {
    if (await deps.statObject(storagePath)) {
      await deps.deleteObject(storagePath);
    }
  } catch {
    await markStorageCleanupPending(db, responseRef, artifactId);
  }
  return { archiveStatus: 'archived', driveFileId };
}

async function markStorageCleanupPending(
  db: Firestore,
  responseRef: admin.firestore.DocumentReference,
  artifactId: string
): Promise<void> {
  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(responseRef);
    const archive = readArchiveMap(fresh.data());
    if (isDeleteTombstoned(archive[artifactId] ?? {})) return;
    archive[artifactId] = {
      ...(archive[artifactId] ?? {}),
      storageCleanupPending: true,
    };
    tx.set(
      responseRef,
      {
        artifactArchive: { [artifactId]: { storageCleanupPending: true } },
        hasStuckArchive: computeHasStuckArchive(archive),
      },
      { merge: true }
    );
  });
}

/**
 * Second-pass cleanup for an entry the sweep found with
 * `storageCleanupPending`: the Drive copy already exists, only the transit
 * object is owed. Throws when the delete still fails so the sweep counts it.
 */
export async function retryStorageCleanup(
  input: ArchiveArtifactRequest,
  deps: ArchiveDeps
): Promise<void> {
  const { db } = deps;
  const responseRef = db
    .collection('quiz_sessions')
    .doc(input.sessionId)
    .collection('responses')
    .doc(input.responseKey);
  const snap = await responseRef.get();
  if (!snap.exists) return;
  const data = snap.data() ?? {};
  const current = readArchiveMap(data)[input.artifactId];
  // A compliance delete already swept this artifact; nothing is owed.
  if (isDeleteTombstoned(current ?? {})) return;
  // Only an entry whose Drive copy exists may lose its transit object.
  if (
    current?.archiveStatus !== 'archived' ||
    typeof current.driveFileId !== 'string' ||
    !current.driveFileId
  ) {
    return;
  }
  const studentUid = typeof data.studentUid === 'string' ? data.studentUid : '';
  const answers: StoredAnswer[] = Array.isArray(data.answers)
    ? (data.answers as StoredAnswer[])
    : [];
  const artifact = parsePaperPageArtifactId(input.artifactId)
    ? findPaperPageArtifact(data, input.artifactId)
    : findStoredArtifact(answers, input.questionId, input.artifactId);
  const storagePath =
    typeof artifact?.storagePath === 'string' ? artifact.storagePath : '';
  const teacherUid = isPaperImageKind(artifact?.kind)
    ? await loadSessionTeacherUid(db, input.sessionId)
    : '';
  // Clearing the flag without a confirmed delete would strand the object.
  if (
    !(await isArtifactStoragePathOwned({
      kind: artifact?.kind,
      storagePath,
      sessionId: input.sessionId,
      responseKey: input.responseKey,
      studentUid,
      teacherUid,
      questionId: input.questionId,
      responseRef,
      response: data,
      artifactId: input.artifactId,
      db,
    }))
  ) {
    // No retry can resolve it: drop the flag so the sweep stops; the object is left in place.
    await db.runTransaction(async (tx) => {
      const fresh = await tx.get(responseRef);
      const archive = readArchiveMap(fresh.data());
      const entry = archive[input.artifactId];
      if (!entry || isDeleteTombstoned(entry)) return;
      archive[input.artifactId] = { ...entry, storageCleanupPending: false };
      tx.set(
        responseRef,
        {
          artifactArchive: {
            [input.artifactId]: {
              storageCleanupPending: admin.firestore.FieldValue.delete(),
              archiveError:
                'Cannot resolve the transit object for this artifact.',
            },
          },
          hasStuckArchive: computeHasStuckArchive(archive),
        },
        { merge: true }
      );
    });
    throw new HttpsError(
      'failed-precondition',
      'Cannot resolve the transit object for this artifact.'
    );
  }
  await deps.deleteObject(storagePath);
  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(responseRef);
    const archive = readArchiveMap(fresh.data());
    if (isDeleteTombstoned(archive[input.artifactId] ?? {})) return;
    const entry = { ...(archive[input.artifactId] ?? {}) };
    delete entry.storageCleanupPending;
    archive[input.artifactId] = entry;
    tx.set(
      responseRef,
      {
        artifactArchive: {
          [input.artifactId]: {
            storageCleanupPending: admin.firestore.FieldValue.delete(),
          },
        },
        hasStuckArchive: computeHasStuckArchive(archive),
      },
      { merge: true }
    );
  });
}

async function loadSessionTeacherUid(
  db: Firestore,
  sessionId: string
): Promise<string> {
  const snap = await db.collection('quiz_sessions').doc(sessionId).get();
  const uid: unknown = snap.data()?.teacherUid;
  return typeof uid === 'string' ? uid : '';
}

export function parseArchiveRequest(raw: unknown): ArchiveArtifactRequest {
  const data = (raw ?? {}) as Record<string, unknown>;
  const read = (key: string): string =>
    typeof data[key] === 'string' ? data[key].trim() : '';
  const sessionId = read('sessionId');
  const responseKey = read('responseKey');
  const questionId = read('questionId');
  const artifactId = read('artifactId');
  if (!sessionId || !responseKey || !questionId || !artifactId) {
    throw new HttpsError(
      'invalid-argument',
      'sessionId, responseKey, questionId and artifactId are required.'
    );
  }
  if (
    [sessionId, responseKey].some((v) => v.includes('/')) ||
    !isSafeArtifactMapKey(artifactId)
  ) {
    throw new HttpsError('invalid-argument', 'Malformed identifier.');
  }
  return { sessionId, responseKey, questionId, artifactId };
}

export const archiveQuizMediaArtifact = onCall(
  {
    // ffmpeg needs headroom over the 5 MB source, and the memory tier also buys
    // the CPU share that keeps a transcode on the upload critical path short.
    memory: '1GiB',
    timeoutSeconds: 120,
    cors: ALLOWED_ORIGINS,
    secrets: QUIZ_MEDIA_ARCHIVE_SECRETS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    const parsed = parseArchiveRequest(request.data);
    return archiveQuizArtifactCore(
      { ...parsed, callerUid: request.auth.uid },
      buildDefaultArchiveDeps()
    );
  }
);
