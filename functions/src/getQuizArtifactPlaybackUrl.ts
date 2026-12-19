import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import {
  DRIVE_FILE_SCOPE,
  refreshGoogleAccessTokenForUid,
} from './googleOAuth';
import {
  hasQuizMediaStoragePrefix,
  isQuizMediaResponseGranted,
  isQuizWhiteboardResponseGranted,
  QUIZ_MEDIA_GOOGLE_SECRETS,
} from './quizMediaArchive';
import { ALLOWED_ORIGINS } from './classlinkShared';
import './functionsInit';
import { assertViewAsAllowed } from './viewAsGuard';
import { studentTokenReachesSession } from './studentSessionGate';
import { resolveServerResultsVisibility } from './quizResultsVisibilityServer';
import { safeErr } from './safeLog';

type Firestore = admin.firestore.Firestore;

const DRIVE_API_URL = 'https://www.googleapis.com/drive/v3';

export const MAX_PLAYBACK_BYTES = 4 * 1024 * 1024;

export type PlaybackPart = 'audio' | 'picture' | 'log';

export const MAX_PLAYBACK_BYTES_BY_PART: Record<PlaybackPart, number> = {
  audio: MAX_PLAYBACK_BYTES,
  picture: 10 * 1024 * 1024,
  log: 5 * 1024 * 1024,
};

const PART_MIME_TYPE: Record<PlaybackPart, string> = {
  audio: 'audio/mp4',
  picture: 'image/png',
  log: 'application/json',
};

const TEACHER_UPLOAD_AUDIO_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/webm',
  'audio/ogg',
]);

export function playbackMimeType(
  part: PlaybackPart,
  artifact: { teacherUpload?: unknown; mimeType?: unknown } | null
): string {
  if (
    part === 'audio' &&
    artifact?.teacherUpload === true &&
    typeof artifact.mimeType === 'string' &&
    TEACHER_UPLOAD_AUDIO_TYPES.has(artifact.mimeType)
  )
    return artifact.mimeType;
  return PART_MIME_TYPE[part];
}

export interface PlaybackRequest {
  sessionId: string;
  responseKey: string;
  questionId: string;
  slot: 'primary' | 'addendum';
  part?: PlaybackPart;
}

export type PlaybackUnavailableReason =
  'archiving' | 'failed' | 'deleted' | 'no-recording' | 'too-large';

export type PlaybackResult =
  | {
      status: 'ready';
      artifactId: string;
      takeIndex: number;
      mimeType: string;
      data: string;
      durationMs?: number;
    }
  | { status: 'not-available'; reason: PlaybackUnavailableReason };

export interface PlaybackDeps {
  db: Firestore;
  getAccessToken: (teacherUid: string) => Promise<string>;
  downloadDriveFile: (accessToken: string, fileId: string) => Promise<Buffer>;
  isFeatureGranted: (teacherUid: string) => Promise<boolean>;
  isWhiteboardGranted: (teacherUid: string) => Promise<boolean>;
}

interface StoredArtifact {
  id?: unknown;
  storagePath?: unknown;
  slot?: unknown;
  kind?: unknown;
  part?: unknown;
  mimeType?: unknown;
  durationMs?: unknown;
  teacherUpload?: unknown;
}

interface StoredAnswer {
  questionId?: unknown;
  takeIndex?: unknown;
  artifacts?: unknown;
}

export function gradingKeyFor(questionId: string, slot: string): string {
  return slot === 'primary' ? questionId : `${questionId}::${slot}`;
}

export interface PlaybackTake {
  artifact: StoredArtifact | null;
  takeIndex: number;
  isWhiteboard: boolean;
}

function matchesPart(artifact: StoredArtifact, part: PlaybackPart): boolean {
  if (part === 'audio') return artifact.kind === 'audio';
  return artifact.kind === 'whiteboard' && artifact.part === part;
}

export function selectPlaybackTake(
  answers: readonly StoredAnswer[],
  questionId: string,
  slot: string,
  gradedTakeIndex?: number,
  part: PlaybackPart = 'audio'
): PlaybackTake | null {
  const candidates: PlaybackTake[] = [];
  for (const answer of answers) {
    if (answer?.questionId !== questionId) continue;
    const artifacts = (
      Array.isArray(answer.artifacts)
        ? (answer.artifacts as StoredArtifact[])
        : []
    ).filter(
      (a) =>
        (a?.kind === 'audio' || a?.kind === 'whiteboard') &&
        typeof a.id === 'string' &&
        (a.slot ?? 'primary') === slot
    );
    if (artifacts.length === 0) continue;
    const takeIndex =
      typeof answer.takeIndex === 'number' ? answer.takeIndex : 0;
    candidates.push({
      artifact: artifacts.find((a) => matchesPart(a, part)) ?? null,
      takeIndex,
      isWhiteboard: artifacts.some((a) => a.kind === 'whiteboard'),
    });
  }
  if (candidates.length === 0) return null;
  if (typeof gradedTakeIndex === 'number') {
    const pinned = candidates.find((c) => c.takeIndex === gradedTakeIndex);
    if (pinned) return pinned;
  }
  return candidates.reduce((best, c) =>
    c.takeIndex > best.takeIndex ? c : best
  );
}

