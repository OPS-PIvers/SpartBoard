import { ref, uploadBytesResumable } from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';
import { storage, functions } from '@/config/firebase';
import type { ArtifactUploadState } from '@/types';
import { uploadDistrictMetadata } from '@/utils/sessionDistrict';

/** Transit-buffer root; must match `storage.rules` and the archival callable. */
export const QUIZ_MEDIA_STORAGE_ROOT = 'quiz_response_media';
/** Mirrors the `storage.rules` cap so the client fails fast, not at the rule. */
export const MAX_QUIZ_MEDIA_BYTES = 5 * 1024 * 1024;
/** Whiteboard final picture cap, mirroring `storage.rules`. */
export const MAX_WHITEBOARD_PICTURE_BYTES = 10 * 1024 * 1024;
/** Whiteboard drawing log cap, mirroring `storage.rules`. */
export const MAX_WHITEBOARD_LOG_BYTES = 5 * 1024 * 1024;

function baseMimeType(mimeType: string): string {
  return (mimeType || '').split(';')[0].trim().toLowerCase();
}

/** The `storage.rules` size cap for one transit upload of this type. */
export function maxQuizMediaBytesFor(mimeType: string): number {
  switch (baseMimeType(mimeType)) {
    case 'image/png':
      return MAX_WHITEBOARD_PICTURE_BYTES;
    case 'application/json':
      return MAX_WHITEBOARD_LOG_BYTES;
    default:
      return MAX_QUIZ_MEDIA_BYTES;
  }
}

/** Record whatever `MediaRecorder` natively produced; never hardcode a type. */
export function quizMediaExtensionForMimeType(mimeType: string): string {
  switch (baseMimeType(mimeType)) {
    case 'audio/webm':
      return 'webm';
    case 'audio/ogg':
    case 'audio/opus':
      return 'ogg';
    case 'audio/mp4':
    case 'audio/x-m4a':
      return 'm4a';
    case 'audio/mpeg':
      return 'mp3';
    case 'audio/wav':
    case 'audio/x-wav':
      return 'wav';
    case 'image/png':
      return 'png';
    case 'application/json':
      return 'json';
    default:
      return 'audio';
  }
}

/** Keyed by response key, not auth uid, so `storage.rules` can prove ownership. */
export function buildQuizMediaStoragePath(
  sessionId: string,
  responseKey: string,
  artifactId: string,
  mimeType: string
): string {
  const ext = quizMediaExtensionForMimeType(mimeType);
  return `${QUIZ_MEDIA_STORAGE_ROOT}/${sessionId}/${responseKey}/${artifactId}.${ext}`;
}

export interface QuizMediaUploadJob {
  sessionId: string;
  studentUid: string;
  responseKey: string;
  questionId: string;
  artifactId: string;
  blob: Blob;
  mimeType: string;
  /** The session's district, outside Orono. */
  orgId?: string;
}

export interface QuizMediaUploadResult {
  storagePath: string;
  uploadState: ArtifactUploadState;
  driveFileId?: string;
  error?: string;
}

export interface QuizMediaUploadDeps {
  uploadBlob: (
    storagePath: string,
    blob: Blob,
    mimeType: string,
    orgId?: string
  ) => Promise<void>;
  archiveArtifact: (
    job: QuizMediaUploadJob
  ) => Promise<{ driveFileId: string }>;
}

const defaultDeps: QuizMediaUploadDeps = {
  uploadBlob: async (storagePath, blob, mimeType, orgId) => {
    const task = uploadBytesResumable(ref(storage, storagePath), blob, {
      contentType: mimeType,
      ...(await uploadDistrictMetadata(undefined, { orgId })),
    });
    await new Promise<void>((resolve, reject) => {
      task.on('state_changed', undefined, reject, resolve);
    });
  },
  archiveArtifact: async (job) => {
    const callable = httpsCallable<
      {
        sessionId: string;
        responseKey: string;
        questionId: string;
        artifactId: string;
      },
      { archiveStatus: 'archived'; driveFileId: string }
    >(functions, 'archiveQuizMediaArtifact');
    const result = await callable({
      sessionId: job.sessionId,
      responseKey: job.responseKey,
      questionId: job.questionId,
      artifactId: job.artifactId,
    });
    return { driveFileId: result.data.driveFileId };
  },
};

// One in-order chain per (session, student): take n must not race take n+1.
const uploadChains = new Map<string, Promise<unknown>>();

/** Test-only reset; production never needs to clear a live chain. */
export function __resetQuizMediaUploadQueue(): void {
  uploadChains.clear();
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Upload failed';
}

async function runUpload(
  job: QuizMediaUploadJob,
  deps: QuizMediaUploadDeps
): Promise<QuizMediaUploadResult> {
  const storagePath = buildQuizMediaStoragePath(
    job.sessionId,
    job.responseKey,
    job.artifactId,
    job.mimeType
  );
  const maxBytes = maxQuizMediaBytesFor(job.mimeType);
  if (job.blob.size > maxBytes) {
    return {
      storagePath,
      uploadState: 'failed',
      error: `Recording exceeds the ${maxBytes / (1024 * 1024)} MB limit.`,
    };
  }
  try {
    await deps.uploadBlob(storagePath, job.blob, job.mimeType, job.orgId);
  } catch (error) {
    return { storagePath, uploadState: 'failed', error: errorMessage(error) };
  }

  // One automatic archive retry; anything past that is the sweep's problem and
  // the student keeps seeing the question as not yet submitted.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { driveFileId } = await deps.archiveArtifact(job);
      return { storagePath, uploadState: 'uploaded', driveFileId };
    } catch (error) {
      if (attempt === 1) {
        return {
          storagePath,
          uploadState: 'failed',
          error: errorMessage(error),
        };
      }
    }
  }
  return { storagePath, uploadState: 'failed', error: 'Archive failed.' };
}

