import { useEffect, useRef } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import { readAllDocsPaged } from '@/utils/firestorePaging';
import type { GoogleDriveService } from '@/utils/googleDriveService';
import { SHARE_SUBCOLLECTIONS } from '@/utils/subShareContent';
import { subShareNamesFileName } from '@/utils/subShareNames';
import { isSubShareRosterCopyName } from '@/utils/subShareRosterCopies';

const SESSION_KEY_PREFIX = 'spart_sub_reconcile_';

interface PersistedGrant {
  email?: string;
  fileId?: string;
  permissionId?: string;
}

interface ReconcileArgs {
  uid: string | null | undefined;
  email: string | null | undefined;
  driveService: GoogleDriveService | null | undefined;
  onPartialFailure?: () => void;
}

export function useReconcileExpiredSubShares({
  uid,
  email,
  driveService,
  onPartialFailure,
}: ReconcileArgs): void {
  const didRunRef = useRef(false);
  const onPartialFailureRef = useRef(onPartialFailure);
  useEffect(() => {
    onPartialFailureRef.current = onPartialFailure;
  }, [onPartialFailure]);

  useEffect(() => {
    if (!uid || !driveService) return;
    if (didRunRef.current) return;
    didRunRef.current = true;

    const storageKey = `${SESSION_KEY_PREFIX}${uid}`;
    try {
      if (
        typeof window !== 'undefined' &&
        window.sessionStorage.getItem(storageKey)
      ) {
        return;
      }
    } catch {
      // sessionStorage unavailable (private browsing) — the per-mount ref
      // still guards against re-entry within the same component lifecycle.
    }

    void reconcileExpiredSubShares(uid, driveService, email)
      .then(() => {
        try {
          if (typeof window !== 'undefined') {
            window.sessionStorage.setItem(storageKey, '1');
          }
        } catch {
          // ignore — the per-mount ref already prevents duplicate runs.
        }
      })
      .catch((err) => {
        console.error('[useReconcileExpiredSubShares] sweep failed:', err);
        onPartialFailureRef.current?.();
      });
  }, [uid, driveService, email]);
}

interface HostCleanupRecord {
  id: string;
  shareId: string;
  driveGrants: Array<{ fileId: string; permissionId: string }>;
  namesFileId?: string;
}

type CleanupRequest = { op: 'list' } | { op: 'clear'; id: string };
type CleanupResponse = { records?: HostCleanupRecord[]; cleared?: boolean };

const callCleanups = (request: CleanupRequest) =>
  httpsCallable<CleanupRequest, CleanupResponse>(
    functions,
    'subShareCleanupsV1'
  )(request);

const CLEANUP_PENDING_FIELD = 'subShareCleanupsPending';

async function hostHasCleanupRecords(uid: string): Promise<boolean> {
  try {
    const profile = await getDoc(
      doc(db, 'users', uid, 'userProfile', 'profile')
    );
    return profile.exists() && profile.get(CLEANUP_PENDING_FIELD) === true;
  } catch (err) {
    console.warn(
      '[reconcileExpiredSubShares] could not read the cleanup marker:',
      err
    );
    return false;
  }
}

async function listHostCleanupRecords(
  uid: string
): Promise<HostCleanupRecord[]> {
  if (!(await hostHasCleanupRecords(uid))) return [];
  try {
    const { data } = await callCleanups({ op: 'list' });
    return Array.isArray(data?.records) ? data.records : [];
  } catch (err) {
    console.warn(
      '[reconcileExpiredSubShares] could not load cleanup records; the server keeps retrying them:',
      err
    );
    return [];
  }
}

interface RevokeTally {
  revoked: number;
  failed: number;
}

interface DriveAccountCheck {
  driveService: GoogleDriveService;
  signedInEmail: string | null | undefined;
  matches?: Promise<boolean>;
}

function driveAccountIsSignedInUser(
  check: DriveAccountCheck
): Promise<boolean> {
  check.matches ??= check.driveService.getSignedInEmail().then((driveEmail) => {
    const expected = check.signedInEmail?.toLowerCase();
    return !!expected && driveEmail?.toLowerCase() === expected;
  });
  return check.matches;
}

