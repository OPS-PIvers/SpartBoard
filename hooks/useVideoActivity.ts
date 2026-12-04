/**
 * useVideoActivity hook
 *
 * Manages video activity metadata in Firestore and full activity data in
 * Google Drive. Mirrors the pattern established by useQuiz.ts.
 */

import { useState, useEffect, useCallback } from 'react';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteField,
  deleteDoc,
  query,
  orderBy,
  writeBatch,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useGoogleDrive } from './useGoogleDrive';
import { normalizeVideoActivityQuestions } from '@/utils/videoActivityNormalize';
import {
  VideoActivityData,
  VideoActivityBehaviorSettings,
  VideoActivityMetadata,
  VideoActivityMetadataSyncLinkage,
} from '@/types';
import { QuizDriveService } from '@/utils/quizDriveService';
import {
  MockQuizDriveService,
  QuizDriveLike,
} from '@/utils/mockQuizDriveService';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import {
  publishSyncedVideoActivity,
  pullSyncedVideoActivityContent,
  SyncedVideoActivityVersionConflictError,
} from './useSyncedVideoActivityGroups';
import { SyncedGroupNotParticipantError } from './useSyncedQuizGroups';
import { logError } from '@/utils/logError';
import { noDriveMessage } from '@/utils/viewAsDrive';
import { viewAsDirectSave } from '@/utils/viewAsAudit';
import { useSandboxedVideoActivity } from './useTourSandboxed';
import { syncedPlayback } from '@/utils/videoActivityClip';

// Re-export so consumers can catch the version-conflict error without
// importing from the synced-groups module directly. Mirrors the
// `SyncedQuizVersionConflictError` re-export from `useQuiz.ts`.
export { SyncedVideoActivityVersionConflictError };

const VIDEO_ACTIVITIES_COLLECTION = 'video_activities';

export interface UseVideoActivityResult {
  activities: VideoActivityMetadata[];
  loading: boolean;
  error: string | null;
  /** Save or update an activity (saves JSON to Drive + upserts Firestore metadata). */
  saveActivity: (
    activity: VideoActivityData,
    existingDriveFileId?: string,
    behavior?: VideoActivityBehaviorSettings
  ) => Promise<VideoActivityMetadata>;
  /** Load full activity data from Drive by driveFileId. */
  loadActivityData: (driveFileId: string) => Promise<VideoActivityData>;
  /** Delete an activity from Drive and Firestore. */
  deleteActivity: (activityId: string, driveFileId: string) => Promise<void>;
  /**
   * Duplicate an existing activity. Loads the source's JSON from Drive,
   * mints a new id + Drive file, and writes a fresh metadata doc with a
   * `(Copy)` suffix. The duplicate is standalone — sync linkage is not
   * carried over.
   */
  duplicateActivity: (
    source: VideoActivityMetadata
  ) => Promise<VideoActivityMetadata>;
  /**
   * Patch the synced-group linkage onto an activity's Firestore metadata.
   * Mirrors `useQuiz.attachSyncLinkage`: used by the shared-assignment import
   * flow to mark a freshly-imported activity as participating in a synced
   * group, so future edits publish to the canonical doc.
   */
  attachSyncLinkage: (
    activityId: string,
    linkage: VideoActivityMetadataSyncLinkage
  ) => Promise<void>;
  /** Clear an activity's local sync linkage (only if it still points at `groupId`); leaves the group untouched. */
  detachSyncLinkage: (activityId: string, groupId: string) => Promise<void>;
  /**
   * Reconcile the local Drive replica with the canonical synced group.
   * Mirrors `useQuiz.pullSyncedQuiz`. No-op for unsynced activities.
   * Returns the updated metadata. Used by the editor's auto-pull on
   * `SyncedVideoActivityVersionConflictError`.
   */
  pullSyncedVideoActivity: (
    activityMeta: VideoActivityMetadata
  ) => Promise<VideoActivityMetadata>;
  /** Persist a manual drag order onto each activity's metadata. */
  reorderActivities: (orderedIds: string[]) => Promise<void>;
  /** Create a template Google Sheet for CSV import. */
  createTemplateSheet: (title: string) => Promise<string>;
  /** Is a Drive service available? */
  isDriveConnected: boolean;
}