/**
 * Uploads one committed take and archives it, serialized behind any earlier
 * take for the same student+session. Never throws — the caller persists the
 * returned `uploadState` onto the artifact.
 */
export function enqueueQuizMediaUpload(
  job: QuizMediaUploadJob,
  deps: QuizMediaUploadDeps = defaultDeps
): Promise<QuizMediaUploadResult> {
  const key = `${job.sessionId}:${job.studentUid}`;
  const previous = uploadChains.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(() => runUpload(job, deps));
  uploadChains.set(
    key,
    next.catch(() => undefined)
  );
  return next;
}

/** Resolves when every upload settles or the cap passes, whichever is first; never rejects. */
export async function waitForUploads(
  uploads: Iterable<Promise<unknown>>,
  capMs: number
): Promise<void> {
  const pending = [...uploads];
  if (pending.length === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.allSettled(pending),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, capMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const PERMANENT_ARCHIVE_CODES = new Set([
  'functions/permission-denied',
  'functions/resource-exhausted',
  'functions/invalid-argument',
  'functions/failed-precondition',
  'functions/not-found',
]);

/** Sends a recording again and archives it; 'retry' means try later, and it never rejects. */
export async function resendRecording(
  job: QuizMediaUploadJob,
  deps: QuizMediaUploadDeps = defaultDeps
): Promise<'sent' | 'refused' | 'retry'> {
  const storagePath = buildQuizMediaStoragePath(
    job.sessionId,
    job.responseKey,
    job.artifactId,
    job.mimeType
  );
  try {
    await deps.uploadBlob(storagePath, job.blob, job.mimeType, job.orgId);
  } catch (error) {
    // Storage refuses a second create of the same object; anything else is the network.
    if ((error as { code?: unknown })?.code !== 'storage/unauthorized')
      return 'retry';
  }
  try {
    await deps.archiveArtifact(job);
    return 'sent';
  } catch (error) {
    const { code, details } = (error ?? {}) as {
      code?: unknown;
      details?: { artifactLost?: unknown };
    };
    if (details?.artifactLost === true) return 'refused';
    // Only a gone session or response can never succeed; a missing object keeps the local copy.
    if (code === 'functions/not-found')
      return /^Quiz (session|response) not found/.test(
        (error as { message?: unknown })?.message?.toString() ?? ''
      )
        ? 'refused'
        : 'retry';
    return typeof code === 'string' && PERMANENT_ARCHIVE_CODES.has(code)
      ? 'refused'
      : 'retry';
  }
}

export interface UploadSettleActions {
  /** Writes uploadState; resolves true when the turned-in attempt is locked. */
  write: (
    job: QuizMediaUploadJob,
    state: ArtifactUploadState
  ) => Promise<boolean>;
  handOff: (job: QuizMediaUploadJob) => Promise<void>;
}

/** Tracks uploads around a turn-in so no failure lands as a hidden 'failed' write on a locked attempt. */
export function createTurnInUploadGate() {
  const inFlight = new Set<Promise<unknown>>();
  const uploading = new Map<string, number>();
  const settled = new Map<string, ArtifactUploadState>();
  const deferred = new Map<string, QuizMediaUploadJob>();
  let turningIn = false;
  return {
    /** This page's view of a take: still sending, or how its last send ended; undefined if never sent here. */
    stateOf(artifactId: string): 'uploading' | ArtifactUploadState | undefined {
      if ((uploading.get(artifactId) ?? 0) > 0) return 'uploading';
      return settled.get(artifactId);
    },
    async run<T extends QuizMediaUploadResult>(
      job: QuizMediaUploadJob,
      upload: () => Promise<T>,
      actions: UploadSettleActions
    ): Promise<T> {
      const run = (async () => {
        const result = await upload();
        settled.set(job.artifactId, result.uploadState);
        if (result.uploadState === 'failed' && turningIn) {
          deferred.set(job.artifactId, job);
          return result;
        }
        const locked = await actions.write(job, result.uploadState);
        if (locked && result.uploadState === 'failed')
          await actions.handOff(job);
        return result;
      })();
      inFlight.add(run);
      uploading.set(job.artifactId, (uploading.get(job.artifactId) ?? 0) + 1);
      try {
        return await run;
      } finally {
        inFlight.delete(run);
        const left = (uploading.get(job.artifactId) ?? 1) - 1;
        if (left > 0) uploading.set(job.artifactId, left);
        else uploading.delete(job.artifactId);
      }
    },
    async turnIn(
      complete: () => Promise<void>,
      actions: UploadSettleActions,
      capMs: number
    ): Promise<void> {
      turningIn = true;
      let turnedIn = false;
      try {
        await waitForUploads(inFlight, capMs);
        await complete();
        turnedIn = true;
      } finally {
        turningIn = false;
        const jobs = [...deferred.values()];
        deferred.clear();
        for (const job of jobs) {
          const settle = turnedIn
            ? actions.handOff(job)
            : actions.write(job, 'failed');
          void settle.catch(() => undefined);
        }
      }
    },
  };
}