async function trashRosterCopies(
  driveService: GoogleDriveService,
  shareId: string,
  fileIds: Iterable<string>
): Promise<void> {
  for (const fileId of new Set(fileIds)) {
    try {
      const name = await driveService.getFileNameIfExists(fileId);
      if (isSubShareRosterCopyName(name, shareId)) {
        await driveService.trashFile(fileId);
      }
    } catch (err) {
      console.warn(
        `[reconcileExpiredSubShares] class list copy ${fileId} not trashed:`,
        err
      );
    }
  }
}

async function revokeGrantsAndNamesFile(
  account: DriveAccountCheck,
  grants: PersistedGrant[],
  stillReferenced: Set<string>,
  namesFile: { fileId: string; shareId: string } | undefined,
  tally: RevokeTally,
  rosterCopies?: { shareId: string; fileIds: string[] }
): Promise<boolean> {
  const { driveService } = account;
  let allRevokesOk = true;
  for (const g of grants) {
    if (!g.fileId || !g.permissionId) continue;
    if (stillReferenced.has(`${g.fileId}:${g.permissionId}`)) continue;
    try {
      const perm = await driveService.getPermission(g.fileId, g.permissionId);
      if (!perm) {
        if (
          (await driveService.getFileNameIfExists(g.fileId)) === null &&
          !(await driveAccountIsSignedInUser(account))
        ) {
          throw new Error(
            `permission ${g.permissionId} not found and file ${g.fileId} is not readable with a token of another Google account`
          );
        }
        continue;
      }
      if (perm.type !== 'user' || perm.role !== 'reader') {
        console.warn(
          `[reconcileExpiredSubShares] skipping permission ${g.permissionId} on ${g.fileId}: not a user reader grant`
        );
        continue;
      }
      await driveService.deletePermission(g.fileId, g.permissionId);
      tally.revoked += 1;
    } catch (err) {
      allRevokesOk = false;
      tally.failed += 1;
      console.error(
        `[reconcileExpiredSubShares] revoke failed for ${g.permissionId} on ${g.fileId}:`,
        err
      );
    }
  }

  if (allRevokesOk && namesFile) {
    try {
      const name = await driveService.getFileNameIfExists(namesFile.fileId);
      if (name === subShareNamesFileName(namesFile.shareId)) {
        await driveService.trashFile(namesFile.fileId);
      } else if (name !== null) {
        console.warn(
          `[reconcileExpiredSubShares] not trashing ${namesFile.fileId}: not this share's names file`
        );
      }
    } catch (err) {
      allRevokesOk = false;
      tally.failed += 1;
      console.error(
        `[reconcileExpiredSubShares] trashing names file ${namesFile.fileId} failed:`,
        err
      );
    }
  }
  if (allRevokesOk && rosterCopies) {
    await trashRosterCopies(
      driveService,
      rosterCopies.shareId,
      [...grants.map((g) => g.fileId), ...rosterCopies.fileIds].filter(
        (id): id is string => typeof id === 'string' && id.length > 0
      )
    );
  }
  return allRevokesOk;
}

