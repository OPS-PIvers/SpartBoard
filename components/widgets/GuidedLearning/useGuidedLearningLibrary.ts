// The Guided Learning library's load, edit, save, duplicate and delete paths, shared by the widget and the Library page.
import { useCallback, useMemo, useRef, useState } from 'react';
import { doc, updateDoc, writeBatch } from 'firebase/firestore';
import { useTranslation } from 'react-i18next';
import { db } from '@/config/firebase';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type {
  GuidedLearningAssignment,
  GuidedLearningBuildingSetIndex,
  GuidedLearningSet,
  GuidedLearningSetMetadata,
} from '@/types';
import {
  loadBuildingSet,
  type UseGuidedLearningResult,
} from '@/hooks/useGuidedLearning';
import { useLibraryDuplicate } from '@/components/common/library/useLibraryDuplicate';
import { useLibraryDelete } from '@/components/common/library/useLibraryDelete';
import { LIBRARY_ITEM_NOUNS } from '@/components/common/library/useLibraryDeleteConfirm';
import { isSandboxed, isTourSandboxActive } from '@/utils/tourSandbox';
import { SetPrefetchCache } from './utils/setPrefetchCache';
import { normalizeGuidedLearningSet } from './utils/setMigration';
import type { GuidedLearningSaveGuard } from './utils/saveConflict';

export const GL_PERSONAL_COLLECTION = 'guided_learning';

type AddToast = DashboardContextValue['addToast'];

