import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as admin from './firebaseAdmin';
import {
  ACTIVITY_WALL_ARCHIVE_SECRETS,
  ACTIVITY_WALL_MEDIA_ROOT,
  LEGACY_ACTIVITY_WALL_MEDIA_ROOT,
  ORPHAN_OBJECT_AGE_MS,
  CLEANUP_QUEUE_COLLECTION,
  SESSIONS_COLLECTION,
  enqueueStorageCleanup,
  SUBMISSIONS_COLLECTION,
  archiveActivityWallMediaCore,
  buildDefaultWallArchiveDeps,
  hasActivityWallStoragePrefix,
} from './activityWallArchive';
import {
  GROUPS_COLLECTION,
  PROJECT_UPLOADS_ROOT,
  RUNS_COLLECTION,
  UPLOADS_COLLECTION,
} from './projectUploadArchive';
import './functionsInit';

type Firestore = admin.firestore.Firestore;

export const STUCK_SUBMISSION_AGE_MS = 10 * 60 * 1000;
export const MAX_SUBMISSIONS_PER_RUN = 500;
export const MAX_STRAGGLERS_SCANNED_PER_RUN = 5000;
export const CONSENT_RETRY_BACKOFF_MS = 24 * 60 * 60 * 1000;
export const STRAGGLER_CURSOR_DOC = '_straggler_cursor';
export const SUBMISSION_PAGE_SIZE = 100;
export const MAX_CLEANUP_RETRIES_PER_RUN = 200;
export const CLEANUP_BUDGET_MS = 180 * 1000;
const MAX_CLEANUP_PAGES = 20;
const MAX_BACKFILL_PAGES = 5;
export const BACKFILL_CURSOR_DOC = '_backfill_cursor';
export const STORAGE_PAGE_SIZE = 500;
export const MAX_STORAGE_PAGES = 40;

export interface StuckSubmission {
  sessionId: string;
  submissionId: string;
}

export interface StorageObject {
  name: string;
  createdAt: number;
}

export interface WallSweepDeps {
  archiveOne: (input: StuckSubmission) => Promise<void>;
  listObjects: (prefix: string) => Promise<StorageObject[]>;
  deleteObject: (name: string) => Promise<void>;
  now: () => number;
}

export interface WallSweepSummary {
  scanned: number;
  retried: number;
  recovered: number;
  stillStuck: number;
  settled: number;
  objectsScanned: number;
  objectsDeleted: number;
  markedLost: number;
  cleanupRetried: number;
  cleanupCleared: number;
  phaseErrors: string[];
}

export function isStuckSubmission(
  data: Record<string, unknown> | undefined,
  now: number
): boolean {
  const started =
    typeof data?.archiveStartedAt === 'number' ? data.archiveStartedAt : 0;
  const attempted =
    typeof data?.lastAttemptAt === 'number' ? data.lastAttemptAt : 0;
  const submitted =
    typeof data?.submittedAt === 'number' ? data.submittedAt : 0;
  const lastTouched = Math.max(started, attempted, submitted);
  if (lastTouched === 0) return false;
  const wait =
    data?.archiveError === 'needs-consent'
      ? CONSENT_RETRY_BACKOFF_MS
      : STUCK_SUBMISSION_AGE_MS;
  return now - lastTouched >= wait;
}

export function parseMediaObjectName(
  name: string
): { sessionId: string; submissionId: string } | null {
  const parts = name.split('/');
  if (parts[0] === ACTIVITY_WALL_MEDIA_ROOT && parts.length >= 4) {
    return { sessionId: parts[1] ?? '', submissionId: parts[2] ?? '' };
  }
  if (parts[0] === LEGACY_ACTIVITY_WALL_MEDIA_ROOT && parts.length === 3) {
    const leaf = parts[2] ?? '';
    const dot = leaf.indexOf('.');
    return {
      sessionId: parts[1] ?? '',
      submissionId: dot > 0 ? leaf.slice(0, dot) : leaf,
    };
  }
  return null;
}

export function isOrphanedObject(
  submission: Record<string, unknown> | null,
  objectName: string,
  createdAt: number,
  now: number
): boolean {
  if (createdAt === 0 || now - createdAt < ORPHAN_OBJECT_AGE_MS) return false;
  if (!submission) return true;
  if (submission.archiveStatus === 'lost') return true;
  return submission.storagePath !== objectName;
}