export async function reconcileExpiredSubShares(
  uid: string,
  driveService: GoogleDriveService,
  signedInEmail: string | null | undefined
): Promise<void> {
  const boardsQuery = query(
    collection(db, 'shared_boards'),
    where('originalAuthor', '==', uid),
    where('intendedMode', '==', 'substitute')
  );
  const collectionsQuery = query(
    collection(db, 'shared_collections'),
    where('hostUid', '==', uid),
    where('intendedMode', '==', 'substitute')
  );
  const [boardDocs, collectionDocs, cleanupRecords] = await Promise.all([
    readAllDocsPaged(boardsQuery),
    readAllDocsPaged(collectionsQuery),
    listHostCleanupRecords(uid),
  ]);
  const allDocs = [...boardDocs, ...collectionDocs];

  const now = Date.now();
  const stillReferenced = new Set<string>();
  const expiredDocs: Array<{
    ref: import('firebase/firestore').DocumentReference;
    grants: PersistedGrant[];
    namesFileId?: string;
    rosterFileIds: string[];
  }> = [];

  for (const docSnap of allDocs) {
    const data = docSnap.data() as {
      expiresAt?: number;
      driveGrants?: PersistedGrant[];
      namesFileId?: string;
      sharedRosters?: Array<{ driveFileId?: unknown }>;
    };
    const grants = Array.isArray(data.driveGrants) ? data.driveGrants : [];
    const isExpired = (data.expiresAt ?? 0) <= now;

    if (isExpired) {
      const ownNamesFile =
        docSnap.ref.parent?.id === 'shared_collections' &&
        typeof data.namesFileId === 'string'
          ? data.namesFileId
          : undefined;
      expiredDocs.push({
        ref: docSnap.ref,
        grants,
        ...(ownNamesFile ? { namesFileId: ownNamesFile } : {}),
        rosterFileIds: (Array.isArray(data.sharedRosters)
          ? data.sharedRosters
          : []
        ).flatMap((r) =>
          typeof r?.driveFileId === 'string' ? [r.driveFileId] : []
        ),
      });
    } else {
      for (const g of grants) {
        if (g.fileId && g.permissionId)
          stillReferenced.add(`${g.fileId}:${g.permissionId}`);
      }
    }
  }

  if (expiredDocs.length === 0 && cleanupRecords.length === 0) return;

  const tally: RevokeTally = { revoked: 0, failed: 0 };
  const account: DriveAccountCheck = { driveService, signedInEmail };
  let deleteFailed = 0;

  for (const { ref, grants, namesFileId, rosterFileIds } of expiredDocs) {
    const allRevokesOk = await revokeGrantsAndNamesFile(
      account,
      grants,
      stillReferenced,
      namesFileId ? { fileId: namesFileId, shareId: ref.id } : undefined,
      tally,
      { shareId: ref.id, fileIds: rosterFileIds }
    );

    if (allRevokesOk) {
      try {
        let parentDeletable = true;
        if (ref.parent?.id === 'shared_collections') {
          for (const name of SHARE_SUBCOLLECTIONS) {
            const subSnap = await getDocs(collection(ref, name));
            for (const subDoc of subSnap.docs) {
              try {
                await deleteDoc(subDoc.ref);
              } catch (subErr) {
                console.error(
                  `[reconcileExpiredSubShares] ${name} subdoc delete failed:`,
                  subErr
                );
                parentDeletable = false;
              }
            }
          }
        }
        if (parentDeletable) {
          await deleteDoc(ref);
        } else {
          deleteFailed += 1;
        }
      } catch (err) {
        console.error('[reconcileExpiredSubShares] doc delete failed:', err);
        deleteFailed += 1;
      }
    }
  }

  for (const record of cleanupRecords) {
    const allRevokesOk = await revokeGrantsAndNamesFile(
      account,
      record.driveGrants,
      stillReferenced,
      record.namesFileId
        ? { fileId: record.namesFileId, shareId: record.shareId }
        : undefined,
      tally,
      { shareId: record.shareId, fileIds: [] }
    );
    if (!allRevokesOk) continue;
    try {
      await callCleanups({ op: 'clear', id: record.id });
    } catch (err) {
      console.warn(
        `[reconcileExpiredSubShares] revoked cleanup record ${record.id} but could not clear it; the server clears it next run:`,
        err
      );
    }
  }

  const { revoked, failed } = tally;
  if (failed > 0) {
    console.warn(
      `[reconcileExpiredSubShares] revoked ${revoked} Drive permissions across ${expiredDocs.length} expired shares and ${cleanupRecords.length} cleanup records, ${failed} revoke failures, ${deleteFailed} delete failures (will retry next session)`
    );
    throw new Error(
      `Substitute-share reconciliation partial failure: ${failed} revoke failure(s), ${deleteFailed} delete failure(s)`
    );
  } else if (deleteFailed > 0) {
    console.warn(
      `[reconcileExpiredSubShares] revoked ${revoked} Drive permissions; ${deleteFailed} expired share doc delete(s) failed (grants already revoked — cloud function will reap the orphaned doc(s))`
    );
  }
}
