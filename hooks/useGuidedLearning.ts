import { useCallback, useEffect, useMemo } from 'react';
import {
  collection,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  where,
  runTransaction,
  type DocumentData,
  type DocumentReference,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useGoogleDrive } from './useGoogleDrive';
import {
  GuidedLearningBuildingSetIndex,
  GuidedLearningSet,
  GuidedLearningSetMetadata,
} from '@/types';
import { assertGuidedLearningDocFits } from '@/utils/firestoreDocSize';
import {
  BUILDING_INDEX_CONTROL_IDS,
  BUILDING_INDEX_META_ID,
  buildBuildingIndexEntry,
} from '@/components/widgets/GuidedLearning/utils/buildingIndexEntry';
import { pickThumbnailUrl } from '@/utils/guidedLearningMedia';
import { GuidedLearningDriveService } from '@/utils/guidedLearningDriveService';
import {
  GuidedLearningDriveLike,
  MockGuidedLearningDriveService,
} from '@/utils/mockGuidedLearningDriveService';
import { normalizeGuidedLearningSet } from '@/components/widgets/GuidedLearning/utils/setMigration';
import { withSlideFileRefs } from '@/components/widgets/GuidedLearning/utils/slideMedia';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import { logError } from '@/utils/logError';
import { CLAUDE_REVIEW_FIELD } from '@/utils/claudeReview';
import {
  releaseClosedTombstones,
  releaseDriveFiles,
  writeTombstone,
} from '@/utils/guidedLearningFileRelease';
import {
  GuidedLearningSaveConflictError,
  type GuidedLearningRevisionWatch,
  type GuidedLearningSaveGuard,
  isStaleRevision,
} from '@/components/widgets/GuidedLearning/utils/saveConflict';
import { removedOccurrences } from '@/components/tours/anchorQueue';
import { removeQueueOccurrences } from '@/components/tours/anchorQueueStore';
import {
  readShared,
  type SharedSource,
  useSharedSubscription,
} from './useSharedSubscription';
import { noDriveMessage } from '@/utils/viewAsDrive';
import { useSandboxedGuidedLearning } from './useTourSandboxed';
import { isTourSandboxActive } from '@/utils/tourSandbox';
import { sessionDistrictStamp } from '@/utils/sessionDistrict';

const GL_COLLECTION = 'guided_learning';
const releasedTombstoneUsers = new Set<string>();
const BUILDING_GL_COLLECTION = 'building_guided_learning';
const BUILDING_GL_INDEX_COLLECTION = 'building_guided_learning_index';

interface PersonalSetsState {
  sets: GuidedLearningSetMetadata[];
  loading: boolean;
  error: string | null;
}

const personalSetsSource: SharedSource<PersonalSetsState> = {
  id: 'gl-personal-sets',
  initial: { sets: [], loading: true, error: null },
  start: (userId, update) =>
    onSnapshot(
      query(
        collection(db, 'users', userId, GL_COLLECTION),
        orderBy('createdAt', 'desc')
      ),
      (snap) =>
        update(() => ({
          sets: snap.docs.map((d) => d.data() as GuidedLearningSetMetadata),
          loading: false,
          error: null,
        })),
      (err) => {
        console.error('[useGuidedLearning] Firestore error:', err);
        update((prev) => ({
          ...prev,
          loading: false,
          error: 'Failed to load guided learning sets',
        }));
      }
    ),
};

interface BuildingIndexState {
  buildingSets: GuidedLearningBuildingSetIndex[];
  loading: boolean;
}

const otherDistrict = (data: DocumentData): boolean => {
  const orgId: unknown = data.orgId;
  return typeof orgId === 'string' && orgId !== '' && orgId !== 'orono';
};

