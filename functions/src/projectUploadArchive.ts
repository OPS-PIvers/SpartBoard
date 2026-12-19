import * as admin from './firebaseAdmin';
import { HttpsError } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import {
  ACTIVITY_WALL_ARCHIVE_SECRETS,
  CLEANUP_QUEUE_COLLECTION,
  MAX_ARCHIVE_ATTEMPTS,
  STREAM_DOWNLOAD_THRESHOLD_BYTES,
  buildArchiveFileName,
  buildDefaultWallArchiveDeps,
  trustedResumeFileId,
  buildDriveUrl,
  claimSubmissionForArchive,
  effectiveArchiveStatus,
  isNeedsConsentError,
  resolveDrivePermission,
  resolveFailedArchiveStatus,
  sanitizeDriveNameSegment,
  type ArchivableType,
  type DrivePermissionValue,
  type WallArchiveDeps,
} from './activityWallArchive';

export const PROJECT_UPLOADS_ROOT = 'project_uploads';
export const RUNS_COLLECTION = 'project_runs';
export const GROUPS_COLLECTION = 'groups';
export const UPLOADS_COLLECTION = 'uploads';
const PROJECTS_DRIVE_FOLDER = 'Projects';

export interface ArchiveProjectUploadRequest {
  runId: string;
  groupId: string;
  uploadId: string;
}

export interface ProjectArchiveResult {
  archiveStatus: 'archived' | 'syncing' | 'skipped';
  driveFileId?: string;
}

export function teacherUidFromRunId(runId: string): string {
  const index = runId.indexOf('_');
  return index <= 0 ? '' : runId.slice(0, index);
}

export function projectIdFromRunId(runId: string): string {
  const index = runId.indexOf('_');
  return index < 0 ? '' : runId.slice(index + 1);
}

export function hasProjectUploadStoragePrefix(
  storagePath: string,
  runId: string,
  groupId: string,
  uploadId: string
): boolean {
  const prefix = `${PROJECT_UPLOADS_ROOT}/${runId}/${groupId}/${uploadId}/`;
  if (!storagePath.startsWith(prefix)) return false;
  const tail = storagePath.slice(prefix.length);
  return tail.length > 0 && !tail.includes('/');
}

export function buildProjectFolderPath(
  runTitle: string,
  runId: string,
  groupName: string
): string {
  const title = sanitizeDriveNameSegment(runTitle) || 'Untitled Project';
  const shortId = projectIdFromRunId(runId).slice(0, 8);
  const group = sanitizeDriveNameSegment(groupName) || 'Group';
  return `${PROJECTS_DRIVE_FOLDER}/${title} (${shortId})/${group}`;
}

export function archivableTypeForMime(mimeType: string): ArchivableType {
  if (mimeType.startsWith('image/')) return 'photo';
  if (mimeType.startsWith('video/')) return 'video';
  return 'file';
}

export function shouldArchiveProjectUpload(
  data: Record<string, unknown> | undefined
): boolean {
  if (!data) return false;
  if (typeof data.storagePath !== 'string' || !data.storagePath) return false;
  if (!data.storagePath.startsWith(`${PROJECT_UPLOADS_ROOT}/`)) return false;
  return effectiveArchiveStatus(data) === 'firebase';
}

export async function enqueueProjectStorageCleanup(
  db: WallArchiveDeps['db'],
  input: ArchiveProjectUploadRequest
): Promise<void> {
  const { runId, groupId, uploadId } = input;
  await db
    .collection(CLEANUP_QUEUE_COLLECTION)
    .doc(`project__${runId}__${groupId}__${uploadId}`)
    .create({ kind: 'project', runId, groupId, uploadId, attemptedAt: 0 })
    .catch(() => undefined);
}

