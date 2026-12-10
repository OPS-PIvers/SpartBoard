/** Hourly retry for project uploads the onCreate trigger left at `firebase`, `failed` or a stale `syncing`. */
import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as admin from './firebaseAdmin';
import {
  ACTIVITY_WALL_ARCHIVE_SECRETS,
  CLEANUP_QUEUE_COLLECTION,
  MAX_ARCHIVE_ATTEMPTS,
  ORPHAN_OBJECT_AGE_MS,
  buildDefaultWallArchiveDeps,
  effectiveArchiveStatus,
} from './activityWallArchive';
import {
  GROUPS_COLLECTION,
  PROJECT_UPLOADS_ROOT,
  RUNS_COLLECTION,
  UPLOADS_COLLECTION,
  archiveProjectUploadCore,
  enqueueProjectStorageCleanup,
  type ArchiveProjectUploadRequest,
} from './projectUploadArchive';
import {
  isOrphanedObject,
  listBucketObjects,
  type StorageObject,
} from './sweepActivityWallArchives';
import './functionsInit';

type Firestore = admin.firestore.Firestore;

/** First retry waits this long after the last touch; each attempt doubles it. */
export const PROJECT_RETRY_BASE_MS = 10 * 60 * 1000;
export const PROJECT_RETRY_MAX_BACKOFF_MS = 6 * 60 * 60 * 1000;
/** A teacher who has not connected Drive is retried at most daily. */
export const PROJECT_CONSENT_BACKOFF_MS = 24 * 60 * 60 * 1000;
/** Retries per run; only docs actually retried count, so backed-off docs never starve newer ones. */
export const MAX_UPLOADS_PER_RUN = 500;
/** Runaway guard on docs read, not an expected volume. */
export const MAX_SCANNED_PER_RUN = 5000;
/** Wall-clock budget for the retry phase so the later phases still run inside the 540 s timeout. */
export const PROJECT_RETRY_BUDGET_MS = 240 * 1000;
export const UPLOAD_PAGE_SIZE = 100;
const MAX_BACKFILL_PAGES = 5;
/** Wall-clock budget for the backfill so the orphan phase still runs inside the timeout. */
export const PROJECT_BACKFILL_BUDGET_MS = 120 * 1000;
/** Queue doc holding the backfill position; it has no attemptedAt, so the wall sweep's retry query skips it. */
export const PROJECT_BACKFILL_CURSOR_DOC = '_backfill_cursor_project';
/** Failed sweeps that never reached the claim before the upload is given up as lost. */
export const MAX_PRE_CLAIM_SWEEPS = 8;

export interface ProjectSweepDeps {
  archiveOne: (input: ArchiveProjectUploadRequest) => Promise<void>;
  listObjects: (prefix: string) => Promise<StorageObject[]>;
  deleteObject: (name: string) => Promise<void>;
  now: () => number;
}

export interface ProjectSweepSummary {
  scanned: number;
  retried: number;
  recovered: number;
  stillStuck: number;
  settledLost: number;
  cleanupQueued: number;
  objectsScanned: number;
  objectsDeleted: number;
  pathsCleared: number;
  phaseErrors: string[];
}

/** Exponential backoff on the doc's own attempt count, capped. */
export function projectRetryDelayMs(attemptCount: number): number {
  const attempts = Math.max(0, Math.floor(attemptCount));
  return Math.min(
    PROJECT_RETRY_BASE_MS * 2 ** attempts,
    PROJECT_RETRY_MAX_BACKOFF_MS
  );
}