export const useGuidedLearningLibrary = ({
  uid,
  library,
  assignments,
  assignmentsLoading,
  addToast,
}: {
  uid: string | undefined;
  library: UseGuidedLearningResult;
  assignments: GuidedLearningAssignment[];
  assignmentsLoading: boolean;
  addToast: AddToast;
}) => {
  const { t } = useTranslation();
  const {
    sets,
    saveSet,
    loadSetData,
    deleteSet,
    duplicateSet,
    saveBuildingSet,
    deleteBuildingSet,
    duplicateBuildingSet,
    watchSetRevision,
  } = library;

  // Prefetch cache keyed by set id, so rapid card-to-card clicks never race each other.
  const prefetchCacheRef = useRef(new SetPrefetchCache<GuidedLearningSet>());

  // Fetch set data (building sets from Firestore, personal from Drive), deduped through the cache.
  const fetchSetCached = useCallback(
    async (
      setId: string,
      driveFileId?: string,
      buildingEntry?: GuidedLearningBuildingSetIndex
    ): Promise<GuidedLearningSet | null> => {
      if (buildingEntry) {
        return prefetchCacheRef.current.fetch(
          setId,
          () =>
            loadBuildingSet(setId).then((set) => {
              if (!set) throw new Error('This set was deleted.');
              return set;
            }),
          buildingEntry.updatedAt
        );
      }
      if (!driveFileId) return null;
      // Version by the realtime metadata updatedAt so edits elsewhere refetch.
      const version = sets.find((s) => s.id === setId)?.updatedAt;
      return prefetchCacheRef.current.fetch(
        setId,
        () => loadSetData(driveFileId).then(normalizeGuidedLearningSet),
        version
      );
    },
    [loadSetData, sets]
  );

  // Fire-and-forget warmup on card select so Play is instant.
  const prefetchSet = useCallback(
    (
      setId: string,
      driveFileId?: string,
      buildingEntry?: GuidedLearningBuildingSetIndex
    ) => {
      void fetchSetCached(setId, driveFileId, buildingEntry).catch(
        () => undefined
      );
    },
    [fetchSetCached]
  );

  // Silent loader for the library's inline preview (no loading pane).
  const loadSetForPreview = useCallback(
    async (
      setId: string,
      driveFileId?: string,
      buildingEntry?: GuidedLearningBuildingSetIndex
    ): Promise<GuidedLearningSet | null> => {
      try {
        return await fetchSetCached(setId, driveFileId, buildingEntry);
      } catch {
        return null;
      }
    },
    [fetchSetCached]
  );

  const [loadingSet, setLoadingSet] = useState(false);

  // Load set data with the loading pane and an error toast.
  const loadSet = useCallback(
    async (
      setId: string,
      driveFileId?: string,
      buildingEntry?: GuidedLearningBuildingSetIndex
    ): Promise<GuidedLearningSet | null> => {
      if (!buildingEntry && !driveFileId) return null;
      setLoadingSet(true);
      try {
        return await fetchSetCached(setId, driveFileId, buildingEntry);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load set';
        addToast(msg, 'error');
        return null;
      } finally {
        setLoadingSet(false);
      }
    },
    [fetchSetCached, addToast]
  );

  // Publish loads the set without the loading pane, which would unmount the open Publish dialog.
  const loadSetQuietly = useCallback(
    async (
      setId: string,
      driveFileId?: string,
      buildingEntry?: GuidedLearningBuildingSetIndex
    ): Promise<GuidedLearningSet | null> => {
      if (!buildingEntry && !driveFileId) return null;
      try {
        return await fetchSetCached(setId, driveFileId, buildingEntry);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load set';
        addToast(msg, 'error');
        return null;
      }
    },
    [fetchSetCached, addToast]
  );

  // ─── Editing ─────────────────────────────────────────────────────────────
  const [editingSet, setEditingSet] = useState<GuidedLearningSet | null>(null);
  const [editingMeta, setEditingMeta] =
    useState<GuidedLearningSetMetadata | null>(null);
  const editingSetId = editingSet?.id;
  const editingBuilding = editingSet?.isBuilding === true;
  const editingRevisionWatch = useMemo(
    () =>
      editingSetId
        ? watchSetRevision(editingSetId, editingBuilding)
        : undefined,
    [watchSetRevision, editingSetId, editingBuilding]
  );

  /** Loads a set and opens it in the editor; false when it couldn't load. */
  const openEditor = async (
    setId: string,
    driveFileId?: string,
    buildingEntry?: GuidedLearningBuildingSetIndex
  ): Promise<boolean> => {
    if (buildingEntry) {
      const data = await loadSet(setId, undefined, buildingEntry);
      if (!data) return false;
      setEditingSet(data);
      setEditingMeta(null);
      return true;
    }
    const meta = sets.find((s) => s.id === setId) ?? null;
    const data = await loadSet(setId, driveFileId);
    if (!data) return false;
    setEditingSet(data);
    setEditingMeta(meta);
    return true;
  };

  const emptySet = (): GuidedLearningSet => ({
    id: crypto.randomUUID(),
    title: '',
    imageUrls: [],
    steps: [],
    mode: 'structured',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    authorUid: uid,
  });

  const createNew = (building = false) => {
    setEditingSet(building ? { ...emptySet(), isBuilding: true } : emptySet());
    setEditingMeta(null);
  };

  // Building sets go to Firestore only; personal sets go through Drive plus Firestore metadata.
  const handleSave = async (
    set: GuidedLearningSet,
    driveFileId?: string,
    guard?: GuidedLearningSaveGuard
  ) => {
    // Saved content invalidates any prefetched copy.
    prefetchCacheRef.current.invalidate(set.id);
    // The editor autosaves and shows its own save state, so no toast per write.
    if (set.isBuilding) await saveBuildingSet(set, guard);
    else {
      // Adopt what was written. Without this a new set keeps autosaving with no
      // drive file id, so every retitled write orphans another .gl.json file.
      const meta = await saveSet(set, driveFileId, guard);
      setEditingMeta(meta);
    }
  };

  const closeEditor = () => {
    setEditingSet(null);
    setEditingMeta(null);
  };

  const handleEditorFolderChange = editingMeta
    ? async (folderId: string | null) => {
        try {
          // No updatedAt bump: the open editor reads that as an edit elsewhere.
          if (!uid || isSandboxed(editingMeta.id)) return;
          await updateDoc(
            doc(db, 'users', uid, GL_PERSONAL_COLLECTION, editingMeta.id),
            { folderId }
          );
          addToast('Folder updated.', 'success');
        } catch (err) {
          addToast(
            err instanceof Error ? err.message : 'Failed to update folder',
            'error'
          );
        }
      }
    : undefined;

  const handleReorderPersonal = useCallback(
    async (orderedIds: string[]) => {
      if (!uid || isTourSandboxActive()) return;
      const batch = writeBatch(db);
      orderedIds.forEach((id, index) => {
        batch.update(doc(db, 'users', uid, GL_PERSONAL_COLLECTION, id), {
          order: index,
        });
      });
      try {
        await batch.commit();
      } catch (err) {
        console.error('[GuidedLearning] Failed to persist reorder:', err);
        throw err;
      }
    },
    [uid]
  );

  // ─── Duplicate ───────────────────────────────────────────────────────────
  const personalDuplicate = useLibraryDuplicate({
    duplicate: (source: GuidedLearningSetMetadata) => duplicateSet(source),
    addToast,
  });
  const buildingDuplicate = useLibraryDuplicate({
    duplicate: ({ id }: { id: string }) => duplicateBuildingSet(id),
    addToast,
    successMessage: (title) => `Duplicated building set as "${title}".`,
  });

  // ─── Delete ──────────────────────────────────────────────────────────────
  // Deleting a set students are still working on asks first; its files wait for those assignments.
  const openAssignmentIdsFor = (setId: string) =>
    assignments
      .filter((a) => a.setId === setId && a.status === 'active')
      .map((a) => a.id);
  const openAssignmentsDetail = (setIds: string[]) => {
    const openCount = setIds.reduce(
      (sum, id) => sum + openAssignmentIdsFor(id).length,
      0
    );
    return openCount > 0
      ? t('glData.deleteWithOpenAssignments', { count: openCount })
      : undefined;
  };

  const deletePersonalSet = async (
    setId: string,
    driveFileId: string,
    openIds: string[]
  ) => {
    prefetchCacheRef.current.invalidate(setId);
    await deleteSet(setId, driveFileId, openIds);
  };

  const personalDelete = useLibraryDelete<GuidedLearningSetMetadata>({
    noun: LIBRARY_ITEM_NOUNS.guidedLearning,
    titleOf: (meta) => meta.title,
    addToast,
    detail: (metas) => openAssignmentsDetail(metas.map((m) => m.id)),
    notReady: () =>
      assignmentsLoading
        ? 'Still loading assignments. Try again in a moment.'
        : null,
    remove: (meta) =>
      deletePersonalSet(
        meta.id,
        meta.driveFileId,
        openAssignmentIdsFor(meta.id)
      ),
  });
  const buildingDelete = useLibraryDelete<GuidedLearningBuildingSetIndex>({
    noun: { one: 'building set', other: 'building sets' },
    titleOf: (entry) => entry.title,
    addToast,
    detail: (entries) => openAssignmentsDetail(entries.map((e) => e.id)),
    remove: async (entry) => {
      prefetchCacheRef.current.invalidate(entry.id);
      await deleteBuildingSet(entry.id);
    },
  });

  return {
    fetchSetCached,
    prefetchSet,
    loadSetForPreview,
    loadSet,
    loadSetQuietly,
    loadingSet,
    editingSet,
    setEditingSet,
    editingMeta,
    setEditingMeta,
    editingRevisionWatch,
    openEditor,
    createNew,
    handleSave,
    closeEditor,
    handleEditorFolderChange,
    handleReorderPersonal,
    personalDuplicate,
    buildingDuplicate,
    openAssignmentIdsFor,
    deletePersonalSet,
    personalDelete,
    buildingDelete,
  };
};