async function settleUnarchivable(
  docSnap: admin.firestore.QueryDocumentSnapshot,
  sessionId: string,
  data: Record<string, unknown>
): Promise<boolean> {
  const storagePath =
    typeof data.storagePath === 'string' ? data.storagePath : '';
  if (!storagePath) {
    await docSnap.ref.update({
      archiveStatus: admin.firestore.FieldValue.delete(),
    });
    return true;
  }
  if (!storagePath.startsWith(`${ACTIVITY_WALL_MEDIA_ROOT}/`)) return false;
  if (hasActivityWallStoragePrefix(storagePath, sessionId, docSnap.id)) {
    return false;
  }
  await docSnap.ref.update({
    archiveStatus: 'lost',
    archiveError: 'Submission storage path is outside this wall.',
  });
  return true;
}

interface StragglerCursor {
  path: string;
  submittedAt: number | null;
}

async function loadStragglerCursor(db: Firestore): Promise<StragglerCursor> {
  const data = (
    await db
      .collection(CLEANUP_QUEUE_COLLECTION)
      .doc(STRAGGLER_CURSOR_DOC)
      .get()
  ).data();
  return {
    path: typeof data?.path === 'string' ? data.path : '',
    submittedAt:
      typeof data?.submittedAt === 'number' ? data.submittedAt : null,
  };
}

async function retryStragglers(
  db: Firestore,
  deps: WallSweepDeps,
  summary: WallSweepSummary,
  now: number
): Promise<void> {
  const saved = await loadStragglerCursor(db);
  let after: admin.firestore.DocumentSnapshot | number | null = null;
  if (saved.path) {
    const snap = await db.doc(saved.path).get();
    after = snap.exists ? snap : saved.submittedAt;
  }
  let next: StragglerCursor = { path: '', submittedAt: null };
  let exhausted = false;
  scan: while (
    summary.scanned < MAX_STRAGGLERS_SCANNED_PER_RUN &&
    summary.retried < MAX_SUBMISSIONS_PER_RUN
  ) {
    let query = db
      .collectionGroup(SUBMISSIONS_COLLECTION)
      .where('archiveStatus', 'in', ['firebase', 'failed', 'syncing'])
      .orderBy('submittedAt')
      .limit(SUBMISSION_PAGE_SIZE);
    if (after !== null) query = query.startAfter(after);
    const page = await query.get();
    if (page.empty) {
      exhausted = true;
      break;
    }
    after = page.docs[page.docs.length - 1] ?? null;

    for (const docSnap of page.docs) {
      if (
        summary.scanned >= MAX_STRAGGLERS_SCANNED_PER_RUN ||
        summary.retried >= MAX_SUBMISSIONS_PER_RUN
      ) {
        break scan;
      }
      const data = (docSnap.data() ?? {}) as Record<string, unknown>;
      next = {
        path: docSnap.ref.path,
        submittedAt:
          typeof data.submittedAt === 'number' ? data.submittedAt : null,
      };
      const sessionRef = docSnap.ref.parent.parent;
      if (!sessionRef || sessionRef.parent.id !== SESSIONS_COLLECTION) continue;
      summary.scanned++;
      const settled = await settleUnarchivable(
        docSnap,
        sessionRef.id,
        data
      ).catch(() => false);
      if (settled) {
        summary.settled++;
        continue;
      }
      if (typeof data.storagePath !== 'string') continue;
      if (!data.storagePath.startsWith(`${ACTIVITY_WALL_MEDIA_ROOT}/`)) {
        continue;
      }
      if (data.status === 'pending') continue;
      if (!isStuckSubmission(data, now)) continue;
      summary.retried++;
      try {
        await deps.archiveOne({
          sessionId: sessionRef.id,
          submissionId: docSnap.id,
        });
        summary.recovered++;
      } catch {
        summary.stillStuck++;
      }
    }

    if (page.size < SUBMISSION_PAGE_SIZE) {
      exhausted = true;
      break;
    }
  }
  if (exhausted) next = { path: '', submittedAt: null };
  if (next.path !== saved.path) {
    await db
      .collection(CLEANUP_QUEUE_COLLECTION)
      .doc(STRAGGLER_CURSOR_DOC)
      .set(next);
  }
}