/** A retryable upload untouched for longer than its backoff window. */
export function isStuckProjectUpload(
  data: Record<string, unknown> | undefined,
  now: number
): boolean {
  const status = effectiveArchiveStatus(data);
  if (status !== 'firebase' && status !== 'failed' && status !== 'syncing') {
    return false;
  }
  if (typeof data?.storagePath !== 'string' || !data.storagePath) return false;
  const started =
    typeof data.archiveStartedAt === 'number' ? data.archiveStartedAt : 0;
  const attempted =
    typeof data.lastAttemptAt === 'number' ? data.lastAttemptAt : 0;
  const uploaded = typeof data.uploadedAt === 'number' ? data.uploadedAt : 0;
  const swept =
    typeof data.sweepAttemptedAt === 'number' ? data.sweepAttemptedAt : 0;
  const lastTouched = Math.max(started, attempted, uploaded, swept);
  if (lastTouched === 0) return false;
  const attempts =
    typeof data.attemptCount === 'number' ? data.attemptCount : 0;
  const sweeps =
    typeof data.sweepAttempts === 'number' ? data.sweepAttempts : 0;
  let delay: number;
  if (attempts >= MAX_ARCHIVE_ATTEMPTS) {
    // A capped doc only needs the claim to settle it 'lost', so it waits no longer.
    delay = PROJECT_RETRY_BASE_MS;
  } else if (data.archiveErrorReason === 'needs-consent') {
    delay = PROJECT_CONSENT_BACKOFF_MS;
  } else {
    // Sweep stamps also count, so a doc that throws before the claim still backs off.
    delay = projectRetryDelayMs(Math.max(attempts, sweeps));
  }
  return now - lastTouched >= delay;
}

/** `project_uploads/{runId}/{groupId}/{uploadId}/{file}`, nothing deeper or shallower. */
export function parseProjectObjectName(
  name: string
): ArchiveProjectUploadRequest | null {
  const parts = name.split('/');
  if (parts.length !== 5 || parts[0] !== PROJECT_UPLOADS_ROOT) return null;
  const [, runId = '', groupId = '', uploadId = '', file = ''] = parts;
  if (!runId || !groupId || !uploadId || !file) return null;
  return { runId, groupId, uploadId };
}

/** The ids of an `uploads` doc under `project_runs/{run}/groups/{group}`, or null for an unrelated subtree. */
function projectUploadIds(
  ref: admin.firestore.DocumentReference
): ArchiveProjectUploadRequest | null {
  const groupRef = ref.parent.parent;
  if (!groupRef || groupRef.parent.id !== GROUPS_COLLECTION) return null;
  const runRef = groupRef.parent.parent;
  if (!runRef || runRef.parent.id !== RUNS_COLLECTION) return null;
  return { runId: runRef.id, groupId: groupRef.id, uploadId: ref.id };
}

function errorCode(err: unknown): string {
  const code: unknown =
    typeof err === 'object' && err !== null
      ? (err as { code?: unknown }).code
      : undefined;
  return typeof code === 'string' ? code : '';
}

/** Settles 'lost' when the run, group or file is gone, or the retry keeps failing before the claim. */
export async function settleIfUnrecoverable(
  db: Firestore,
  ref: admin.firestore.DocumentReference,
  err: unknown,
  now: number
): Promise<boolean> {
  const notFound = errorCode(err) === 'not-found';
  try {
    return await db.runTransaction(async (tx) => {
      const fresh = await tx.get(ref);
      if (!fresh.exists) return false;
      const data = (fresh.data() ?? {}) as Record<string, unknown>;
      const status = effectiveArchiveStatus(data);
      if (
        status !== 'firebase' &&
        status !== 'failed' &&
        status !== 'syncing'
      ) {
        return false;
      }
      if (!notFound) {
        const attempts =
          typeof data.attemptCount === 'number' ? data.attemptCount : 0;
        const sweeps =
          typeof data.sweepAttempts === 'number' ? data.sweepAttempts : 0;
        // A consent failure keeps attemptCount at 0 by design, so it never counts here.
        if (attempts > 0 || data.archiveErrorReason === 'needs-consent') {
          return false;
        }
        if (sweeps < MAX_PRE_CLAIM_SWEEPS) return false;
      }
      const message = err instanceof Error ? err.message : String(err);
      tx.set(
        ref,
        {
          archiveStatus: 'lost',
          archiveError: (message || 'Upload could not be archived').slice(
            0,
            300
          ),
          lastAttemptAt: now,
          archiveStartedAt: admin.firestore.FieldValue.delete(),
        },
        { merge: true }
      );
      return true;
    });
  } catch {
    return false;
  }
}