const buildingIndexSource: SharedSource<BuildingIndexState> = {
  id: 'gl-building-index',
  initial: { buildingSets: [], loading: true },
  start: (_param, update) => {
    let stopped = false;
    let listUnsub: (() => void) | null = null;
    let metaUnsub: (() => void) | null = null;
    let indexReady: boolean | null = null;
    const listen = (ready: boolean, orgId: string | undefined) => {
      if (ready === indexReady) return;
      indexReady = ready;
      listUnsub?.();
      const coll = collection(
        db,
        ready ? BUILDING_GL_INDEX_COLLECTION : BUILDING_GL_COLLECTION
      );
      listUnsub = onSnapshot(
        orgId
          ? query(coll, where('orgId', '==', orgId))
          : query(coll, orderBy('createdAt', 'desc')),
        (snap) => {
          const buildingSets = snap.docs.flatMap((d) => {
            if (BUILDING_INDEX_CONTROL_IDS.has(d.id)) return [];
            if (!orgId && otherDistrict(d.data())) return [];
            if (ready) return [d.data() as GuidedLearningBuildingSetIndex];
            const entry = buildBuildingIndexEntry(d.id, d.data());
            return entry ? [entry] : [];
          });
          if (orgId) buildingSets.sort((a, b) => b.createdAt - a.createdAt);
          update(() => ({ buildingSets, loading: false }));
        },
        (err) => {
          console.error('[useGuidedLearning] Building sets error:', err);
          update((prev) => ({ ...prev, loading: false }));
        }
      );
    };
    void sessionDistrictStamp().then(({ orgId }) => {
      if (stopped) return;
      metaUnsub = onSnapshot(
        doc(db, BUILDING_GL_INDEX_COLLECTION, BUILDING_INDEX_META_ID),
        (snap) => listen(snap.exists(), orgId),
        (err) => {
          if (!orgId)
            console.error('[useGuidedLearning] Index marker error:', err);
          listen(false, orgId);
        }
      );
    });
    return () => {
      stopped = true;
      metaUnsub?.();
      listUnsub?.();
    };
  },
};

const buildingIndexKey = (uid: string | undefined): string | null =>
  uid ?? null;

export const useLiveTourSetIds = (): ReadonlySet<string> => {
  const { user } = useAuth();
  const { buildingSets } = useSharedSubscription(
    buildingIndexSource,
    buildingIndexKey(user?.uid)
  );
  return useMemo(
    () => new Set(buildingSets.filter((e) => e.hasLiveTour).map((e) => e.id)),
    [buildingSets]
  );
};

export interface UseGuidedLearningResult {
  sets: GuidedLearningSetMetadata[];
  buildingSets: GuidedLearningBuildingSetIndex[];
  loading: boolean;
  buildingLoading: boolean;
  error: string | null;
  isDriveConnected: boolean;
  saveSet: (
    set: GuidedLearningSet,
    existingDriveFileId?: string,
    guard?: GuidedLearningSaveGuard
  ) => Promise<GuidedLearningSetMetadata>;
  loadSetData: (driveFileId: string) => Promise<GuidedLearningSet>;
  deleteSet: (
    setId: string,
    driveFileId: string,
    openAssignmentIds?: string[]
  ) => Promise<void>;
  duplicateSet: (
    source: GuidedLearningSetMetadata
  ) => Promise<GuidedLearningSetMetadata>;
  saveBuildingSet: (
    set: GuidedLearningSet,
    guard?: GuidedLearningSaveGuard
  ) => Promise<void>;
  deleteBuildingSet: (setId: string) => Promise<void>;
  watchSetRevision: (
    setId: string,
    building: boolean
  ) => GuidedLearningRevisionWatch;
  duplicateBuildingSet: (setId: string) => Promise<GuidedLearningSet>;
}