async function enqueueLegacyCleanupFlags(
  db: Firestore,
  deps: WallSweepDeps,
  runStart: number
): Promise<void> {
  const cursorRef = db
    .collection(CLEANUP_QUEUE_COLLECTION)
    .doc(BACKFILL_CURSOR_DOC);
  const saved: unknown = (await cursorRef.get()).data()?.after;
  let cursor: admin.firestore.DocumentSnapshot | null = null;
  if (typeof saved === 'string' && saved) {
    const snap = await db.doc(saved).get();
    if (snap.exists) cursor = snap;
  }
  let lastDone = cursor ? cursor.ref.path : '';
  for (let pages = 0; pages < MAX_BACKFILL_PAGES; pages++) {
    let query = db
      .collectionGroup(SUBMISSIONS_COLLECTION)
      .where('storageCleanupPending', '==', true)
      .limit(SUBMISSION_PAGE_SIZE);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    const last = page.docs[page.docs.length - 1];
    for (const docSnap of page.docs) {
      if (deps.now() - runStart >= CLEANUP_BUDGET_MS) {
        await cursorRef.set({ after: lastDone }, { merge: true });
        return;
      }
      const sessionRef = docSnap.ref.parent.parent;
      if (sessionRef && sessionRef.parent.id === SESSIONS_COLLECTION) {
        await enqueueStorageCleanup(docSnap.ref);
      }
      lastDone = docSnap.ref.path;
    }
    if (!last || page.size < SUBMISSION_PAGE_SIZE) {
      await cursorRef.set({ after: '' }, { merge: true });
      return;
    }
    cursor = last;
  }
  if (cursor) await cursorRef.set({ after: cursor.ref.path }, { merge: true });
}

async function retryStorageCleanup(
  db: Firestore,
  deps: WallSweepDeps,
  summary: WallSweepSummary
): Promise<void> {
  const runStart = deps.now();
  await enqueueLegacyCleanupFlags(db, deps, runStart);
  for (
    let pages = 0;
    pages < MAX_CLEANUP_PAGES &&
    summary.cleanupRetried < MAX_CLEANUP_RETRIES_PER_RUN;
    pages++
  ) {
    const page = await db
      .collection(CLEANUP_QUEUE_COLLECTION)
      .orderBy('attemptedAt')
      .endBefore(runStart)
      .limit(SUBMISSION_PAGE_SIZE)
      .get();
    if (page.empty) break;

    for (const queued of page.docs) {
      if (summary.cleanupRetried >= MAX_CLEANUP_RETRIES_PER_RUN) return;
      if (deps.now() - runStart >= CLEANUP_BUDGET_MS) return;
      const entry = (queued.data() ?? {}) as Record<string, unknown>;
      if (entry.kind === 'project') {
        await retryProjectCleanup(db, deps, summary, queued.ref, entry);
        continue;
      }
      const sessionId =
        typeof entry.sessionId === 'string' ? entry.sessionId : '';
      const submissionId =
        typeof entry.submissionId === 'string' ? entry.submissionId : '';
      if (!sessionId || !submissionId) {
        await queued.ref.delete().catch(() => undefined);
        continue;
      }
      summary.cleanupRetried++;
      try {
        const modernObjects = await deps.listObjects(
          `${ACTIVITY_WALL_MEDIA_ROOT}/${sessionId}/${submissionId}/`
        );
        const legacyCandidates = await deps.listObjects(
          `${LEGACY_ACTIVITY_WALL_MEDIA_ROOT}/${sessionId}/`
        );
        const legacyObjects = legacyCandidates.filter(
          (object) =>
            parseMediaObjectName(object.name)?.submissionId === submissionId
        );
        for (const object of [...modernObjects, ...legacyObjects]) {
          await deps.deleteObject(object.name);
        }
        await db
          .collection(SESSIONS_COLLECTION)
          .doc(sessionId)
          .collection(SUBMISSIONS_COLLECTION)
          .doc(submissionId)
          .update({
            storageCleanupPending: admin.firestore.FieldValue.delete(),
          })
          .catch(() => undefined);
        await queued.ref.delete();
        summary.cleanupCleared++;
      } catch {
        await queued.ref
          .set({ attemptedAt: deps.now() }, { merge: true })
          .catch(() => undefined);
      }
    }

    if (page.size < SUBMISSION_PAGE_SIZE) break;
  }
}

const isIdSegment = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && !v.includes('/');