export async function archiveProjectUploadCore(
  deps: WallArchiveDeps,
  input: ArchiveProjectUploadRequest
): Promise<ProjectArchiveResult> {
  const { db } = deps;
  const { runId, groupId, uploadId } = input;

  const teacherUid = teacherUidFromRunId(runId);
  if (!teacherUid) {
    throw new HttpsError('failed-precondition', 'Run has no teacher.');
  }

  const runRef = db.collection(RUNS_COLLECTION).doc(runId);
  const runSnap = await runRef.get();
  if (!runSnap.exists) {
    throw new HttpsError('not-found', 'Project run not found.');
  }
  const run = (runSnap.data() ?? {}) as Record<string, unknown>;
  if (run.teacherUid !== teacherUid) {
    throw new HttpsError('failed-precondition', "Run is not this teacher's.");
  }

  const groupRef = runRef.collection(GROUPS_COLLECTION).doc(groupId);
  const groupSnap = await groupRef.get();
  if (!groupSnap.exists) {
    throw new HttpsError('not-found', 'Project group not found.');
  }
  const group = (groupSnap.data() ?? {}) as Record<string, unknown>;

  const uploadRef = groupRef.collection(UPLOADS_COLLECTION).doc(uploadId);
  const uploadSnap = await uploadRef.get();
  if (!uploadSnap.exists) {
    throw new HttpsError('not-found', 'Upload not found.');
  }
  const upload = (uploadSnap.data() ?? {}) as Record<string, unknown>;
  const storagePath =
    typeof upload.storagePath === 'string' ? upload.storagePath : '';
  if (!hasProjectUploadStoragePrefix(storagePath, runId, groupId, uploadId)) {
    throw new HttpsError('failed-precondition', 'Upload path is not its own.');
  }

  const claim = await claimSubmissionForArchive(db, uploadRef, deps.now());
  if (claim.kind === 'archived') {
    return { archiveStatus: 'archived', driveFileId: claim.driveFileId };
  }
  if (claim.kind === 'skipped') {
    return {
      archiveStatus: claim.archiveStatus === 'syncing' ? 'syncing' : 'skipped',
    };
  }

  const uploadKey = `${RUNS_COLLECTION}/${runId}/${GROUPS_COLLECTION}/${groupId}/${UPLOADS_COLLECTION}/${uploadId}`;
  let driveFileId = await trustedResumeFileId(deps, uploadKey, claim);
  let drivePermissionValue: DrivePermissionValue = 'domain';
  let accessToken = '';

  const writeFailure = async (error: unknown): Promise<boolean> => {
    const message =
      error instanceof Error ? error.message : 'Drive archive failed';
    const needsConsent = isNeedsConsentError(error);
    let gone = false;
    const lost = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(uploadRef);
      if (!fresh.exists) {
        gone = true;
        return false;
      }
      const data = (fresh.data() ?? {}) as Record<string, unknown>;
      const previous =
        typeof data.attemptCount === 'number' ? data.attemptCount : 0;
      const attemptCount = needsConsent ? previous : previous + 1;
      const status = resolveFailedArchiveStatus(attemptCount, false);
      tx.set(
        uploadRef,
        {
          archiveStatus: status,
          archiveError: message.slice(0, 300),
          archiveErrorReason: needsConsent
            ? 'needs-consent'
            : admin.firestore.FieldValue.delete(),
          attemptCount,
          lastAttemptAt: deps.now(),
          archiveStartedAt: admin.firestore.FieldValue.delete(),
          ...(driveFileId ? { driveFileId } : {}),
        },
        { merge: true }
      );
      return status === 'lost';
    });
    if (gone && driveFileId && accessToken) {
      await deps
        .deleteDriveFile(accessToken, driveFileId)
        .catch(() => undefined);
    }
    return lost;
  };

  let mimeType: string;
  try {
    const stat = await deps.statObject(storagePath);
    if (!stat) {
      throw new HttpsError('not-found', 'The uploaded file is gone.');
    }
    mimeType =
      (typeof upload.contentType === 'string' ? upload.contentType : '') ||
      stat.contentType ||
      'application/octet-stream';

    const teacherEmail = await deps.getUserEmail(teacherUid);
    const resolved = resolveDrivePermission('domain', teacherEmail);
    drivePermissionValue = resolved.value;
    accessToken = await deps.getAccessToken(teacherUid);

    if (!driveFileId) {
      const runTitle =
        typeof run.title === 'string' && run.title.trim()
          ? run.title
          : 'Untitled Project';
      const groupName =
        typeof group.name === 'string' && group.name.trim()
          ? group.name
          : 'Group';
      const fileName = buildArchiveFileName(
        uploadId,
        upload.fileName,
        mimeType
      );
      const folderPath = buildProjectFolderPath(runTitle, runId, groupName);

      let driveFile: { id: string };
      if (stat.size > STREAM_DOWNLOAD_THRESHOLD_BYTES) {
        const tempPath = await deps.downloadObjectToTempFile(storagePath);
        try {
          driveFile = await deps.uploadFileToDrive(
            accessToken,
            tempPath,
            mimeType,
            fileName,
            folderPath
          );
        } finally {
          await deps.discardTempFile(tempPath).catch(() => undefined);
        }
      } else {
        driveFile = await deps.uploadToDrive(
          accessToken,
          await deps.downloadObject(storagePath),
          mimeType,
          fileName,
          folderPath
        );
      }
      await deps.recordDriveUpload(uploadKey, driveFile.id).catch(async (e) => {
        await deps
          .deleteDriveFile(accessToken, driveFile.id)
          .catch(() => undefined);
        throw e;
      });
      driveFileId = driveFile.id;
    }

    if (resolved.permission) {
      await deps.setDrivePermission(
        accessToken,
        driveFileId,
        resolved.permission
      );
    }
  } catch (error: unknown) {
    const lost = await writeFailure(error);
    throw toProjectArchiveFailure(error, lost);
  }

  const uploadedId = driveFileId;
  if (!uploadedId) {
    const noIdError = new Error('Drive upload returned no file id.');
    throw toProjectArchiveFailure(noIdError, await writeFailure(noIdError));
  }

  const driveUrl = buildDriveUrl(archivableTypeForMime(mimeType), uploadedId);
  try {
    const written = await db.runTransaction(async (tx) => {
      const snap = await tx.get(uploadRef);
      if (!snap.exists) return false;
      tx.set(
        uploadRef,
        {
          driveFileId: uploadedId,
          driveUrl,
          drivePermission: drivePermissionValue,
          archiveStatus: 'archived',
          archivedAt: deps.now(),
          storagePath: admin.firestore.FieldValue.delete(),
          archiveStartedAt: admin.firestore.FieldValue.delete(),
          archiveError: admin.firestore.FieldValue.delete(),
          archiveErrorReason: admin.firestore.FieldValue.delete(),
        },
        { merge: true }
      );
      return true;
    });
    try {
      await deps.deleteObject(storagePath);
    } catch {
      if (written) {
        await uploadRef
          .set({ storageCleanupPending: true }, { merge: true })
          .catch(() => undefined);
        await enqueueProjectStorageCleanup(db, input);
      }
    }
    if (!written) {
      await deps
        .deleteDriveFile(accessToken, uploadedId)
        .catch(() => undefined);
      return { archiveStatus: 'skipped' };
    }
    return { archiveStatus: 'archived', driveFileId: uploadedId };
  } catch (error: unknown) {
    const lost = await writeFailure(error);
    throw toProjectArchiveFailure(error, lost);
  }
}

