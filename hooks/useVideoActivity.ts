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

export { SyncedVideoActivityVersionConflictError };

const VIDEO_ACTIVITIES_COLLECTION = 'video_activities';

export interface UseVideoActivityResult {
  activities: VideoActivityMetadata[];
  loading: boolean;
  error: string | null;
  saveActivity: (
    activity: VideoActivityData,
    existingDriveFileId?: string,
    behavior?: VideoActivityBehaviorSettings
  ) => Promise<VideoActivityMetadata>;
  loadActivityData: (driveFileId: string) => Promise<VideoActivityData>;
  deleteActivity: (activityId: string, driveFileId: string) => Promise<void>;
  duplicateActivity: (
    source: VideoActivityMetadata
  ) => Promise<VideoActivityMetadata>;
  attachSyncLinkage: (
    activityId: string,
    linkage: VideoActivityMetadataSyncLinkage
  ) => Promise<void>;
  detachSyncLinkage: (activityId: string, groupId: string) => Promise<void>;
  pullSyncedVideoActivity: (
    activityMeta: VideoActivityMetadata
  ) => Promise<VideoActivityMetadata>;
  reorderActivities: (orderedIds: string[]) => Promise<void>;
  createTemplateSheet: (title: string) => Promise<string>;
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

  if (prevUserId !== userId) {
    setPrevUserId(userId);
    if (!userId) {
      setActivities([]);
      setLoading(false);
    } else {
      setLoading(true);
    }
  }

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

      const effectiveBehavior: VideoActivityBehaviorSettings | undefined =
        behavior ?? existingMeta?.behavior;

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
          if (!(err instanceof SyncedGroupNotParticipantError)) throw err;
          existingSync = undefined;
        }
      }

      const driveFileId = await drive.saveQuiz(updated, existingDriveFileId);

      const metadata: VideoActivityMetadata = {
        id: activity.id,
        title: activity.title,
        youtubeUrl: activity.youtubeUrl,
        driveFileId,
        questionCount: activity.questions.length,
        createdAt: activity.createdAt,
        updatedAt: updated.updatedAt,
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
        return { ...activityMeta };
      }
      const drive = getDriveService();
      const canonical = await pullSyncedVideoActivityContent(
        activityMeta.sync.groupId
      );

      const now = Date.now();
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
        ...(activityMeta.order !== undefined
          ? { order: activityMeta.order }
          : {}),
        sync: {
          groupId: activityMeta.sync.groupId,
          lastSyncedVersion: canonical.version,
        },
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
      const raw = (await drive.loadQuiz(
        driveFileId
      )) as unknown as VideoActivityData;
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
        createdDriveFileId = await drive.saveQuiz(fresh);
        const metadata: VideoActivityMetadata = {
          id: fresh.id,
          title: fresh.title,
          youtubeUrl: fresh.youtubeUrl,
          driveFileId: createdDriveFileId,
          questionCount: fresh.questions.length,
          createdAt: fresh.createdAt,
          updatedAt: fresh.updatedAt,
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
