import { useAssignmentPageIntent } from '@/components/libraryPage/assignmentPageIntent';
import React, {
  useState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useEffectEvent,
  lazy,
  Suspense,
} from 'react';
import { deleteDoc, doc } from 'firebase/firestore';
import {
  AssignmentMode,
  WidgetData,
  GuidedLearningConfig,
  GuidedLearningBuildingSetIndex,
  GuidedLearningSet,
  GuidedLearningAssignment,
  RESULTS_PROTECTION_DEFAULTS,
} from '@/types';
import { db } from '@/config/firebase';
import { copyText } from '@/utils/copyText';
import { useDashboard } from '@/context/useDashboard';
import {} from '@/utils/assignTargets';
import { useInSubShare } from '@/hooks/useShareContent';
import { SubShareGuidedLearningWidget } from './SubShareWidget';
import { SharedBoardGuidedLearningView } from './SharedBoardGuidedLearningView';
import {
  SharedBoardItemGate,
  type SharedBoardLocal,
} from '@/components/sharedBoard/SharedBoardItemGate';
import { SharedBoardItemUnavailable } from '@/components/sharedBoard/SharedBoardItemUnavailable';
import { useSharedBoardItemPublisher } from '@/hooks/useSharedBoardItem';
import { guidedLearningShareView } from '@/utils/bundleSubShareContent';
import type { SharedBoardGuidedLearningPayload } from '@/utils/sharedBoardItems';
import { useDialog } from '@/context/useDialog';
import { useAuth } from '@/context/useAuth';
import { useGuidedLearning } from '@/hooks/useGuidedLearning';
import {
  finishPendingMove,
  createHiddenHelpItem,
  HELP_ITEMS_COLLECTION,
  isPendingHelpCenterMove,
  moveSetToHelpCenter,
  type MoveOutcome,
  type MoveSource,
} from '@/utils/helpCenterItems';
import { isSuperAdminActor } from '@/utils/superAdmin';
import { requestOpenHelpCenter } from '@/components/tours/tourState';
import { noteFiledHelpItem } from '@/components/tours/helpCenterReturn';
import { openHelpCenterTourId } from './utils/helpCenterSets';
import { useClaudeReview } from '@/hooks/useClaudeReview';
import { useGuidedLearningSessionTeacher } from '@/hooks/useGuidedLearningSession';
import { useGuidedLearningAssignments } from '@/hooks/useGuidedLearningAssignments';
import { useSetAssignmentTargets } from '@/hooks/useSetAssignmentTargets';
import { guidedLearningLifecycle } from './utils/glClassLifecycle';
import { useFolders } from '@/hooks/useFolders';
import { useBusyIdSet } from '@/hooks/useBusyIdSet';
import { useGuidedLearningLibrary } from './useGuidedLearningLibrary';
import { useGuidedLearningAssignFlow } from './useGuidedLearningAssignFlow';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import {} from '@/components/common/library';
import { PublishScoresModal } from '@/components/common/library/PublishScoresModal';
import {
  assignmentCount,
  runBulkPublish,
  sharedVisibility,
} from '@/components/common/library/assigned/bulkPublish';
import { AssignmentClassesModal } from '@/components/common/library/AssignmentClassesModal';
import {} from '@/utils/openAssignmentClasses';
import { logError } from '@/utils/logError';
import {} from '@/components/common/AssignClassPicker.helpers';
import { mapLegacyClassIdsToRosterIds } from '@/utils/resolveAssignmentTargets';
import {} from '@/utils/studentTargetRef';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { normalizeGuidedLearningSet } from './utils/setMigration';
import { isLiveTourSet } from './utils/liveTour';
import { requestEditTour } from '@/components/tours/editor/tourEditStore';
import { glSetToLiveTour } from './utils/glToLiveTour';
import { useStorage, type GuidedLearningMediaHome } from '@/hooks/useStorage';
import { ImportWizard } from '@/components/common/library/importer/ImportWizard';
import {
  completeImportHandoff,
  takeImportHandoff,
  useImportHandoff,
} from '@/components/import/importHandoff';
import { createGuidedLearningImportAdapter } from './adapters/guidedLearningImportAdapter';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { UNIVERSAL_IMPORT_FEATURE } from '@/utils/import/contract';
import { readPageSource } from '@/utils/import/pageImages';
import { ImportedPagesPreview } from '@/components/common/ImportedPagesPreview';
import {
  buildGlExportFilename,
  defaultImportDestination,
  embedSetImages,
  hasTourBindings,
  prepareImportedSet,
  rehostImportedSetImages,
  type ImportDestination,
} from './utils/glTransfer';
import { ImportDestinationPicker } from './components/ImportDestinationPicker';
import {
  pickThumbnailUrl,
  prepareImageForUpload,
} from '@/utils/guidedLearningMedia';
import { withFrozenAnswerKeys } from './utils/resultsScoring';
import { useTourMaterialEditor } from '@/components/tours/tourMaterials';
import {} from './components/GuidedLearningAssignStepper';
import { tourAttr } from '@/config/tourAnchors';

// Code-split (Phase 5): heavy GL surfaces load on demand, not with the dashboard.
const GuidedLearningManager = lazy(() =>
  import('./components/GuidedLearningManager').then((m) => ({
    default: m.GuidedLearningManager,
  }))
);
const GuidedLearningEditorModal = lazy(() =>
  import('./components/GuidedLearningEditorModal').then((m) => ({
    default: m.GuidedLearningEditorModal,
  }))
);
const GuidedLearningStudio = lazy(() =>
  import('./components/studio/GuidedLearningStudio').then((m) => ({
    default: m.GuidedLearningStudio,
  }))
);
const GuidedLearningPlayer = lazy(() =>
  import('./components/GuidedLearningPlayer').then((m) => ({
    default: m.GuidedLearningPlayer,
  }))
);
const GuidedLearningResults = lazy(() =>
  import('./components/GuidedLearningResults').then((m) => ({
    default: m.GuidedLearningResults,
  }))
);
const GuidedLearningAIGenerator = lazy(() =>
  import('./components/GuidedLearningAIGenerator').then((m) => ({
    default: m.GuidedLearningAIGenerator,
  }))
);

const HELP_MOVE_TOAST: Record<MoveOutcome, string> = {
  flagged: 'Moved to Help Center. It left every building library.',
  removed: 'Moved to Help Center.',
  tagged:
    'Copied to Help Center. Your set leaves the library once students close it.',
  kept: 'Help Center has the earlier copy. Your edited set stays in the library.',
};

const LazySpinner: React.FC = () => (
  <div className="h-full flex items-center justify-center">
    <Loader2
      className="text-indigo-400 animate-spin"
      style={{ width: 'min(32px, 8cqmin)', height: 'min(32px, 8cqmin)' }}
    />
  </div>
);

