/**
 * useGuidedLearning hook
 *
 * - Personal sets: metadata in Firestore, full data in Google Drive
 * - Admin building sets: full data in Firestore /building_guided_learning;
 *   the library lists the server-written /building_guided_learning_index.
 */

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
// Users whose closed tombstones were already released this page load.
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

// A set stamped with a district other than Orono; Orono's list never shows it.
const otherDistrict = (data: DocumentData): boolean => {
  const orgId: unknown = data.orgId;
  return typeof orgId === 'string' && orgId !== '' && orgId !== 'orono';
};

// Listens to the slim index once its _meta marker exists, else derives entries from the full sets.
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
      // Outside Orono the rules list only the caller's district; sorted here to need no composite index.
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
          // Another district can't read Orono's unstamped marker; it lists the full sets instead.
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

// Keyed by account, so signing in to another district in the same tab reopens the list with that district's filter.
const buildingIndexKey = (uid: string | undefined): string | null =>
  uid ?? null;

/** Building sets with a live tour, read from the shared library index; empty until loaded. */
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
  /** Library entries only; fetch the full set with `loadBuildingSet` on Play, Edit or preview. */
  buildingSets: GuidedLearningBuildingSetIndex[];
  loading: boolean;
  buildingLoading: boolean;
  error: string | null;
  isDriveConnected: boolean;
  /** Save or update a personal set (saves to Drive + upserts Firestore metadata) */
  saveSet: (
    set: GuidedLearningSet,
    existingDriveFileId?: string,
    guard?: GuidedLearningSaveGuard
  ) => Promise<GuidedLearningSetMetadata>;
  /** Load full set data from Drive by driveFileId */
  loadSetData: (driveFileId: string) => Promise<GuidedLearningSet>;
  /** Delete a personal set; with open assignments its files are held by a tombstone until they close. */
  deleteSet: (
    setId: string,
    driveFileId: string,
    openAssignmentIds?: string[]
  ) => Promise<void>;
  /**
   * Duplicate a personal set. Loads the source's JSON from Drive, mints
   * a new id + Drive file, and writes a fresh metadata doc with a
   * `(Copy)` title suffix. Firebase Storage image refs are shared with
   * the source — duplicating doesn't re-upload images, which keeps the
   * copy cheap and avoids stale image churn. The duplicate is
   * standalone (no PLC linkage carried over).
   */
  duplicateSet: (
    source: GuidedLearningSetMetadata
  ) => Promise<GuidedLearningSetMetadata>;
  /** Save an admin building set to Firestore */
  saveBuildingSet: (
    set: GuidedLearningSet,
    guard?: GuidedLearningSaveGuard
  ) => Promise<void>;
  /** Delete an admin building set from Firestore */
  deleteBuildingSet: (setId: string) => Promise<void>;
  /** Watches one set's stored revision while an editor has it open. */
  watchSetRevision: (
    setId: string,
    building: boolean
  ) => GuidedLearningRevisionWatch;
  /** Duplicate an admin building set by id into a new doc (Storage refs shared). */
  duplicateBuildingSet: (setId: string) => Promise<GuidedLearningSet>;
}

export const useGuidedLearning = (
  userId: string | undefined
): UseGuidedLearningResult => {
  const { googleAccessToken, refreshGoogleToken, isAdmin, user } = useAuth();
  const { isConnected } = useGoogleDrive();
  // Shared across every GL widget on the board: one listener per collection.
  const personal = useSharedSubscription(personalSetsSource, userId ?? null);
  const buildingKey = buildingIndexKey(user?.uid);
  const building = useSharedSubscription(buildingIndexSource, buildingKey);
  const sets = personal.sets;
  const loading = userId ? personal.loading : false;
  const error = personal.error;
  const buildingSets = building.buildingSets;
  const buildingLoading = buildingKey ? building.loading : false;

  // One service per token, so its folder cache survives across saves.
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
      // Drive can't be transacted, so check the metadata revision before touching it.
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
      // A guarded save keeps the editor's stamp so the editor knows the new revision.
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
      // Mirrored so file cleanup can see which slides a set owns.
      if (updatedSet.imagePaths) metadata.imagePaths = updatedSet.imagePaths;
      if (updatedSet.driveFileIds)
        metadata.driveFileIds = updatedSet.driveFileIds;

      // Merge keeps library-owned fields (folderId, order) the editor never sees.
      const metaWrite = {
        ...metadata,
        description: metadata.description ?? deleteField(),
        imagePaths: metadata.imagePaths ?? deleteField(),
        // A teacher's own save counts as a review.
        [CLAUDE_REVIEW_FIELD]: deleteField(),
        // An edit after a Help Center move keeps the set, whatever the device clock says (H5).
        movedToHelpCenterAt: deleteField(),
        // An empty list marks the set as recorded; absent means saved before ids were kept.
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
      // Written before the delete so the server's cleanup already sees the hold.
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

  // Once per session with a Drive token: free the Drive slides of tombstones whose assignments closed.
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

  /**
   * Hand-rolled write (not via `saveSet`) so we can observe the
   * freshly-created Drive file id and roll it back on Firestore
   * failure — `saveSet` only surfaces the id on success and would
   * leak an orphan Drive file otherwise. Mirrors `useQuiz.duplicateQuiz`.
   * Reviewer flag from PR #1587.
   */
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
          // Listed on the copy too, so cleanup keeps files the two share.
          ...(fresh.imagePaths ? { imagePaths: fresh.imagePaths } : {}),
          driveFileIds: fresh.driveFileIds ?? [],
          // Preserve folder placement on duplicate.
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

  // Re-attributes authorUid to the duplicating admin; Storage refs stay shared.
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
      // A tour's sandbox never writes building sets.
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
      // A live tour's admin-only notes go first: the rules read the set's district.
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

// A stored set keeps its district; a new one takes the caller's (none for Orono); an unread one is left as sent.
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

// Transactional revision check for a building set, resolving to the replaced doc.
const writeBuildingSet = async (
  ref: DocumentReference,
  set: GuidedLearningSet,
  guard: GuidedLearningSaveGuard | undefined
): Promise<GuidedLearningSet | undefined> => {
  const stamp = await sessionDistrictStamp();
  if (!guard) {
    // Best-effort read so unguarded saves (Help Center picker) still prune deleted steps from the anchor queue.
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

// Writes an admin building set; a guarded save keeps the caller's updatedAt as the new revision.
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

// Single shared-set read for surfaces that reference one set by id (Help center guides).
export const loadBuildingSet = async (
  setId: string
): Promise<GuidedLearningSet | null> => {
  const snap = await getDoc(doc(db, BUILDING_GL_COLLECTION, setId));
  if (!snap.exists()) return null;
  return normalizeGuidedLearningSet(snap.data() as GuidedLearningSet);
};

// Moves one building set between the Guided Learning library and the Help Center.
export const setHelpCenterFlag = (
  setId: string,
  helpCenter: boolean
): Promise<void> =>
  // New revision, so an open editor's autosave conflicts instead of undoing the move.
  updateDoc(doc(db, BUILDING_GL_COLLECTION, setId), {
    helpCenter,
    updatedAt: Date.now(),
  });

// Moves building sets out of the Guided Learning library and into the Help Center only.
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