export const useGuidedLearning = (
  userId: string | undefined
): UseGuidedLearningResult => {
  const { googleAccessToken, refreshGoogleToken, isAdmin, user } = useAuth();
  const { isConnected } = useGoogleDrive();
  const personal = useSharedSubscription(personalSetsSource, userId ?? null);
  const buildingKey = buildingIndexKey(user?.uid);
  const building = useSharedSubscription(buildingIndexSource, buildingKey);
  const sets = personal.sets;
  const loading = userId ? personal.loading : false;
  const error = personal.error;
  const buildingSets = building.buildingSets;
  const buildingLoading = buildingKey ? building.loading : false;

  const driveService = useMemo((): GuidedLearningDriveLike | null => {
    if (isAuthBypass) {
      return userId ? new MockGuidedLearningDriveService(userId) : null;
    }
    return googleAccessToken
      ? new GuidedLearningDriveService(googleAccessToken, refreshGoogleToken)
      : null;
  }, [googleAccessToken, refreshGoogleToken, userId]);

  const getDriveService = useCallback((): GuidedLearningDriveLike => {
    if (driveService) return driveService;
    if (isAuthBypass) throw new Error('Not authenticated');
    throw new Error(
      noDriveMessage(
        'Not connected to Google Drive. Please sign in again to grant access.'
      )
    );
  }, [driveService]);

  const saveSet = useCallback(
    async (
      set: GuidedLearningSet,
      existingDriveFileId?: string,
      guard?: GuidedLearningSaveGuard
    ): Promise<GuidedLearningSetMetadata> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();
      const metaRef = doc(db, 'users', userId, GL_COLLECTION, set.id);
      const personalConflict = (stored: DocumentData) =>
        new GuidedLearningSaveConflictError(async () => {
          const latest = normalizeGuidedLearningSet(
            await drive.loadSet(String(stored.driveFileId))
          );
          const revision: unknown = stored.updatedAt;
          return {
            set: latest,
            updatedAt:
              typeof revision === 'number' ? revision : latest.updatedAt,
          };
        });
      if (guard) {
        const before = (await getDoc(metaRef)).data();
        if (before && isStaleRevision(before, guard))
          throw personalConflict(before);
      }
      const updatedSet: GuidedLearningSet = withSlideFileRefs(
        normalizeGuidedLearningSet({
          ...set,
          updatedAt: guard ? set.updatedAt : Date.now(),
        })
      );

      const driveFileId = await drive.saveSet(updatedSet, existingDriveFileId);

      const metadata: GuidedLearningSetMetadata = {
        id: set.id,
        title: set.title,
        description: set.description,
        stepCount: set.steps.length,
        mode: set.mode,
        imageUrl: pickThumbnailUrl(updatedSet),
        driveFileId,
        createdAt: set.createdAt,
        updatedAt: updatedSet.updatedAt,
      };
      if (updatedSet.imagePaths) metadata.imagePaths = updatedSet.imagePaths;
      if (updatedSet.driveFileIds)
        metadata.driveFileIds = updatedSet.driveFileIds;

      const metaWrite = {
        ...metadata,
        description: metadata.description ?? deleteField(),
        imagePaths: metadata.imagePaths ?? deleteField(),
        [CLAUDE_REVIEW_FIELD]: deleteField(),
        movedToHelpCenterAt: deleteField(),
        driveFileIds: metadata.driveFileIds ?? [],
      };
      if (guard) {
        await runTransaction(db, async (tx) => {
          const stored = (await tx.get(metaRef)).data();
          if (stored && isStaleRevision(stored, guard))
            throw personalConflict(stored);
          tx.set(metaRef, metaWrite, { merge: true });
        });
      } else {
        await setDoc(metaRef, metaWrite, { merge: true });
      }

      const existing = readShared(personalSetsSource, userId)?.sets.find(
        (m) => m.id === set.id
      );
      return {
        ...metadata,
        ...(existing?.folderId !== undefined
          ? { folderId: existing.folderId }
          : {}),
        ...(existing?.order !== undefined ? { order: existing.order } : {}),
      };
    },
    [userId, getDriveService]
  );

  const loadSetData = useCallback(
    async (driveFileId: string): Promise<GuidedLearningSet> => {
      const drive = getDriveService();
      const loadedSet = await drive.loadSet(driveFileId);
      return normalizeGuidedLearningSet(loadedSet);
    },
    [getDriveService]
  );

  const deleteSet = useCallback(
    async (
      setId: string,
      driveFileId: string,
      openAssignmentIds: string[] = []
    ): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();
      const metaRef = doc(db, 'users', userId, GL_COLLECTION, setId);
      const meta = (await getDoc(metaRef)).data() as
        Partial<GuidedLearningSetMetadata> | undefined;
      const driveFileIds = Array.isArray(meta?.driveFileIds)
        ? meta.driveFileIds
        : [];
      if (openAssignmentIds.length > 0) {
        await writeTombstone(userId, {
          setId,
          storagePaths: Array.isArray(meta?.imagePaths) ? meta.imagePaths : [],
          driveFileIds,
          assignmentIds: openAssignmentIds,
          createdAt: Date.now(),
        });
      }

      await drive.deleteSetFile(driveFileId).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn('[useGuidedLearning] Drive delete warning:', msg);
      });

      await deleteDoc(metaRef);

      if (openAssignmentIds.length === 0 && driveFileIds.length > 0) {
        await releaseDriveFiles(
          {
            uid: userId,
            candidates: driveFileIds,
            excludeSetId: setId,
            isAdmin: isAdmin === true,
            loadSet: (id) => drive.loadSet(id),
          },
          (id) => drive.deleteSlideFile(id)
        );
      }
    },
    [userId, getDriveService, isAdmin]
  );

  useEffect(() => {
    if (!userId || !driveService || isAdmin === null) return;
    const key = `${userId}:${isAdmin ? 'a' : 't'}`;
    if (releasedTombstoneUsers.has(key)) return;
    releasedTombstoneUsers.add(key);
    void releaseClosedTombstones(
      userId,
      (id) => driveService.deleteSlideFile(id),
      {
        isAdmin,
        loadSet: (id) => driveService.loadSet(id),
      }
    ).catch((err: unknown) => {
      releasedTombstoneUsers.delete(key);
      logError('useGuidedLearning.releaseClosedTombstones', err, { userId });
    });
  }, [userId, driveService, isAdmin]);

  const duplicateSet = useCallback(
    async (
      source: GuidedLearningSetMetadata
    ): Promise<GuidedLearningSetMetadata> => {
      if (!userId) throw new Error('Not authenticated');
      const drive = getDriveService();
      const sourceData = await loadSetData(source.driveFileId);
      const now = Date.now();
      const fresh: GuidedLearningSet = withSlideFileRefs(
        normalizeGuidedLearningSet({
          ...sourceData,
          id: crypto.randomUUID(),
          title: suggestDuplicateTitle(sourceData.title || source.title),
          createdAt: now,
          updatedAt: now,
          // Storage image refs are shared — see hook header doc. If
          // teachers report stale images after a delete, switch this to a
          // deep copy via the storage-clone helper.
        })
      );
      let createdDriveFileId: string | undefined;
      try {
        createdDriveFileId = await drive.saveSet(fresh);
        const metadata: GuidedLearningSetMetadata = {
          id: fresh.id,
          title: fresh.title,
          description: fresh.description,
          stepCount: fresh.steps.length,
          mode: fresh.mode,
          imageUrl: pickThumbnailUrl(fresh),
          driveFileId: createdDriveFileId,
          createdAt: fresh.createdAt,
          updatedAt: fresh.updatedAt,
          ...(fresh.imagePaths ? { imagePaths: fresh.imagePaths } : {}),
          driveFileIds: fresh.driveFileIds ?? [],
          ...(source.folderId !== undefined
            ? { folderId: source.folderId }
            : {}),
        };
        await setDoc(
          doc(db, 'users', userId, GL_COLLECTION, fresh.id),
          metadata
        );
        return metadata;
      } catch (err) {
        if (createdDriveFileId) {
          try {
            await drive.deleteSetFile(createdDriveFileId);
          } catch (rollbackErr) {
            logError('useGuidedLearning.duplicateSet.rollback', rollbackErr, {
              sourceSetId: source.id,
              orphanDriveFileId: createdDriveFileId,
            });
          }
        }
        throw err;
      }
    },
    [userId, getDriveService, loadSetData]
  );

  const saveBuildingSet = useCallback(
    async (
      set: GuidedLearningSet,
      guard?: GuidedLearningSaveGuard
    ): Promise<void> => {
      if (!isAdmin) throw new Error('Admin access required');
      await saveBuildingSetDoc(set, guard);
    },
    [isAdmin]
  );

  const duplicateBuildingSet = useCallback(
    async (setId: string): Promise<GuidedLearningSet> => {
      if (!isAdmin) throw new Error('Admin access required');
      if (!userId) throw new Error('Not authenticated');
      const source = await loadBuildingSet(setId);
      if (!source) throw new Error('Set not found');
      const now = Date.now();
      const { orgId: _sourceOrg, ...rest } = source as DistrictSet;
      const fresh: GuidedLearningSet = normalizeGuidedLearningSet({
        ...rest,
        ...(await sessionDistrictStamp()),
        id: crypto.randomUUID(),
        title: suggestDuplicateTitle(source.title),
        isBuilding: true,
        authorUid: userId,
        createdAt: now,
        updatedAt: now,
      });
      assertGuidedLearningDocFits(
        `${BUILDING_GL_COLLECTION}/${fresh.id}`,
        fresh
      );
      if (!isTourSandboxActive())
        await setDoc(doc(db, BUILDING_GL_COLLECTION, fresh.id), fresh);
      return fresh;
    },
    [isAdmin, userId]
  );

  const watchSetRevision = useCallback(
    (setId: string, building: boolean): GuidedLearningRevisionWatch =>
      (onRevision) => {
        if (!building && !userId) return () => undefined;
        const ref = building
          ? doc(db, BUILDING_GL_COLLECTION, setId)
          : doc(db, 'users', userId as string, GL_COLLECTION, setId);
        return onSnapshot(
          ref,
          (snap) => {
            const data = snap.data();
            if (!data || snap.metadata.hasPendingWrites) return;
            const updatedAt: unknown = data.updatedAt;
            if (typeof updatedAt !== 'number') return;
            onRevision({
              updatedAt,
              byClaude: data.claudeEditedAt === updatedAt,
              loadLatest: async () => ({
                set: normalizeGuidedLearningSet(
                  building
                    ? (data as GuidedLearningSet)
                    : await getDriveService().loadSet(String(data.driveFileId))
                ),
                updatedAt,
              }),
            });
          },
          (err) => console.warn('[GuidedLearning] revision watch failed', err)
        );
      },
    [userId, getDriveService]
  );

  const deleteBuildingSet = useCallback(
    async (setId: string): Promise<void> => {
      if (!isAdmin) throw new Error('Admin access required');
      await deleteDoc(
        doc(db, BUILDING_GL_COLLECTION, setId, 'review', 'current')
      ).catch((err: unknown) =>
        console.warn('[GuidedLearning] review doc delete failed', err)
      );
      await deleteDoc(doc(db, BUILDING_GL_COLLECTION, setId));
    },
    [isAdmin]
  );

  return useSandboxedGuidedLearning({
    sets,
    buildingSets,
    loading,
    buildingLoading,
    error,
    isDriveConnected: isAuthBypass || isConnected,
    saveSet,
    loadSetData,
    deleteSet,
    duplicateSet,
    duplicateBuildingSet,
    saveBuildingSet,
    deleteBuildingSet,
    watchSetRevision,
  });
};

