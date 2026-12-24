import { useEffect, useRef } from 'react';
import {
  collection,
  deleteDoc,
  getDocs,
  query,
  where,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { readAllDocsPaged } from '@/utils/firestorePaging';
import type { GoogleDriveService } from '@/utils/googleDriveService';
import { SHARE_SUBCOLLECTIONS } from '@/utils/subShareContent';
import { subShareNamesFileName } from '@/utils/subShareNames';

const SESSION_KEY_PREFIX = 'spart_sub_reconcile_';

interface PersistedGrant {
  email?: string;
  fileId?: string;
  permissionId?: string;
}

interface ReconcileArgs {
  uid: string | null | undefined;
  driveService: GoogleDriveService | null | undefined;
  onPartialFailure?: () => void;
}

export function useReconcileExpiredSubShares({
  uid,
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

    void reconcileExpiredSubShares(uid, driveService)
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
  }, [uid, driveService]);
}

export async function reconcileExpiredSubShares(
  uid: string,
  driveService: GoogleDriveService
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
  const [boardDocs, collectionDocs] = await Promise.all([
    readAllDocsPaged(boardsQuery),
    readAllDocsPaged(collectionsQuery),
  ]);
  const allDocs = [...boardDocs, ...collectionDocs];
  if (allDocs.length === 0) return;

  const now = Date.now();
  const stillReferenced = new Set<string>();
  const expiredDocs: Array<{
    ref: import('firebase/firestore').DocumentReference;
    grants: PersistedGrant[];
    namesFileId?: string;
  }> = [];

  for (const docSnap of allDocs) {
    const data = docSnap.data() as {
      expiresAt?: number;
      driveGrants?: PersistedGrant[];
      namesFileId?: string;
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
      });
    } else {
      for (const g of grants) {
        if (g.fileId && g.permissionId)
          stillReferenced.add(`${g.fileId}:${g.permissionId}`);
      }
    }
  }

  if (expiredDocs.length === 0) return;

  let revoked = 0;
  let failed = 0;
  let deleteFailed = 0;

  for (const { ref, grants, namesFileId } of expiredDocs) {
    let allRevokesOk = true;

    for (const g of grants) {
      if (!g.fileId || !g.permissionId) continue;
      if (stillReferenced.has(`${g.fileId}:${g.permissionId}`)) {
        continue;
      }
      try {
        const perm = await driveService.getPermission(g.fileId, g.permissionId);
        if (!perm) continue;
        if (perm.type !== 'user' || perm.role !== 'reader') {
          console.warn(
            `[reconcileExpiredSubShares] skipping permission ${g.permissionId} on ${g.fileId}: not a user reader grant`
          );
          continue;
        }
        await driveService.deletePermission(g.fileId, g.permissionId);
        revoked += 1;
      } catch (err) {
        allRevokesOk = false;
        failed += 1;
        console.error(
          `[reconcileExpiredSubShares] revoke failed for ${g.email} on ${g.fileId}:`,
          err
        );
      }
    }

    if (allRevokesOk && namesFileId) {
      try {
        const name = await driveService.getFileNameIfExists(namesFileId);
        if (name === subShareNamesFileName(ref.id)) {
          await driveService.trashFile(namesFileId);
        } else if (name !== null) {
          console.warn(
            `[reconcileExpiredSubShares] not trashing ${namesFileId}: not this share's names file`
          );
        }
      } catch (err) {
        allRevokesOk = false;
        failed += 1;
        console.error(
          `[reconcileExpiredSubShares] trashing names file ${namesFileId} failed:`,
          err
        );
      }
    }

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
    // If any revoke failed, leave the doc behind. The throttle won't fire
    // (sweep throws on the next operation OR returns "partial" — see
    // below), so next session will try again; past 7 days the server
    // moves the grants to an admin-only cleanup record and deletes the doc.
  }

  if (failed > 0) {
    console.warn(
      `[reconcileExpiredSubShares] revoked ${revoked} Drive permissions across ${expiredDocs.length} expired shares, ${failed} revoke failures, ${deleteFailed} delete failures (will retry next session)`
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