async function retryProjectCleanup(
  db: Firestore,
  deps: WallSweepDeps,
  summary: WallSweepSummary,
  queuedRef: admin.firestore.DocumentReference,
  entry: Record<string, unknown>
): Promise<void> {
  const { runId, groupId, uploadId } = entry;
  if (!isIdSegment(runId) || !isIdSegment(groupId) || !isIdSegment(uploadId)) {
    await queuedRef.delete().catch(() => undefined);
    return;
  }
  summary.cleanupRetried++;
  try {
    const objects = await deps.listObjects(
      `${PROJECT_UPLOADS_ROOT}/${runId}/${groupId}/${uploadId}/`
    );
    for (const object of objects) await deps.deleteObject(object.name);
    await db
      .collection(RUNS_COLLECTION)
      .doc(runId)
      .collection(GROUPS_COLLECTION)
      .doc(groupId)
      .collection(UPLOADS_COLLECTION)
      .doc(uploadId)
      .update({ storageCleanupPending: admin.firestore.FieldValue.delete() })
      .catch(() => undefined);
    await queuedRef.delete();
    summary.cleanupCleared++;
  } catch {
    await queuedRef
      .set({ attemptedAt: deps.now() }, { merge: true })
      .catch(() => undefined);
  }
}

async function sweepOrphanedObjects(
  db: Firestore,
  deps: WallSweepDeps,
  summary: WallSweepSummary,
  now: number
): Promise<void> {
  for (const root of [
    ACTIVITY_WALL_MEDIA_ROOT,
    LEGACY_ACTIVITY_WALL_MEDIA_ROOT,
  ]) {
    const objects = await deps.listObjects(`${root}/`);
    for (const object of objects) {
      summary.objectsScanned++;
      const parsed = parseMediaObjectName(object.name);
      if (!parsed?.sessionId || !parsed.submissionId) continue;
      const ref = db
        .collection(SESSIONS_COLLECTION)
        .doc(parsed.sessionId)
        .collection(SUBMISSIONS_COLLECTION)
        .doc(parsed.submissionId);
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
      if (data && data.storagePath === object.name) {
        await ref
          .set(
            {
              archiveStatus: 'lost',
              archiveError: 'transit object expired',
              storagePath: admin.firestore.FieldValue.delete(),
            },
            { merge: true }
          )
          .catch(() => undefined);
        summary.markedLost++;
      }
    }
  }
}

export interface ListableBucket {
  getFiles(query: {
    prefix: string;
    autoPaginate: boolean;
    maxResults: number;
    pageToken?: string;
  }): Promise<
    [
      Array<{ name: string; metadata?: { timeCreated?: string } }>,
      { pageToken?: string } | null | undefined,
      ...unknown[],
    ]
  >;
}

export async function listBucketObjects(
  bucket: ListableBucket,
  prefix: string
): Promise<StorageObject[]> {
  const objects: StorageObject[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_STORAGE_PAGES; page++) {
    const [files, nextQuery] = await bucket.getFiles({
      prefix,
      autoPaginate: false,
      maxResults: STORAGE_PAGE_SIZE,
      pageToken,
    });
    for (const file of files) {
      const parsed = Date.parse(String(file.metadata?.timeCreated ?? ''));
      objects.push({
        name: file.name,
        createdAt: Number.isFinite(parsed) ? parsed : 0,
      });
    }
    pageToken = nextQuery?.pageToken;
    if (!pageToken) return objects;
  }
  console.warn(
    '[sweepActivityWallArchives] listing page guard hit for prefix',
    prefix
  );
  return objects;
}

export async function runSweepActivityWallArchives(
  db: Firestore,
  deps: WallSweepDeps
): Promise<WallSweepSummary> {
  const now = deps.now();
  const summary: WallSweepSummary = {
    scanned: 0,
    retried: 0,
    recovered: 0,
    stillStuck: 0,
    settled: 0,
    objectsScanned: 0,
    objectsDeleted: 0,
    markedLost: 0,
    cleanupRetried: 0,
    cleanupCleared: 0,
    phaseErrors: [],
  };
  try {
    await retryStragglers(db, deps, summary, now);
  } catch (err) {
    summary.phaseErrors.push(`retryStragglers: ${String(err)}`);
  }
  try {
    await retryStorageCleanup(db, deps, summary);
  } catch (err) {
    summary.phaseErrors.push(`retryStorageCleanup: ${String(err)}`);
  }
  try {
    await sweepOrphanedObjects(db, deps, summary, now);
  } catch (err) {
    summary.phaseErrors.push(`sweepOrphanedObjects: ${String(err)}`);
  }
  return summary;
}

export const sweepActivityWallArchives = onSchedule(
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
    const summary = await runSweepActivityWallArchives(db, {
      archiveOne: async (input) => {
        await archiveActivityWallMediaCore(archiveDeps, input);
      },
      listObjects: (prefix) => listBucketObjects(bucket, prefix),
      deleteObject: async (name) => {
        await bucket.file(name).delete({ ignoreNotFound: true });
      },
      now: () => Date.now(),
    });
    console.log('[sweepActivityWallArchives]', JSON.stringify(summary));
  }
);