type DistrictSet = GuidedLearningSet & { orgId?: unknown };

const withDistrict = (
  set: GuidedLearningSet,
  stored: DocumentData | undefined | 'unread',
  stamp: { orgId?: string }
): GuidedLearningSet => {
  if (stored === 'unread') return set;
  const { orgId: _incoming, ...rest } = set as DistrictSet;
  if (!stored) return { ...rest, ...stamp };
  const kept: unknown = stored.orgId;
  return kept === undefined ? rest : ({ ...rest, orgId: kept } as DistrictSet);
};

const writeBuildingSet = async (
  ref: DocumentReference,
  set: GuidedLearningSet,
  guard: GuidedLearningSaveGuard | undefined
): Promise<GuidedLearningSet | undefined> => {
  const stamp = await sessionDistrictStamp();
  if (!guard) {
    let stored: GuidedLearningSet | undefined | 'unread';
    try {
      const snap = await getDoc(ref);
      stored = snap.exists() ? (snap.data() as GuidedLearningSet) : undefined;
    } catch {
      stored = 'unread';
    }
    await setDoc(ref, withDistrict(set, stored, stamp));
    return stored === 'unread' ? undefined : stored;
  }
  let previous: GuidedLearningSet | undefined;
  await runTransaction(db, async (tx) => {
    const stored = (await tx.get(ref)).data();
    previous = stored as GuidedLearningSet | undefined;
    if (stored && isStaleRevision(stored, guard)) {
      const latest = normalizeGuidedLearningSet(stored as GuidedLearningSet);
      throw new GuidedLearningSaveConflictError(() =>
        Promise.resolve({ set: latest, updatedAt: latest.updatedAt })
      );
    }
    tx.set(ref, withDistrict(set, stored, stamp));
  });
  return previous;
};