export function playbackBlockReason(
  entry: { archiveStatus?: unknown; driveFileId?: unknown } | undefined | null
): PlaybackUnavailableReason | null {
  const status = entry?.archiveStatus;
  if (
    status === 'deleting' ||
    status === 'deleted' ||
    status === 'delete-failed'
  ) {
    return 'deleted';
  }
  if (status === 'failed' || status === 'lost') return 'failed';
  if (status !== 'archived' || typeof entry?.driveFileId !== 'string') {
    return 'archiving';
  }
  return null;
}

export function parsePlaybackRequest(raw: unknown): PlaybackRequest {
  const data = (raw ?? {}) as Record<string, unknown>;
  const read = (key: string): string =>
    typeof data[key] === 'string' ? data[key].trim() : '';
  const sessionId = read('sessionId');
  const responseKey = read('responseKey');
  const questionId = read('questionId');
  const rawSlot = read('slot') || 'primary';
  const rawPart = read('part') || 'audio';
  if (!sessionId || !responseKey || !questionId) {
    throw new HttpsError(
      'invalid-argument',
      'sessionId, responseKey and questionId are required.'
    );
  }
  if ([sessionId, responseKey].some((v) => v.includes('/'))) {
    throw new HttpsError('invalid-argument', 'Malformed identifier.');
  }
  if (rawSlot !== 'primary' && rawSlot !== 'addendum') {
    throw new HttpsError('invalid-argument', 'Unknown artifact slot.');
  }
  if (rawPart !== 'audio' && rawPart !== 'picture' && rawPart !== 'log') {
    throw new HttpsError('invalid-argument', 'Unknown artifact part.');
  }
  return { sessionId, responseKey, questionId, slot: rawSlot, part: rawPart };
}

export const DRIVE_DOWNLOAD_TIMEOUT_MS = 45_000;