async function retryStuckUploads(
  db: Firestore,
  deps: ProjectSweepDeps,
  summary: ProjectSweepSummary,
  now: number
): Promise<void> {
  const phaseStart = deps.now();
  let cursor: admin.firestore.QueryDocumentSnapshot | null = null;
  while (
    summary.scanned < MAX_SCANNED_PER_RUN &&
    summary.retried < MAX_UPLOADS_PER_RUN
  ) {
    let query = db
      .collectionGroup(UPLOADS_COLLECTION)
      .where('archiveStatus', 'in', ['firebase', 'failed', 'syncing'])
      .orderBy('uploadedAt')
      .limit(UPLOAD_PAGE_SIZE);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    if (page.empty) break;
    cursor = page.docs[page.docs.length - 1] ?? null;

    for (const docSnap of page.docs) {
      if (summary.retried >= MAX_UPLOADS_PER_RUN) return;
      if (deps.now() - phaseStart >= PROJECT_RETRY_BUDGET_MS) return;
      const ids = projectUploadIds(docSnap.ref);
      if (!ids) continue;
      summary.scanned++;
      const data = (docSnap.data() ?? {}) as Record<string, unknown>;
      if (!isStuckProjectUpload(data, now)) continue;
      const sweeps =
        typeof data.sweepAttempts === 'number' ? data.sweepAttempts : 0;
      try {
        // Stamped first so a retry that throws or times out still backs off; update() never recreates a deleted doc.
        await docSnap.ref.update({
          sweepAttemptedAt: now,
          sweepAttempts: sweeps + 1,
        });
      } catch {
        continue;
      }
      summary.retried++;
      try {
        // The core's transactional claim makes this safe against a live trigger or a second sweep.
        await deps.archiveOne(ids);
        summary.recovered++;
      } catch (err) {
        summary.stillStuck++;
        if (await settleIfUnrecoverable(db, docSnap.ref, err, now)) {
          summary.settledLost++;
        }
      }
    }

    if (page.size < UPLOAD_PAGE_SIZE) break;
  }
}

/** Queues uploads flagged before the cleanup queue existed; the wall sweep drains the queue. */
async function backfillCleanupFlags(
  db: Firestore,
  deps: ProjectSweepDeps,
  summary: ProjectSweepSummary
): Promise<void> {
  const runStart = deps.now();
  const cursorRef = db
    .collection(CLEANUP_QUEUE_COLLECTION)
    .doc(PROJECT_BACKFILL_CURSOR_DOC);
  const saved: unknown = (await cursorRef.get()).data()?.after;
  let cursor: admin.firestore.DocumentSnapshot | null = null;
  if (typeof saved === 'string' && saved) {
    const snap = await db.doc(saved).get();
    if (snap.exists) cursor = snap;
  }
  let lastDone = cursor ? cursor.ref.path : '';
  for (let pages = 0; pages < MAX_BACKFILL_PAGES; pages++) {
    let query = db
      .collectionGroup(UPLOADS_COLLECTION)
      .where('storageCleanupPending', '==', true)
      .limit(UPLOAD_PAGE_SIZE);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    const last = page.docs[page.docs.length - 1];
    for (const docSnap of page.docs) {
      if (deps.now() - runStart >= PROJECT_BACKFILL_BUDGET_MS) {
        await cursorRef.set({ after: lastDone }, { merge: true });
        return;
      }
      const ids = projectUploadIds(docSnap.ref);
      if (ids) {
        await enqueueProjectStorageCleanup(db, ids);
        summary.cleanupQueued++;
      }
      lastDone = docSnap.ref.path;
    }
    if (!last || page.size < UPLOAD_PAGE_SIZE) {
      await cursorRef.set({ after: '' }, { merge: true });
      return;
    }
    cursor = last;
  }
  if (cursor) await cursorRef.set({ after: cursor.ref.path }, { merge: true });
}