export const saveBuildingSetDoc = async (
  set: GuidedLearningSet,
  guard?: GuidedLearningSaveGuard
): Promise<void> => {
  const updatedSet: GuidedLearningSet = {
    ...withSlideFileRefs(normalizeGuidedLearningSet(set)),
    isBuilding: true,
    updatedAt: guard ? set.updatedAt : Date.now(),
  };
  assertGuidedLearningDocFits(
    `${BUILDING_GL_COLLECTION}/${set.id}`,
    updatedSet
  );
  const previous = await writeBuildingSet(
    doc(db, BUILDING_GL_COLLECTION, set.id),
    updatedSet,
    guard
  );
  const removed = removedOccurrences(previous, updatedSet);
  if (removed.length > 0) void removeQueueOccurrences(removed);
};

export const loadBuildingSet = async (
  setId: string
): Promise<GuidedLearningSet | null> => {
  const snap = await getDoc(doc(db, BUILDING_GL_COLLECTION, setId));
  if (!snap.exists()) return null;
  return normalizeGuidedLearningSet(snap.data() as GuidedLearningSet);
};

export const setHelpCenterFlag = (
  setId: string,
  helpCenter: boolean
): Promise<void> =>
  updateDoc(doc(db, BUILDING_GL_COLLECTION, setId), {
    helpCenter,
    updatedAt: Date.now(),
  });

export const markHelpCenterSets = async (
  setIds: readonly string[]
): Promise<void> => {
  await Promise.all(
    setIds.map((setId) =>
      updateDoc(doc(db, BUILDING_GL_COLLECTION, setId), {
        helpCenter: true,
        updatedAt: Date.now(),
      })
    )
  );
};