function toProjectArchiveFailure(error: unknown, lost: boolean): HttpsError {
  const message =
    error instanceof Error ? error.message : 'Drive archive failed';
  if (!lost) {
    return error instanceof HttpsError
      ? error
      : new HttpsError('internal', message);
  }
  const code = error instanceof HttpsError ? error.code : 'internal';
  return new HttpsError(code, message, { uploadLost: true });
}

async function runTriggerArchive(
  runId: string,
  groupId: string,
  uploadId: string
): Promise<void> {
  try {
    await archiveProjectUploadCore(buildDefaultWallArchiveDeps(), {
      runId,
      groupId,
      uploadId,
    });
  } catch (error) {
    console.error(
      '[projectUploadArchive] archive failed',
      runId,
      groupId,
      uploadId,
      error instanceof Error ? error.message : error
    );
  }
}

export const archiveProjectUploadOnCreate = onDocumentCreated(
  {
    document: `${RUNS_COLLECTION}/{runId}/${GROUPS_COLLECTION}/{groupId}/${UPLOADS_COLLECTION}/{uploadId}`,
    memory: '1GiB' as const,
    timeoutSeconds: 300,
    secrets: ACTIVITY_WALL_ARCHIVE_SECRETS,
  },
  async (event) => {
    const data = event.data?.data();
    if (!shouldArchiveProjectUpload(data)) return;
    await runTriggerArchive(
      event.params.runId,
      event.params.groupId,
      event.params.uploadId
    );
  }
);

export { MAX_ARCHIVE_ATTEMPTS };