// Absolute overlay spinner for lazily-loaded modal/dialog surfaces.
const LazyOverlaySpinner: React.FC = () => (
  <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-900/30">
    <Loader2
      className="text-white animate-spin"
      style={{ width: 'min(32px, 8cqmin)', height: 'min(32px, 8cqmin)' }}
    />
  </div>
);

// Visible fixed overlay while the editor modal chunk loads (no dead clicks).
const ModalChunkFallback: React.FC = () => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40">
    <Loader2 className="h-8 w-8 animate-spin text-white" />
  </div>
);

const TeacherGuidedLearningWidget: React.FC<{
  widget: WidgetData;
  /** Set while the viewer's own library stands in for a colleague's set on a shared board. */
  local?: SharedBoardLocal;
}> = ({ widget, local }) => {
  const { updateWidget, addToast, rosters } = useDashboard();
  const { t } = useTranslation();
  const { showConfirm } = useDialog();
  const {
    user,
    isAdmin,
    getAssignmentMode,
    canAccessFeature,
    appSettings,
    orgId,
    roleId,
  } = useAuth();
  const gradebookOn = canAccessFeature('gradebook');
  const { driveService } = useGoogleDrive();
  const slidesImportOn =
    canAccessFeature(UNIVERSAL_IMPORT_FEATURE) &&
    canAccessFeature('import-guided-learning');
  const canEditToursOnBoard = isAdmin === true;
  const canUseAi =
    canAccessFeature('gemini-functions') &&
    canAccessFeature('guided-learning-ai');
  const assignmentMode: AssignmentMode = getAssignmentMode('guidedLearning');
  const rawConfig = widget.config as GuidedLearningConfig;
  // Normalize legacy 'editor' view — the inline editor is removed; use the modal instead
  const config = useMemo<GuidedLearningConfig>(
    () =>
      rawConfig.view === 'editor'
        ? { ...rawConfig, view: 'library' }
        : rawConfig,
    [rawConfig]
  );

  const glLibrary = useGuidedLearning(user?.uid);
  const {
    sets,
    buildingSets,
    loading,
    buildingLoading,
    isDriveConnected,
    loadSetData,
    saveSet,
    saveBuildingSet,
  } = glLibrary;
  // Co-teachers on a shared board read the open set from this copy.
  const boardSet =
    !local && guidedLearningItemView(config)
      ? sets.find((s) => s.id === config.playerSetId)
      : undefined;
  useSharedBoardItemPublisher({
    kind: 'guidedLearning',
    itemId: boardSet?.id,
    title: boardSet?.title ?? '',
    version: boardSet ? String(boardSet.updatedAt) : null,
    build: async () => {
      if (!boardSet) throw new Error('set left the board');
      const data = normalizeGuidedLearningSet(
        await loadSetData(boardSet.driveFileId)
      );
      return {
        set: guidedLearningShareView(boardSet.id, data, boardSet.title),
      };
    },
    stampedOwnerUid: config.playerSetOwnerUid,
    stampOwner: (uid) =>
      updateWidget(widget.id, { config: { playerSetOwnerUid: uid } }),
  });

  const { createSession } = useGuidedLearningSessionTeacher(user?.uid);
  const claudeReview = useClaudeReview('guided_learning');

  const glAssignments = useGuidedLearningAssignments(
    user?.uid,
    canAccessFeature('assignment-page') || canAccessFeature('assigned-tab')
  );
  const {
    assignments,
    loading: assignmentsLoading,
    hasOlder: hasOlderAssignments,
    showOlder: showOlderAssignments,
    archiveAssignment,
    unarchiveAssignment,
    deleteAssignment,
    publishAssignmentScores,
    unpublishAssignmentScores,
    setAssignmentClasses,
  } = glAssignments;
  const { setAssignmentTargets: setTargets } = useSetAssignmentTargets();
  const uid = user?.uid;
  // ASSIGNED_TAB.md D21: the whole-run writes the Assigned tab's class actions drive.
  const classLifecycle = useMemo(
    () =>
      uid
        ? guidedLearningLifecycle(uid, {
            archiveAssignment,
            setAssignmentTargets: setTargets,
          })
        : null,
    [uid, archiveAssignment, setTargets]
  );
  const [assignedFocus, setAssignedFocus] = useState(0);

  const {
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
    closeEditor: closeLibraryEditor,
    handleEditorFolderChange,
    handleReorderPersonal,
    personalDuplicate,
    buildingDuplicate,
    openAssignmentIdsFor,
    deletePersonalSet,
    personalDelete,
    buildingDelete,
  } = useGuidedLearningLibrary({
    uid: user?.uid,
    library: glLibrary,
    assignments,
    assignmentsLoading,
    addToast,
  });

  // Local component state
  const [activeSet, setActiveSet] = useState<GuidedLearningSet | null>(null);
  // Results score against the keys frozen at assign, when the assignment has them.
  const resultsAnswerKeys = assignments.find(
    (a) => a.id === config.resultsSessionId
  )?.answerKeys;
  const resultsSet = useMemo(
    () => activeSet && withFrozenAnswerKeys(activeSet, resultsAnswerKeys),
    [activeSet, resultsAnswerKeys]
  );
  // Session whose set couldn't be loaded, so Results shows an error instead of a stale set.
  const [resultsLoadError, setResultsLoadError] = useState<string | null>(null);
  // The Studio is admin-only until P1-10 retires the classic editor.
  const [classicEditor, setClassicEditor] = useState(false);

  const { folders: glFolders } = useFolders(user?.uid, 'guided_learning');
  // The library a library-launched AI draft lands in; null when closed.
  const [aiLibrary, setAiLibrary] = useState<'personal' | 'building' | null>(
    null
  );
  const helpMoveBusy = useBusyIdSet();
  const tourConvertBusy = useBusyIdSet();
  const [recentSessionIds, setRecentSessionIds] = useState<
    Record<string, string>
  >({});

  // Live ClassLink fetching is no longer performed at assign time; imported
  // ClassLink rosters carry their own `classlinkClassId` metadata so the
  // student SSO gate resolves purely from rosters. Live ClassLink data is
  // reached only via the Classes sidebar's Import dialog.

  // ─── Assign dialog ───────────────────────────────────────────────────────
  const { handleAssign, dialogs: assignDialogs } = useGuidedLearningAssignFlow({
    archive: glAssignments,
    createSession,
    loadSet,
    // Prefer unified roster memory; fall back to legacy ClassLink-sourcedId maps.
    rememberedRosterIds: (setId) => {
      const remembered = config.lastRosterIdsBySetId?.[setId] ?? [];
      if (remembered.length > 0) return remembered;
      const legacyMulti = config.lastClassIdsBySetId?.[setId];
      const legacySingle = config.lastClassIdBySetId?.[setId];
      return mapLegacyClassIdsToRosterIds(
        legacyMulti ?? (legacySingle ? [legacySingle] : undefined),
        rosters
      );
    },
    rememberRosters: (setId, rosterIds) => {
      const nextMap: Record<string, string[]> = {
        ...(config.lastRosterIdsBySetId ?? {}),
      };
      if (rosterIds.length > 0) nextMap[setId] = rosterIds;
      else delete nextMap[setId];
      updateWidget(widget.id, {
        config: { ...config, lastRosterIdsBySetId: nextMap },
      });
    },
    onSessionCreated: (setId, sessionId) =>
      setRecentSessionIds((prev) => ({ ...prev, [setId]: sessionId })),
    // D17: the teacher lands on Assigned with the new row on top.
    onAssigned: () => setAssignedFocus((n) => n + 1),
  });
  // Ephemeral modal state for the per-assignment "Publish Scores" picker.
  // Mirrors the QuizWidget / VideoActivityWidget pattern.
  const [publishingAssignment, setPublishingAssignment] =
    useState<GuidedLearningAssignment | null>(null);
  const [bulkPublishing, setBulkPublishing] = useState<
    GuidedLearningAssignment[] | null
  >(null);
  const [editingClasses, setEditingClasses] =
    useState<GuidedLearningAssignment | null>(null);

  const setView = useCallback(
    (view: GuidedLearningConfig['view']) => {
      updateWidget(widget.id, {
        config: { ...config, view },
      });
    },
    [updateWidget, widget.id, config]
  );

  // Maximize/spotlight portal the window and remount this widget, dropping
  // activeSet while config still says 'player' — reload it from playerSetId.
  const rehydratingSetIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (config.view !== 'player' || activeSet || loading || buildingLoading)
      return;
    const setId = config.playerSetId;
    if (!setId) {
      setView('library');
      return;
    }
    if (rehydratingSetIdRef.current === setId) return;
    rehydratingSetIdRef.current = setId;
    const meta = sets.find((s) => s.id === setId);
    const buildingEntry = buildingSets.find((s) => s.id === setId);
    void loadSet(setId, meta?.driveFileId, buildingEntry).then((loaded) => {
      rehydratingSetIdRef.current = null;
      if (loaded) setActiveSet(loaded);
      else setView('library');
    });
  }, [
    config.view,
    config.playerSetId,
    activeSet,
    loading,
    buildingLoading,
    sets,
    buildingSets,
    loadSet,
    setView,
  ]);

  // Same remount gap for Results: reload the assigned set from the session id.
  useEffect(() => {
    const sessionId = config.resultsSessionId;
    if (config.view !== 'results' || !sessionId || activeSet) return;
    if (loading || buildingLoading || assignmentsLoading) return;
    if (resultsLoadError === sessionId) return;
    if (rehydratingSetIdRef.current === sessionId) return;
    const setId =
      assignments.find((a) => a.sessionId === sessionId)?.setId ??
      Object.entries(recentSessionIds).find(
        ([, sid]) => sid === sessionId
      )?.[0];
    if (!setId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- records a failed rehydrate lookup
      setResultsLoadError(sessionId);
      return;
    }
    rehydratingSetIdRef.current = sessionId;
    const meta = sets.find((s) => s.id === setId);
    const buildingEntry = buildingSets.find((s) => s.id === setId);
    void loadSet(setId, meta?.driveFileId, buildingEntry).then((loaded) => {
      rehydratingSetIdRef.current = null;
      if (loaded) setActiveSet(loaded);
      else setResultsLoadError(sessionId);
    });
  }, [
    config.view,
    config.resultsSessionId,
    activeSet,
    loading,
    buildingLoading,
    assignmentsLoading,
    resultsLoadError,
    assignments,
    recentSessionIds,
    sets,
    buildingSets,
    loadSet,
  ]);

  const handlePlay = async (
    setId: string,
    driveFileId?: string,
    buildingEntry?: GuidedLearningBuildingSetIndex
  ) => {
    const data = await loadSet(setId, driveFileId, buildingEntry);
    if (!data) return;
    setActiveSet(data);
    updateWidget(
      widget.id,
      {
        config: {
          ...config,
          view: 'player',
          playerSetId: setId,
          playerSetOwnerUid: buildingEntry ? null : (user?.uid ?? null),
        },
      },
      { pickItem: true }
    );
  };

  const handleEdit = async (
    setId: string,
    driveFileId?: string,
    buildingEntry?: GuidedLearningBuildingSetIndex
  ) => {
    // Building tours are edited on the board, not in the Studio.
    if (buildingEntry?.mode === 'tour' && canEditToursOnBoard) {
      requestEditTour({ setId });
      return;
    }
    await openEditor(setId, driveFileId, buildingEntry);
  };
  // A live tour can open one of the teacher's sets in the editor.
  useTourMaterialEditor(
    widget.id,
    'guided-learning',
    editingSet?.id,
    (itemId) => {
      const meta = sets.find((s) => s.id === itemId);
      if (meta) void handleEdit(meta.id, meta.driveFileId);
    }
  );

  const closeEditor = () => {
    closeLibraryEditor();
    setClassicEditor(false);
  };

  // Classic editor only; the Studio appends drafts to the open set.
  const handleEditorAiGenerated = (generated: GuidedLearningSet) => {
    setEditingSet({ ...generated, isBuilding: true });
    setEditingMeta(null);
  };

  const helpAuthor = () =>
    user
      ? {
          uid: user.uid,
          email: user.email,
          orgId,
          isSuperAdmin: isSuperAdminActor(user.email, roleId, orgId),
        }
      : null;

  const handleMoveToHelpCenter = (
    setId: string,
    buildingEntry?: GuidedLearningBuildingSetIndex
  ) => {
    const author = helpAuthor();
    const meta = sets.find((s) => s.id === setId);
    const source: MoveSource | null = buildingEntry
      ? { kind: 'building', set: buildingEntry }
      : meta
        ? { kind: 'personal', set: meta }
        : null;
    if (!author || !source) return;
    void helpMoveBusy.run(setId, async () => {
      try {
        const result = await moveSetToHelpCenter(source, author, {
          loadSetData,
          deleteSet: (id, driveFileId) =>
            deletePersonalSet(id, driveFileId, []),
        });
        addToast(HELP_MOVE_TOAST[result.original], 'success', {
          label: 'Open in Help Center',
          onClick: () => requestOpenHelpCenter({ selectId: result.item.id }),
          tourId: openHelpCenterTourId,
        });
      } catch (err) {
        addToast(err instanceof Error ? err.message : 'Move failed', 'error');
      }
    });
  };

  // Each load retries tagged sets once; the set leaves when no student has it open (H5).
  const pendingMoves =
    user && config.view === 'library' && !loading
      ? sets.filter(isPendingHelpCenterMove)
      : [];
  const pendingMoveKey = pendingMoves.map((meta) => meta.id).join(',');
  const triedPendingMovesRef = useRef(new Set<string>());
  const finishPendingMoves = useEffectEvent(() => {
    const uid = user?.uid;
    if (!uid) return;
    for (const meta of pendingMoves) {
      if (triedPendingMovesRef.current.has(meta.id)) continue;
      triedPendingMovesRef.current.add(meta.id);
      void finishPendingMove(uid, meta, (id, driveFileId) =>
        deletePersonalSet(id, driveFileId, [])
      ).catch((err: unknown) =>
        logError('GuidedLearning.finishPendingMove', err, { setId: meta.id })
      );
    }
  });
  useEffect(() => {
    if (pendingMoveKey) finishPendingMoves();
  }, [pendingMoveKey]);

  // The linked copy from a shared board opens in Assign once it reaches the library.
  const arrivedCopy = local?.assignOnOpen
    ? sets.find((s) => s.id === local.assignOnOpen)
    : undefined;
  const openedCopyRef = useRef<string | null>(null);
  const openArrivedCopy = useEffectEvent(
    (setId: string, driveFileId: string) => {
      void handleAssign(setId, driveFileId).finally(() =>
        local?.onAssignOpened()
      );
    }
  );
  useEffect(() => {
    if (!arrivedCopy || openedCopyRef.current === arrivedCopy.id) return;
    openedCopyRef.current = arrivedCopy.id;
    openArrivedCopy(arrivedCopy.id, arrivedCopy.driveFileId);
  }, [arrivedCopy]);

  const handleViewResultsForRecent = async (sessionId: string) => {
    // Ensure the corresponding set is loaded so the results view has an activeSet
    const matchingEntry = Object.entries(recentSessionIds).find(
      ([, storedSessionId]) => storedSessionId === sessionId
    );
    let loaded: GuidedLearningSet | null = null;
    if (matchingEntry) {
      const [setId] = matchingEntry;
      const meta = sets.find((s) => s.id === setId);
      const buildingEntry = buildingSets.find((s) => s.id === setId);
      loaded = await loadSet(setId, meta?.driveFileId, buildingEntry);
    }
    setActiveSet(loaded);
    setResultsLoadError(loaded ? null : sessionId);
    updateWidget(widget.id, {
      config: {
        ...config,
        view: 'results',
        resultsSessionId: sessionId,
      },
    });
  };

  const handleViewAssignmentResults = async (
    assignment: GuidedLearningAssignment
  ) => {
    const meta = sets.find((s) => s.id === assignment.setId);
    const buildingEntry = buildingSets.find((s) => s.id === assignment.setId);
    const loaded = await loadSet(
      assignment.setId,
      meta?.driveFileId,
      buildingEntry
    );
    setActiveSet(loaded);
    setResultsLoadError(loaded ? null : assignment.sessionId);
    updateWidget(widget.id, {
      config: {
        ...config,
        view: 'results',
        resultsSessionId: assignment.sessionId,
      },
    });
  };

  const handleAssignmentCopyLink = async (
    assignment: GuidedLearningAssignment
  ) => {
    // Path form matches useGuidedLearningSession.createSession() and the
    // student-app route (App.tsx mounts on /guided-learning/:sessionId).
    const url = `${window.location.origin}/guided-learning/${assignment.sessionId}`;
    if (await copyText(url)) addToast('Student link copied!', 'success');
    else addToast(`Could not copy link. Student link: ${url}`, 'info');
  };

  const handleAssignmentArchive = async (
    assignment: GuidedLearningAssignment
  ) => {
    // Branch the toast on the assignment's frozen mode — view-only shares
    // aren't "archived" in the assignment-with-results sense; ending the
    // share is the user-facing action.
    const isViewOnlyAssignment = assignment.assignmentMode === 'view-only';
    const ok = await showConfirm(
      isViewOnlyAssignment
        ? `End "${assignment.setTitle}"? The link will stop working.`
        : `Archive "${assignment.setTitle}"? Students will no longer be able to submit.`,
      {
        title: isViewOnlyAssignment ? 'End share' : 'Archive Assignment',
        variant: 'danger',
        confirmLabel: isViewOnlyAssignment ? 'End' : 'Archive',
      }
    );
    if (!ok) return;
    try {
      await archiveAssignment(assignment.id);
      addToast(
        isViewOnlyAssignment ? 'Share ended.' : 'Assignment archived.',
        'success'
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : isViewOnlyAssignment
            ? 'Failed to end share'
            : 'Failed to archive';
      addToast(msg, 'error');
    }
  };

  const handleAssignmentUnarchive = async (
    assignment: GuidedLearningAssignment
  ) => {
    const isViewOnlyAssignment = assignment.assignmentMode === 'view-only';
    try {
      await unarchiveAssignment(assignment.id);
      addToast(
        isViewOnlyAssignment
          ? 'Share reactivated.'
          : 'Moved back to In Progress.',
        'success'
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : isViewOnlyAssignment
            ? 'Failed to reactivate share'
            : 'Failed to move';
      addToast(msg, 'error');
    }
  };

  const handleAssignmentDelete = async (
    assignment: GuidedLearningAssignment
  ) => {
    try {
      await deleteAssignment(assignment.id);
      addToast('Assignment deleted.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete';
      addToast(msg, 'error');
    }
  };

  // Persist a new ordering of personal sets. We write `order` onto each
  // metadata doc in a single batch — the Drive blob is untouched.
  // ─── .gl.json export / import ────────────────────────────────────────────
  const {
    uploadGuidedLearningMedia,
    uploadGuidedLearningImage,
    deleteFile,
    deleteDriveFile,
  } = useStorage();
  const [showImportWizard, setShowImportWizard] = useState(false);
  const [exportingSetId, setExportingSetId] = useState<string | null>(null);
  const [importFocusCounter, setImportFocusCounter] = useState(0);
  // Caches the rehosted set so a retry reuses uploads; `complete` gates reuse so a mid-way failure isn't treated as done.
  const importRehostCacheRef = useRef<{
    source: GuidedLearningSet;
    home: GuidedLearningMediaHome;
    rehosted: GuidedLearningSet;
    driveFileIds: string[];
    complete: boolean;
  } | null>(null);
  // Guards against onClose deleting uploads while a save is still in flight.
  const importSaveInFlightRef = useRef(false);
  const importWizardClosedRef = useRef(false);
  // Admins with live tours can import straight into the building library; null follows the file.
  const canImportToBuilding = isAdmin === true;
  const [importDestination, setImportDestination] =
    useState<ImportDestination | null>(null);
  const importDestinationFor = (set: GuidedLearningSet): ImportDestination =>
    canImportToBuilding
      ? (importDestination ?? defaultImportDestination(set))
      : 'personal';
  const lastImportDestinationRef = useRef<ImportDestination>('personal');
  const openImportWizard = () => {
    importWizardClosedRef.current = false;
    setImportDestination(null);
    setShowImportWizard(true);
  };
  const importHandoff = useImportHandoff(widget.id);
  const glHandoff =
    importHandoff?.target === 'guidedLearning' ? importHandoff : null;
  const openGlHandoff = useEffectEvent(openImportWizard);
  // The handoff store lives outside React; open the review when a Source arrives.
  useEffect(() => {
    if (glHandoff) void Promise.resolve().then(openGlHandoff);
  }, [glHandoff]);

  // Best-effort deletion of uploads whose save never succeeded.
  const discardRehostedUploads = (cached: {
    rehosted: GuidedLearningSet;
    driveFileIds: string[];
  }) => {
    for (const path of cached.rehosted.imagePaths ?? []) {
      if (path) void deleteFile(path).catch(() => undefined);
    }
    for (const id of cached.driveFileIds) {
      void deleteDriveFile(id).catch(() => undefined);
    }
  };
  const cleanupImportRehostCache = () => {
    const cached = importRehostCacheRef.current;
    importRehostCacheRef.current = null;
    if (cached) discardRehostedUploads(cached);
  };

  const handleExport = async (
    setId: string,
    driveFileId?: string,
    buildingEntry?: GuidedLearningBuildingSetIndex
  ) => {
    if (exportingSetId) return;
    setExportingSetId(setId);
    try {
      const data = await loadSet(setId, driveFileId, buildingEntry);
      if (!data) return;
      const { set: embedded, warnings } = await embedSetImages(
        data,
        async (url) => {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`Fetch failed (${res.status})`);
          return res.blob();
        }
      );
      const blob = new Blob([JSON.stringify(embedded, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = buildGlExportFilename(embedded.title, embedded.id);
      a.click();
      URL.revokeObjectURL(url);
      addToast(
        warnings.length > 0
          ? `Exported with ${warnings.length} warning${warnings.length === 1 ? '' : 's'} — some media stays linked online.`
          : 'Activity exported.',
        warnings.length > 0 ? 'info' : 'success'
      );
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Export failed', 'error');
    } finally {
      setExportingSetId(null);
    }
  };

  // Recreated per render on purpose — the wizard holds its own parsed state,
  // and useStorage's function identities change every render anyway.
  const importAdapter = createGuidedLearningImportAdapter({
    ...(slidesImportOn
      ? {
          readPages: (file: File) =>
            readPageSource(file, { drive: driveService }),
        }
      : {}),
    save: async (set, title) => {
      if (!user?.uid) throw new Error('Not authenticated');
      const destination = importDestinationFor(set);
      const toBuilding = destination === 'building';
      if (!toBuilding && !isDriveConnected) {
        throw new Error('Connect Google Drive to import activities.');
      }
      const uid = user.uid;
      // Building sets keep slide media in Storage; personal sets use Drive.
      const home: GuidedLearningMediaHome = toBuilding ? 'storage' : 'drive';
      const cached = importRehostCacheRef.current;
      let rehosted: GuidedLearningSet;
      if (
        cached &&
        cached.source === set &&
        cached.home === home &&
        cached.complete
      ) {
        rehosted = cached.rehosted;
      } else {
        // Any superseded cache (incomplete, or complete for a different source) is abandoned; clean up its orphans first.
        if (cached) discardRehostedUploads(cached);
        // Mutated in place as each upload resolves, so a mid-way throw still leaves the cache pointing at every upload actually written.
        const partial: GuidedLearningSet = { ...set, imagePaths: [] };
        const driveFileIds: string[] = [];
        importRehostCacheRef.current = {
          source: set,
          home,
          rehosted: partial,
          driveFileIds,
          complete: false,
        };
        // Image slides go to the set's media home; video stays in Storage.
        const result = await rehostImportedSetImages(
          set,
          async (blob, fileName) => {
            if (!blob.type.startsWith('image/')) {
              return uploadGuidedLearningMedia(uid, blob, fileName);
            }
            const prepared = await prepareImageForUpload(
              new File([blob], fileName, { type: blob.type })
            );
            return uploadGuidedLearningImage(
              uid,
              prepared,
              prepared.name,
              home
            );
          },
          (storagePath, driveFileId) => {
            partial.imagePaths = [...(partial.imagePaths ?? []), storagePath];
            if (driveFileId) driveFileIds.push(driveFileId);
          }
        );
        rehosted = result.set;
        importRehostCacheRef.current = {
          source: set,
          home,
          rehosted,
          driveFileIds: result.driveFileIds,
          complete: true,
        };
      }
      const prepared = prepareImportedSet(
        { ...rehosted, title: title.trim() || rehosted.title },
        uid
      );
      importSaveInFlightRef.current = true;
      try {
        if (toBuilding) {
          await saveBuildingSet({
            ...prepared,
            isBuilding: true,
            hasLiveTour: isLiveTourSet(prepared),
          });
        } else {
          await saveSet(prepared);
        }
        lastImportDestinationRef.current = destination;
        importRehostCacheRef.current = null;
      } catch (err) {
        // Wizard already closed: its onClose skipped cleanup, so run it now.
        if (importWizardClosedRef.current) cleanupImportRehostCache();
        throw err;
      } finally {
        importSaveInFlightRef.current = false;
      }
    },
    renderPreview: (set) => {
      const thumb = pickThumbnailUrl(set);
      return (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <div className="h-14 w-20 shrink-0 overflow-hidden rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center">
              {thumb ? (
                <img
                  src={thumb}
                  alt=""
                  aria-hidden="true"
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-xs text-slate-400">No image</span>
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-slate-800">
                {set.title || 'Untitled activity'}
              </p>
              <p className="text-xs text-slate-500">
                {set.imageUrls.length} slide
                {set.imageUrls.length === 1 ? '' : 's'} · {set.steps.length}{' '}
                step
                {set.steps.length === 1 ? '' : 's'} · {set.mode}
              </p>
            </div>
          </div>
          {slidesImportOn && (
            <ImportedPagesPreview
              pages={set.imageUrls.map((src, i) => {
                const step = set.steps.find((st) => st.imageIndex === i);
                return { src, text: step?.label };
              })}
            />
          )}
          <ImportDestinationPicker
            canChoose={canImportToBuilding}
            destination={importDestinationFor(set)}
            hasTour={hasTourBindings(set)}
            onChange={setImportDestination}
          />
        </div>
      );
    },
  });

  const handleCreateNew = () => createNew();
  const handleCreateNewBuilding = () => createNew(true);

  // Library page (LIBRARY_PAGE.md L2): opens one assignment's results in this widget.
  useAssignmentPageIntent({
    assignments,
    loading: assignmentsLoading || loading || buildingLoading,
    open: (a) => handleViewAssignmentResults(a),
    onPage: config.view === 'results',
  });

  if (loadingSet) {
    return (
      <WidgetLayout
        content={
          <div className="h-full flex items-center justify-center">
            <Loader2
              className="text-indigo-400 animate-spin"
              style={{
                width: 'min(32px, 8cqmin)',
                height: 'min(32px, 8cqmin)',
              }}
            />
          </div>
        }
      />
    );
  }

  return (
    <>
      <WidgetLayout
        padding="p-0"
        contentClassName="flex-1 min-h-0"
        content={
          <div className="relative h-full w-full">
            {config.view === 'library' && (
              <Suspense fallback={<LazySpinner />}>
                <GuidedLearningManager
                  onPrefetchSet={prefetchSet}
                  loadSetForPreview={loadSetForPreview}
                  userId={user?.uid}
                  sets={sets}
                  buildingSets={buildingSets}
                  assignments={assignments}
                  loading={loading}
                  buildingLoading={buildingLoading}
                  assignmentsLoading={assignmentsLoading}
                  hasOlderAssignments={hasOlderAssignments}
                  onShowOlderAssignments={showOlderAssignments}
                  classLifecycle={classLifecycle}
                  rosters={rosters}
                  assignedFocusCounter={assignedFocus}
                  isDriveConnected={isDriveConnected}
                  isAdmin={isAdmin ?? false}
                  onPlay={(setId, driveFileId, buildingEntry) => {
                    void handlePlay(setId, driveFileId, buildingEntry);
                  }}
                  reviewBadge={claudeReview.badge}
                  onEdit={(setId, driveFileId, buildingEntry) => {
                    const meta = buildingEntry
                      ? undefined
                      : sets.find((s) => s.id === setId);
                    if (meta) claudeReview.markReviewed(meta);
                    void handleEdit(setId, driveFileId, buildingEntry);
                  }}
                  onAssign={(setId, driveFileId, buildingEntry) => {
                    const meta = buildingEntry
                      ? undefined
                      : sets.find((s) => s.id === setId);
                    const go = () =>
                      void handleAssign(setId, driveFileId, buildingEntry);
                    if (meta) claudeReview.whenReviewed(meta, go);
                    else go();
                  }}
                  folderDeleteActions={personalDelete.folderActions(sets, {
                    isBlocked: (meta) =>
                      openAssignmentIdsFor(meta.id).length > 0,
                    blockedReason: (n) =>
                      n === 1
                        ? '1 set has an open assignment'
                        : `${n} sets have open assignments`,
                  })}
                  onDeletePersonal={(setId) => {
                    const meta = sets.find((x) => x.id === setId);
                    if (meta) void personalDelete.deleteOne(meta);
                  }}
                  onBulkDeletePersonal={(targets) =>
                    personalDelete.deleteMany(
                      sets.filter((x) =>
                        targets.some((tg) => tg.setId === x.id)
                      )
                    )
                  }
                  onDuplicatePersonal={(setId) => {
                    const source = sets.find((s) => s.id === setId);
                    if (source) void personalDuplicate.duplicate(source);
                  }}
                  isDuplicatingPersonal={personalDuplicate.isDuplicating}
                  onDuplicateBuilding={(setId) =>
                    void buildingDuplicate.duplicate({ id: setId })
                  }
                  isDuplicatingBuilding={buildingDuplicate.isDuplicating}
                  onConvertToLiveTour={
                    canEditToursOnBoard
                      ? (setId, driveFileId, buildingEntry) => {
                          void tourConvertBusy.run(setId, async () => {
                            try {
                              const source = await fetchSetCached(
                                setId,
                                driveFileId,
                                buildingEntry
                              );
                              if (!source) throw new Error('Set not found');
                              // Live tours live only in the Help Center (H1).
                              const tour = {
                                ...glSetToLiveTour(source, {
                                  id: crypto.randomUUID(),
                                  now: Date.now(),
                                  authorUid: user?.uid,
                                }),
                                helpCenter: true,
                              };
                              // File first so a failure leaves no tour hidden from every library.
                              const author = helpAuthor();
                              if (!author) throw new Error('Not signed in');
                              const filed = await createHiddenHelpItem(
                                tour,
                                author
                              );
                              // A guard keeps tour.updatedAt, the revision the board editor saves against.
                              await saveBuildingSet(tour, {
                                expectedUpdatedAt: undefined,
                              }).catch(async (err: unknown) => {
                                // Best-effort: drop the filed item so retries leave no orphans.
                                await deleteDoc(
                                  doc(db, HELP_ITEMS_COLLECTION, filed.id)
                                ).catch(() => undefined);
                                throw err;
                              });
                              noteFiledHelpItem(tour.id, filed.id);
                              requestEditTour({
                                setId: tour.id,
                                origin: 'widget',
                              });
                            } catch (err) {
                              console.error(
                                '[GuidedLearning] Convert to live tour failed:',
                                err
                              );
                              addToast(
                                t('glStudio.convertToLiveTourFailed'),
                                'error'
                              );
                            }
                          });
                        }
                      : undefined
                  }
                  isConvertingToLiveTour={tourConvertBusy.isBusy}
                  onDeleteBuilding={(setId) => {
                    const entry = buildingSets.find((x) => x.id === setId);
                    if (entry) void buildingDelete.deleteOne(entry);
                  }}
                  onMoveToHelpCenter={
                    isAdmin
                      ? (setId, _driveFileId, buildingEntry) =>
                          handleMoveToHelpCenter(setId, buildingEntry)
                      : undefined
                  }
                  isMovingToHelpCenter={helpMoveBusy.isBusy}
                  onCreateNewPersonal={handleCreateNew}
                  onCreateNewBuilding={handleCreateNewBuilding}
                  onOpenAIAuthoring={setAiLibrary}
                  onReorderPersonal={handleReorderPersonal}
                  recentSessionIds={recentSessionIds}
                  onViewResults={(sessionId) => {
                    void handleViewResultsForRecent(sessionId);
                  }}
                  onAssignmentCopyLink={(a) => {
                    void handleAssignmentCopyLink(a);
                  }}
                  onAssignmentOpenResults={(a) => {
                    void handleViewAssignmentResults(a);
                  }}
                  onAssignmentArchive={(a) => {
                    void handleAssignmentArchive(a);
                  }}
                  onAssignmentEditClasses={setEditingClasses}
                  onAssignmentUnarchive={(a) => {
                    void handleAssignmentUnarchive(a);
                  }}
                  onAssignmentDelete={(a) => {
                    void handleAssignmentDelete(a);
                  }}
                  onAssignmentDeleteMany={async (list) => {
                    const results = await Promise.allSettled(
                      list.map((a) => deleteAssignment(a.id))
                    );
                    return results.filter((r) => r.status === 'rejected')
                      .length;
                  }}
                  onAssignmentPublishScores={(a) => {
                    setPublishingAssignment(a);
                  }}
                  onAssignmentPublishMany={setBulkPublishing}
                  onAssignmentUnpublishScores={async (a) => {
                    // One-click unpublish — `unpublishAssignmentScores`
                    // is a cheap two-write batch (no set lookup, no
                    // grading).
                    try {
                      await unpublishAssignmentScores(a.id);
                      addToast('Scores unpublished.', 'success');
                    } catch (err) {
                      addToast(
                        err instanceof Error
                          ? err.message
                          : 'Failed to unpublish scores',
                        'error'
                      );
                    }
                  }}
                  onExport={(setId, driveFileId, buildingEntry) => {
                    void handleExport(setId, driveFileId, buildingEntry);
                  }}
                  onImport={openImportWizard}
                  importFocusCounter={importFocusCounter}
                  assignmentMode={assignmentMode}
                  onError={(message) => addToast(message, 'error')}
                />
              </Suspense>
            )}

            {config.view === 'player' && activeSet && (
              <Suspense fallback={<LazySpinner />}>
                <GuidedLearningPlayer
                  set={activeSet}
                  onClose={() =>
                    updateWidget(widget.id, {
                      config: {
                        ...config,
                        view: 'library',
                        playerSetId: null,
                        playerSetOwnerUid: null,
                      },
                    })
                  }
                  revealAnswers
                />
              </Suspense>
            )}

            {config.view === 'results' &&
              config.resultsSessionId &&
              !activeSet &&
              resultsLoadError === config.resultsSessionId && (
                <ScaledEmptyState
                  icon={AlertTriangle}
                  title={t('glResults.loadFailedTitle')}
                  subtitle={t('glResults.loadFailedBody')}
                  iconClassName="text-amber-500"
                  titleClassName="text-slate-700"
                  subtitleClassName="text-slate-500"
                  action={
                    <button
                      type="button"
                      {...tourAttr('gl-results.error-back')}
                      onClick={() => {
                        setResultsLoadError(null);
                        updateWidget(widget.id, {
                          config: {
                            ...config,
                            view: 'library',
                            resultsSessionId: null,
                          },
                        });
                      }}
                      className="inline-flex items-center rounded-lg bg-brand-blue-primary hover:bg-brand-blue-dark text-white font-bold shadow-xs transition-colors"
                      style={{
                        paddingInline: 'min(12px, 3cqmin)',
                        paddingBlock: 'min(8px, 2cqmin)',
                        fontSize:
                          'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
                      }}
                    >
                      {t('glResults.backToLibrary')}
                    </button>
                  }
                />
              )}

            {config.view === 'results' &&
              config.resultsSessionId &&
              activeSet &&
              (() => {
                const resultsAssignment = assignments.find(
                  (a) => a.sessionId === config.resultsSessionId
                );
                const closeResults = () =>
                  updateWidget(widget.id, {
                    config: {
                      ...config,
                      view: 'library',
                      resultsSessionId: null,
                    },
                  });
                const isViewOnlyResults =
                  resultsAssignment?.assignmentMode === 'view-only';
                const viewOnlyNotice = isViewOnlyResults ? (
                  <div
                    className="flex flex-col items-center justify-center h-full text-center"
                    style={{
                      gap: 'min(12px, 3cqmin)',
                      padding: 'min(32px, 7cqmin)',
                    }}
                  >
                    <p
                      className="font-bold text-slate-700"
                      style={{
                        fontSize:
                          'calc(min(14px, 5cqmin) * var(--widget-text-scale, 1))',
                      }}
                    >
                      View-only share
                    </p>
                    <p
                      className="text-slate-500 max-w-md"
                      style={{
                        fontSize:
                          'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
                      }}
                    >
                      No responses are collected. Open counts are in the Shared
                      archive.
                    </p>
                    <button
                      type="button"
                      {...tourAttr('gl-results.error-back')}
                      onClick={closeResults}
                      className="inline-flex items-center rounded-lg bg-brand-blue-primary hover:bg-brand-blue-dark text-white font-bold shadow-xs transition-colors"
                      style={{
                        marginTop: 'min(8px, 2cqmin)',
                        gap: 'min(6px, 1.5cqmin)',
                        paddingInline: 'min(12px, 3cqmin)',
                        paddingBlock: 'min(8px, 2cqmin)',
                        fontSize:
                          'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
                      }}
                    >
                      Back to library
                    </button>
                  </div>
                ) : null;
                return (
                  <Suspense fallback={<LazySpinner />}>
                    <GuidedLearningResults
                      set={resultsSet ?? activeSet}
                      sessionId={config.resultsSessionId}
                      onClose={closeResults}
                      viewOnly={isViewOnlyResults}
                      viewOnlyFallback={viewOnlyNotice}
                      ended={resultsAssignment?.status === 'archived'}
                    />
                  </Suspense>
                );
              })()}

            {aiLibrary && canUseAi && (
              <Suspense fallback={<LazyOverlaySpinner />}>
                <GuidedLearningAIGenerator
                  mediaHome={aiLibrary === 'building' ? 'storage' : 'drive'}
                  onClose={() => setAiLibrary(null)}
                  onGenerated={(set) => {
                    setEditingSet(set);
                    setEditingMeta(null);
                    setAiLibrary(null);
                  }}
                />
              </Suspense>
            )}
          </div>
        }
      />
      {editingSet && (
        <Suspense fallback={<ModalChunkFallback />}>
          {!classicEditor ? (
            <GuidedLearningStudio
              key={editingSet.id}
              set={editingSet}
              meta={editingMeta}
              folders={editingMeta ? glFolders : undefined}
              folderId={editingMeta?.folderId ?? null}
              onFolderChange={handleEditorFolderChange}
              onClose={closeEditor}
              onSave={handleSave}
              onImport={isDriveConnected ? openImportWizard : undefined}
              watchRevision={editingRevisionWatch}
              onOpenClassic={(latest) => {
                setEditingSet(latest);
                setClassicEditor(true);
              }}
            />
          ) : (
            <GuidedLearningEditorModal
              isOpen
              set={editingSet}
              meta={editingMeta}
              folders={editingMeta ? glFolders : undefined}
              folderId={editingMeta?.folderId ?? null}
              onFolderChange={handleEditorFolderChange}
              onClose={closeEditor}
              onSave={handleSave}
              onAiGenerated={handleEditorAiGenerated}
            />
          )}
        </Suspense>
      )}

      {assignDialogs}

      <ImportWizard<GuidedLearningSet>
        key={glHandoff?.id ?? 'import'}
        isOpen={showImportWizard}
        initialSource={glHandoff?.source}
        onClose={() => {
          if (glHandoff) takeImportHandoff(widget.id);
          setShowImportWizard(false);
          importWizardClosedRef.current = true;
          // Defer cleanup to the save's settle handler while a save is in flight.
          if (!importSaveInFlightRef.current) cleanupImportRehostCache();
        }}
        adapter={importAdapter}
        onSaved={(title) => {
          addToast(
            `"${title}" imported to your ${lastImportDestinationRef.current === 'building' ? 'building' : 'personal'} library.`,
            'success'
          );
          setImportFocusCounter((c) => c + 1);
          if (glHandoff) completeImportHandoff(widget.id);
        }}
      />

      {editingClasses && (
        <AssignmentClassesModal
          rosters={rosters}
          assignment={editingClasses}
          onClose={() => setEditingClasses(null)}
          onSave={async (edit) => {
            try {
              await setAssignmentClasses(editingClasses.id, edit);
            } catch (err) {
              logError('GuidedLearningWidget.editClasses', err, {
                assignmentId: editingClasses.id,
              });
              addToast("Couldn't save classes.", 'error');
              throw err;
            }
          }}
        />
      )}

      {bulkPublishing && (
        <PublishScoresModal
          assignmentTitle={assignmentCount(bulkPublishing.length)}
          currentVisibility={sharedVisibility(bulkPublishing)}
          showProtection={gradebookOn}
          initialProtection={
            appSettings?.lastResultsProtection ?? RESULTS_PROTECTION_DEFAULTS
          }
          onClose={() => setBulkPublishing(null)}
          onConfirm={async (visibility, protection) => {
            await runBulkPublish({
              targets: bulkPublishing,
              unpublish: visibility === 'none',
              publishOne: async (t) => {
                if (visibility === 'none') {
                  await unpublishAssignmentScores(t.id);
                  return true;
                }
                const driveFileId = sets.find(
                  (x) => x.id === t.setId
                )?.driveFileId;
                const building = buildingSets.find((x) => x.id === t.setId);
                if (!driveFileId && !building)
                  throw new Error('Set is no longer in the library.');
                const data = await loadSetQuietly(
                  t.setId,
                  driveFileId,
                  building
                );
                if (!data) return false;
                await publishAssignmentScores(
                  t.id,
                  withFrozenAnswerKeys(data, t.answerKeys),
                  visibility,
                  protection
                );
                return true;
              },
              addToast,
              logKey: 'GuidedLearningWidget.bulkPublishScores',
            });
            setBulkPublishing(null);
          }}
        />
      )}

      {publishingAssignment && (
        <PublishScoresModal
          assignmentTitle={publishingAssignment.setTitle}
          currentVisibility={publishingAssignment.scoreVisibility}
          showProtection={gradebookOn}
          initialProtection={
            appSettings?.lastResultsProtection ?? RESULTS_PROTECTION_DEFAULTS
          }
          onClose={() => setPublishingAssignment(null)}
          onConfirm={async (visibility, protection) => {
            const target = publishingAssignment;
            try {
              if (visibility === 'none') {
                // Mirror Quiz/VA: route through the dedicated unpublish
                // method (no set lookup needed for a flag-flip).
                await unpublishAssignmentScores(target.id);
                addToast('Scores unpublished.', 'success');
                setPublishingAssignment(null);
                return;
              }
              // Resolve the canonical set so the grader sees the full
              // `correctAnswer` / `matchingPairs` / `sortingItems` —
              // `session.publicSteps` strips them for student safety.
              const personalMeta = sets.find((s) => s.id === target.setId);
              const buildingEntry = buildingSets.find(
                (s) => s.id === target.setId
              );
              const data = await loadSetQuietly(
                target.setId,
                personalMeta?.driveFileId,
                buildingEntry
              );
              if (!data) {
                addToast(
                  'Set is no longer in your library — cannot publish scores.',
                  'error'
                );
                return;
              }
              const result = await publishAssignmentScores(
                target.id,
                withFrozenAnswerKeys(data, target.answerKeys),
                visibility,
                protection
              );
              addToast(
                result.responsesUpdated > 0
                  ? `Scores published to ${result.responsesUpdated} student${result.responsesUpdated === 1 ? '' : 's'}.`
                  : 'Scores published. Students will see results once they submit.',
                'success'
              );
              setPublishingAssignment(null);
            } catch (err) {
              addToast(
                err instanceof Error ? err.message : 'Failed to publish scores',
                'error'
              );
            }
          }}
        />
      )}
    </>
  );
};

/**
 * A substitute gets a read-only copy from the share, never the teacher's
 * library: splitting here rather than branching inside keeps the Drive
 * service, the folder and assignment listeners and the live-session
 * machinery from mounting for them at all.
 */
/** On a shared board, a colleague's set open in the player shows read-only. */
function guidedLearningItemView(config: GuidedLearningConfig): string | null {
  return config.view === 'player' ? (config.playerSetId ?? null) : null;
}

const GUIDED_LEARNING_LIBRARY_CONFIG = {
  view: 'library',
  playerSetId: null,
  playerSetOwnerUid: null,
  resultsSessionId: null,
} satisfies Partial<GuidedLearningConfig>;

export const GuidedLearningWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) =>
  useInSubShare() ? (
    <SubShareGuidedLearningWidget widget={widget} />
  ) : (
    <SharedBoardItemGate<SharedBoardGuidedLearningPayload>
      widget={widget}
      kind="guidedLearning"
      itemId={guidedLearningItemView(widget.config as GuidedLearningConfig)}
      ownerUid={(widget.config as GuidedLearningConfig).playerSetOwnerUid}
      label="Guided Learning activity"
      libraryConfig={GUIDED_LEARNING_LIBRARY_CONFIG}
      renderShared={(item, onCopied) => (
        <SharedBoardGuidedLearningView item={item} onCopied={onCopied} />
      )}
      renderOwn={(own, local) => (
        <TeacherGuidedLearningWidget widget={own} local={local} />
      )}
      renderUnavailable={(loading) => (
        <SharedBoardItemUnavailable
          label="Guided Learning activity"
          loading={loading}
          title={null}
          ownerUid={(widget.config as GuidedLearningConfig).playerSetOwnerUid}
        />
      )}
    />
  );