export const useVideoActivity = (
  userId: string | undefined
): UseVideoActivityResult => {
  const { googleAccessToken, refreshGoogleToken } = useAuth();
  const { isConnected } = useGoogleDrive();
  const [activities, setActivities] = useState<VideoActivityMetadata[]>([]);
  const [loading, setLoading] = useState(!!userId);
  const [error, setError] = useState<string | null>(null);
  const [prevUserId, setPrevUserId] = useState(userId);

  // Adjusting-state-while-rendering: synchronously reset on userId transitions.
  if (prevUserId !== userId) {
    setPrevUserId(userId);
    if (!userId) {
      setActivities([]);
      setLoading(false);
    } else {
      setLoading(true);
    }
  }

  // Real-time listener for activity metadata from Firestore
  useEffect(() => {
    if (!userId) return;

    const q = query(
      collection(db, 'users', userId, VIDEO_ACTIVITIES_COLLECTION),
      orderBy('createdAt', 'desc')
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: VideoActivityMetadata[] = snap.docs.map(
          (d) => d.data() as VideoActivityMetadata
        );
        setActivities(list);
        setLoading(false);
      },
      (err) => {
        console.error('[useVideoActivity] Firestore error:', err);
        setError('Failed to load video activities');
        setLoading(false);
      }
    );

    return unsub;
  }, [userId]);

  const getDriveService = useCallback((): QuizDriveLike => {
    if (isAuthBypass) {
      if (!userId) throw new Error('Not authenticated');
      return new MockQuizDriveService(userId);
    }
    if (!googleAccessToken) {
      throw new Error(
        noDriveMessage(
          'Not connected to Google Drive. Please sign in again to grant access.'
        )
      );
    }
    return new QuizDriveService(googleAccessToken, refreshGoogleToken);
  }, [googleAccessToken, refreshGoogleToken, userId]);

  const saveActivity = useCallback(
    async (
      activity: VideoActivityData,
      existingDriveFileId?: string,
      behavior?: VideoActivityBehaviorSettings
    ): Promise<VideoActivityMetadata> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();
      const updated: VideoActivityData = { ...activity, updatedAt: Date.now() };

      // Read existing metadata so we know whether this activity is part of
      // a synced group and what version we're publishing on top of.
      // Mirrors `useQuiz.saveQuiz`. Without this read, the synced-group
      // publish was missing entirely and any prior `sync` linkage was
      // silently stripped on every save (the metadata object below would
      // overwrite without preserving it). Both gaps broke the Phase 4
      // Sync promise — surfaced by PR review.
      const metaRef = doc(
        db,
        'users',
        userId,
        VIDEO_ACTIVITIES_COLLECTION,
        activity.id
      );
      const existingMetaSnap = await getDoc(metaRef);
      const existingMeta = existingMetaSnap.exists()
        ? (existingMetaSnap.data() as VideoActivityMetadata)
        : null;
      let existingSync = existingMeta?.sync;

      // Preserve-on-omit: when the caller doesn't pass `behavior`, fall back
      // to whatever is already on the metadata doc so we never silently drop
      // a value that was set by a previous save (or pulled from a sync peer).
      const effectiveBehavior: VideoActivityBehaviorSettings | undefined =
        behavior ?? existingMeta?.behavior;

      // Publish to canonical BEFORE writing the Drive replica. If publish
      // throws (peer beat us → SyncedVideoActivityVersionConflictError,
      // network blip), the Drive replica is unchanged and the editor can
      // pull + retry. Once publish succeeds the version invariant
      // guarantees no peer can land between us and the Drive write.
      let nextSyncedVersion: number | undefined = undefined;
      if (existingSync) {
        try {
          const result = await publishSyncedVideoActivity(
            existingSync.groupId,
            {
              title: updated.title,
              youtubeUrl: updated.youtubeUrl,
              questions: updated.questions,
              ...(updated.clip ? { clip: updated.clip } : {}),
              ...(updated.notes ? { notes: updated.notes } : {}),
              expectedVersion: existingSync.lastSyncedVersion,
              uid: userId,
              ...(effectiveBehavior !== undefined
                ? { behavior: effectiveBehavior }
                : {}),
            }
          );
          nextSyncedVersion = result.version;
        } catch (err) {
          // Removed from the group (e.g. left the PLC): keep the edit as a standalone copy.
          if (!(err instanceof SyncedGroupNotParticipantError)) throw err;
          existingSync = undefined;
        }
      }

      // Reuse the quiz drive service — saves JSON to the same Drive folder.
      // Cast to satisfy the method signature (VideoActivityData is
      // structurally compatible with the JSON blob the service writes).
      const driveFileId = await drive.saveQuiz(updated, existingDriveFileId);

      const metadata: VideoActivityMetadata = {
        id: activity.id,
        title: activity.title,
        youtubeUrl: activity.youtubeUrl,
        driveFileId,
        questionCount: activity.questions.length,
        createdAt: activity.createdAt,
        updatedAt: updated.updatedAt,
        // Preserve folder assignment + synced linkage + behavior settings
        // across saves so the editor can't accidentally drop them by
        // re-writing the metadata. Mirrors `useQuiz.saveQuiz`.
        ...(existingMeta?.folderId !== undefined
          ? { folderId: existingMeta.folderId }
          : {}),
        ...(existingMeta?.order !== undefined
          ? { order: existingMeta.order }
          : {}),
        ...(existingSync
          ? {
              sync: {
                groupId: existingSync.groupId,
                lastSyncedVersion:
                  nextSyncedVersion ?? existingSync.lastSyncedVersion,
              },
            }
          : {}),
        ...(effectiveBehavior !== undefined
          ? { behavior: effectiveBehavior }
          : {}),
      };

      await setDoc(metaRef, metadata);

      return metadata;
    },
    [userId, getDriveService]
  );

  const pullSyncedVideoActivity = useCallback(
    async (
      activityMeta: VideoActivityMetadata
    ): Promise<VideoActivityMetadata> => {
      if (!userId) throw new Error('Not authenticated');
      if (!activityMeta.sync) {
        // No-op for unsynced activities.
        return { ...activityMeta };
      }
      const drive = getDriveService();
      const canonical = await pullSyncedVideoActivityContent(
        activityMeta.sync.groupId
      );

      // Overwrite the local Drive replica with the canonical content. We
      // keep the local activity `id` + `createdAt` so the library
      // entry's identity and history don't churn — only the editable
      // surface (title + youtubeUrl + questions) is replaced.
      const now = Date.now();
      // A canonical doc from before synced playback carries no notes key; keep the local clip and notes then.
      const local =
        canonical.notes === undefined
          ? ((await drive
              .loadQuiz(activityMeta.driveFileId)
              .catch(() => null)) as unknown as VideoActivityData | null)
          : null;
      const refreshed: VideoActivityData = {
        id: activityMeta.id,
        title: canonical.title,
        youtubeUrl: canonical.youtubeUrl,
        questions: canonical.questions,
        ...syncedPlayback(canonical, local),
        createdAt: activityMeta.createdAt,
        updatedAt: now,
      };
      const driveFileId = await drive.saveQuiz(
        refreshed,
        activityMeta.driveFileId
      );

      const metadata: VideoActivityMetadata = {
        id: activityMeta.id,
        title: canonical.title,
        youtubeUrl: canonical.youtubeUrl,
        driveFileId,
        questionCount: canonical.questions.length,
        createdAt: activityMeta.createdAt,
        updatedAt: now,
        ...(activityMeta.folderId !== undefined
          ? { folderId: activityMeta.folderId }
          : {}),
        sync: {
          groupId: activityMeta.sync.groupId,
          lastSyncedVersion: canonical.version,
        },
        // Apply the behavior published by the peer — members who pull a
        // peer's edit also get their behavior settings so every participant
        // stays in sync on both content and configuration. Fall back to the
        // local behavior when the canonical doc carries none (e.g. a group
        // minted before behavior was synced) so pulling content never
        // silently wipes a member's own settings.
        ...((canonical.behavior ?? activityMeta.behavior) !== undefined
          ? { behavior: canonical.behavior ?? activityMeta.behavior }
          : {}),
      };
      await setDoc(
        doc(db, 'users', userId, VIDEO_ACTIVITIES_COLLECTION, activityMeta.id),
        metadata
      );
      return metadata;
    },
    [userId, getDriveService]
  );

  const loadActivityData = useCallback(
    async (driveFileId: string): Promise<VideoActivityData> => {
      const drive = getDriveService();
      // loadQuiz returns the raw JSON blob we stored — it is a VideoActivityData
      const raw = (await drive.loadQuiz(
        driveFileId
      )) as unknown as VideoActivityData;
      // Normalize legacy V1 questions (no `type`, no `points`) up to the
      // PR2a shape so consumers can rely on the fields being present.
      return {
        ...raw,
        questions: normalizeVideoActivityQuestions(raw.questions),
      };
    },
    [getDriveService]
  );

  const deleteActivity = useCallback(
    async (activityId: string, driveFileId: string): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();

      await drive.deleteQuizFile(driveFileId).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn('[useVideoActivity] Drive delete warning:', msg);
      });

      await deleteDoc(
        doc(db, 'users', userId, VIDEO_ACTIVITIES_COLLECTION, activityId)
      );
    },
    [userId, getDriveService]
  );

  /**
   * Hand-rolled write (not via `saveActivity`) so we can observe the
   * freshly-created Drive file id and roll it back on Firestore failure
   * — `saveActivity` only surfaces the id on success and would leak an
   * orphan Drive file otherwise. Mirrors the rollback path in
   * `useQuiz.duplicateQuiz`. Preserves `folderId` AND `behavior` from the
   * source, same rationale as `useQuiz.duplicateQuiz`. Reviewer flag from
   * PR #1587.
   */
  const duplicateActivity = useCallback(
    async (source: VideoActivityMetadata): Promise<VideoActivityMetadata> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();
      const sourceData = await loadActivityData(source.driveFileId);
      const now = Date.now();
      const fresh: VideoActivityData = {
        ...sourceData,
        id: crypto.randomUUID(),
        title: suggestDuplicateTitle(sourceData.title || source.title),
        createdAt: now,
        updatedAt: now,
      };
      let createdDriveFileId: string | undefined;
      try {
        // The Drive service is reused from the quiz path — it stores
        // arbitrary JSON, so the cast is structural.
        createdDriveFileId = await drive.saveQuiz(fresh);
        const metadata: VideoActivityMetadata = {
          id: fresh.id,
          title: fresh.title,
          youtubeUrl: fresh.youtubeUrl,
          driveFileId: createdDriveFileId,
          questionCount: fresh.questions.length,
          createdAt: fresh.createdAt,
          updatedAt: fresh.updatedAt,
          // Preserve folder placement on duplicate.
          ...(source.folderId !== undefined
            ? { folderId: source.folderId }
            : {}),
          ...(source.behavior !== undefined
            ? { behavior: source.behavior }
            : {}),
        };
        await setDoc(
          doc(db, 'users', userId, VIDEO_ACTIVITIES_COLLECTION, fresh.id),
          metadata
        );
        return metadata;
      } catch (err) {
        if (createdDriveFileId) {
          try {
            await drive.deleteQuizFile(createdDriveFileId);
          } catch (rollbackErr) {
            logError(
              'useVideoActivity.duplicateActivity.rollback',
              rollbackErr,
              {
                sourceActivityId: source.id,
                orphanDriveFileId: createdDriveFileId,
              }
            );
          }
        }
        throw err;
      }
    },
    [userId, getDriveService, loadActivityData]
  );

  const createTemplateSheet = useCallback(
    async (title: string): Promise<string> => {
      const drive = getDriveService();
      return drive.createVideoActivityTemplate(title);
    },
    [getDriveService]
  );

  const attachSyncLinkage = useCallback(
    async (
      activityId: string,
      linkage: VideoActivityMetadataSyncLinkage
    ): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const metaRef = doc(
        db,
        'users',
        userId,
        VIDEO_ACTIVITIES_COLLECTION,
        activityId
      );
      const snap = await getDoc(metaRef);
      if (!snap.exists()) {
        throw new Error(
          `Cannot attach sync linkage: activity ${activityId} not in library.`
        );
      }
      const existing = snap.data() as VideoActivityMetadata;
      if (
        existing.sync?.groupId === linkage.groupId &&
        existing.sync?.lastSyncedVersion === linkage.lastSyncedVersion
      ) {
        return;
      }
      // Use `updateDoc` with the single mutated field instead of a full
      // `setDoc` overwrite. Spreading `existing` into a new doc body
      // re-runs read-modify-write semantics, which would silently drop
      // any field a concurrent write added between the `getDoc` above
      // and this commit. The early-return guard above already handles
      // the idempotent re-attach case.
      await viewAsDirectSave(metaRef, ['sync'], () =>
        updateDoc(metaRef, {
          sync: {
            groupId: linkage.groupId,
            lastSyncedVersion: linkage.lastSyncedVersion,
          },
        })
      );
    },
    [userId]
  );

  const detachSyncLinkage = useCallback(
    async (activityId: string, groupId: string): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const metaRef = doc(
        db,
        'users',
        userId,
        VIDEO_ACTIVITIES_COLLECTION,
        activityId
      );
      const snap = await getDoc(metaRef);
      if (!snap.exists()) return;
      if ((snap.data() as VideoActivityMetadata).sync?.groupId !== groupId) {
        return;
      }
      await viewAsDirectSave(metaRef, ['sync'], () =>
        updateDoc(metaRef, { sync: deleteField() })
      );
    },
    [userId]
  );

  const reorderActivities = useCallback(
    async (orderedIds: string[]): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const batch = writeBatch(db);
      orderedIds.forEach((id, index) => {
        batch.update(
          doc(db, 'users', userId, VIDEO_ACTIVITIES_COLLECTION, id),
          {
            order: index,
          }
        );
      });
      await batch.commit();
    },
    [userId]
  );

  return useSandboxedVideoActivity({
    activities,
    loading,
    error,
    saveActivity,
    reorderActivities,
    loadActivityData,
    deleteActivity,
    duplicateActivity,
    createTemplateSheet,
    attachSyncLinkage,
    detachSyncLinkage,
    pullSyncedVideoActivity,
    isDriveConnected: isAuthBypass || isConnected,
  });
};