async function sweepOrphanedObjects(
  db: Firestore,
  deps: ProjectSweepDeps,
  summary: ProjectSweepSummary,
  now: number
): Promise<void> {
  const objects = await deps.listObjects(`${PROJECT_UPLOADS_ROOT}/`);
  for (const object of objects) {
    summary.objectsScanned++;
    // Age first, so young objects cost no Firestore read.
    if (
      object.createdAt === 0 ||
      now - object.createdAt < ORPHAN_OBJECT_AGE_MS
    ) {
      continue;
    }
    const ids = parseProjectObjectName(object.name);
    if (!ids) continue;
    const ref = db
      .collection(RUNS_COLLECTION)
      .doc(ids.runId)
      .collection(GROUPS_COLLECTION)
      .doc(ids.groupId)
      .collection(UPLOADS_COLLECTION)
      .doc(ids.uploadId);
    const snap = await ref.get();
    const data = snap.exists
      ? ((snap.data() ?? {}) as Record<string, unknown>)
      : null;
    if (!isOrphanedObject(data, object.name, object.createdAt, now)) continue;
    try {
      await deps.deleteObject(object.name);
      summary.objectsDeleted++;
    } catch {
      continue;
    }
    // Only a 'lost' upload can still point here; drop the dead path and keep its real error.
    if (data && data.storagePath === object.name) {
      await ref
        .update({ storagePath: admin.firestore.FieldValue.delete() })
        .catch(() => undefined);
      summary.pathsCleared++;
    }
  }
}

export async function runSweepProjectUploadArchives(
  db: Firestore,
  deps: ProjectSweepDeps
): Promise<ProjectSweepSummary> {
  const now = deps.now();
  const summary: ProjectSweepSummary = {
    scanned: 0,
    retried: 0,
    recovered: 0,
    stillStuck: 0,
    settledLost: 0,
    cleanupQueued: 0,
    objectsScanned: 0,
    objectsDeleted: 0,
    pathsCleared: 0,
    phaseErrors: [],
  };
  try {
    await retryStuckUploads(db, deps, summary, now);
  } catch (err) {
    summary.phaseErrors.push(`retryStuckUploads: ${String(err)}`);
  }
  try {
    await backfillCleanupFlags(db, deps, summary);
  } catch (err) {
    summary.phaseErrors.push(`backfillCleanupFlags: ${String(err)}`);
  }
  try {
    await sweepOrphanedObjects(db, deps, summary, now);
  } catch (err) {
    summary.phaseErrors.push(`sweepOrphanedObjects: ${String(err)}`);
  }
  return summary;
}

export const sweepProjectUploadArchives = onSchedule(
  {
    schedule: 'every 60 minutes',
    timeZone: 'America/Chicago',
    memory: '1GiB',
    timeoutSeconds: 540,
    secrets: ACTIVITY_WALL_ARCHIVE_SECRETS,
  },
  async () => {
    const db = admin.firestore();
    const archiveDeps = buildDefaultWallArchiveDeps();
    const bucket = admin.storage().bucket();
    const summary = await runSweepProjectUploadArchives(db, {
      archiveOne: async (input) => {
        await archiveProjectUploadCore(archiveDeps, input);
      },
      listObjects: (prefix) => listBucketObjects(bucket, prefix),
      deleteObject: async (name) => {
        await bucket.file(name).delete({ ignoreNotFound: true });
      },
      now: () => Date.now(),
    });
    console.log('[sweepProjectUploadArchives]', JSON.stringify(summary));
  }
);