export async function downloadDriveFileById(
  accessToken: string,
  fileId: string
): Promise<Buffer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DRIVE_DOWNLOAD_TIMEOUT_MS);
  try {
    const response = await fetch(
      `${DRIVE_API_URL}/files/${encodeURIComponent(fileId)}?alt=media`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: controller.signal,
      }
    );
    if (!response.ok) {
      throw new Error(`Drive responded ${response.status}`);
    }
    return Buffer.from(await response.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

export function buildDefaultPlaybackDeps(): PlaybackDeps {
  const db = admin.firestore();
  const emailFor = async (teacherUid: string): Promise<string | null> => {
    try {
      return (await admin.auth().getUser(teacherUid)).email ?? null;
    } catch {
      return null;
    }
  };
  return {
    db,
    getAccessToken: async (teacherUid) =>
      (
        await refreshGoogleAccessTokenForUid(teacherUid, {
          scope: DRIVE_FILE_SCOPE,
        })
      ).accessToken,
    downloadDriveFile: downloadDriveFileById,
    isFeatureGranted: async (teacherUid) =>
      isQuizMediaResponseGranted(db, await emailFor(teacherUid), teacherUid),
    isWhiteboardGranted: async (teacherUid) =>
      isQuizWhiteboardResponseGranted(
        db,
        await emailFor(teacherUid),
        teacherUid
      ),
  };
}

export async function resolveArtifactPlayback(
  input: PlaybackRequest & {
    callerUid: string;
    callerClaims?: Record<string, unknown>;
  },
  deps: PlaybackDeps
): Promise<PlaybackResult> {
  const { db } = deps;
  const { sessionId, responseKey, questionId, slot, callerUid } = input;
  const part = input.part ?? 'audio';

  const sessionRef = db.collection('quiz_sessions').doc(sessionId);
  const sessionSnap = await sessionRef.get();
  if (!sessionSnap.exists) {
    throw new HttpsError('not-found', 'Quiz session not found.');
  }
  const session = sessionSnap.data() ?? {};

  if (
    !studentTokenReachesSession(
      input.callerClaims ?? {},
      sessionId,
      session,
      Date.now()
    )
  ) {
    throw new HttpsError(
      'permission-denied',
      input.callerClaims?.pinLogin === true
        ? 'Join this activity with your PIN.'
        : 'This activity is for a different class.'
    );
  }

  if (session.mediaResponseEnabled !== true) {
    throw new HttpsError(
      'permission-denied',
      'Media responses are not enabled for this assignment.'
    );
  }

  const teacherUid =
    typeof session.teacherUid === 'string' ? session.teacherUid : '';
  if (!teacherUid) {
    throw new HttpsError('failed-precondition', 'Session has no teacher.');
  }
  if (!(await deps.isFeatureGranted(teacherUid))) {
    throw new HttpsError(
      'permission-denied',
      'Media responses are not enabled for this account.'
    );
  }

  const responseRef = sessionRef.collection('responses').doc(responseKey);
  const responseSnap = await responseRef.get();
  if (!responseSnap.exists) {
    throw new HttpsError('not-found', 'Quiz response not found.');
  }
  const response = responseSnap.data() ?? {};
  if (response.studentUid !== callerUid) {
    throw new HttpsError(
      'permission-denied',
      'You can only play back your own recordings.'
    );
  }

  const { visibility } = resolveServerResultsVisibility(
    { ...session, showScoreOnSubmit: false },
    response,
    Date.now()
  );
  if (visibility === 'none') {
    throw new HttpsError(
      'permission-denied',
      'Results have not been published for this assignment.'
    );
  }

  const answers: StoredAnswer[] = Array.isArray(response.answers)
    ? (response.answers as StoredAnswer[])
    : [];
  const grading = (response.grading ?? {}) as Record<string, unknown>;
  const gradeEntry = grading[gradingKeyFor(questionId, slot)] as
    { gradedTakeIndex?: unknown } | undefined;
  const gradedTakeIndex =
    typeof gradeEntry?.gradedTakeIndex === 'number'
      ? gradeEntry.gradedTakeIndex
      : undefined;

  const take = selectPlaybackTake(
    answers,
    questionId,
    slot,
    gradedTakeIndex,
    part
  );
  if (
    (part !== 'audio' || take?.isWhiteboard) &&
    !(await deps.isWhiteboardGranted(teacherUid))
  ) {
    throw new HttpsError(
      'permission-denied',
      'Whiteboard responses are not enabled for this account.'
    );
  }
  if (!take?.artifact) {
    return { status: 'not-available', reason: 'no-recording' };
  }

  const artifactId = take.artifact.id as string;
  const archive = (response.artifactArchive ?? {}) as Record<
    string,
    { archiveStatus?: unknown; driveFileId?: unknown; sourcePath?: unknown }
  >;
  const entry = archive[artifactId];
  const blocked = playbackBlockReason(entry);
  if (blocked) return { status: 'not-available', reason: blocked };
  if (
    typeof entry.sourcePath === 'string' &&
    (entry.sourcePath !== take.artifact.storagePath ||
      !hasQuizMediaStoragePrefix(
        entry.sourcePath,
        sessionId,
        responseKey,
        callerUid
      ))
  ) {
    return { status: 'not-available', reason: 'no-recording' };
  }

  const driveFileId = entry.driveFileId as string;
  let bytes: Buffer;
  try {
    const accessToken = await deps.getAccessToken(teacherUid);
    bytes = await deps.downloadDriveFile(accessToken, driveFileId);
  } catch (error) {
    console.error('[getQuizArtifactPlaybackUrl] Drive fetch failed', {
      sessionId,
      artifactId,
      error: safeErr(error),
    });
    throw new HttpsError('unavailable', 'Could not load this recording.');
  }
  if (bytes.byteLength > MAX_PLAYBACK_BYTES_BY_PART[part]) {
    return { status: 'not-available', reason: 'too-large' };
  }

  return {
    status: 'ready',
    artifactId,
    takeIndex: take.takeIndex,
    mimeType: playbackMimeType(part, take.artifact),
    data: bytes.toString('base64'),
    ...(part === 'audio' && typeof take.artifact.durationMs === 'number'
      ? { durationMs: take.artifact.durationMs }
      : {}),
  };
}

export const getQuizArtifactPlaybackUrl = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 60,
    cors: ALLOWED_ORIGINS,
    secrets: QUIZ_MEDIA_GOOGLE_SECRETS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    const parsed = parsePlaybackRequest(request.data);
    return resolveArtifactPlayback(
      {
        ...parsed,
        callerUid: request.auth.uid,
        callerClaims: request.auth.token,
      },
      buildDefaultPlaybackDeps()
    );
  }
);
