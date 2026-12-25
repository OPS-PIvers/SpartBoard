import { CLOSE_ALL_LABEL } from '@/components/common/library/assigned/closeAll';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import React, { useCallback, useMemo, useState } from 'react';
import {
  Plus,
  Play,
  Pencil,
  Trash2,
  Link2,
  BarChart2,
  Wand2,
  Building2,
  BookOpen,
  Archive as ArchiveIcon,
  RotateCcw,
  Copy,
  ExternalLink,
  CheckSquare,
  EyeOff,
  Send,
  Download,
  Upload,
  Circle,
  LifeBuoy,
  MousePointerClick,
  FolderMinus,
  Users,
} from 'lucide-react';
import { EDIT_CLASSES_LABEL } from '@/components/common/library/AssignmentClassesModal';
import { canEditAssignmentClasses } from '@/utils/assignmentClassEdit';
import type {
  AssignmentMode,
  ClassRoster,
  GuidedLearningAssignment,
  GuidedLearningBuildingSetIndex,
  GuidedLearningResponse,
  GuidedLearningSet,
  GuidedLearningSetMetadata,
} from '@/types';
import { thumbnailUrl } from '@/utils/guidedLearningMedia';
import { isHelpCenterSet } from '../utils/helpCenterSets';
import { isPendingHelpCenterMove } from '@/utils/helpCenterItems';
import { LibraryShell } from '@/components/common/library/LibraryShell';
import { LibraryToolbar } from '@/components/common/library/LibraryToolbar';
import { LibraryGrid } from '@/components/common/library/LibraryGrid';
import { LibraryItemCard } from '@/components/common/library/LibraryItemCard';
import { useAssignedRowLink } from '@/components/common/library/assigned/useAssignedRowLink';
import { GUIDED_LEARNING_ROW_LINK } from '@/components/common/library/assigned/rowLinkSources';
import { SubtitleWithAssignedLink } from '@/components/common/library/assigned/SubtitleWithAssignedLink';
import { ShareViewCount } from '@/components/common/library/ShareViewCount';
import { RunAssignedTab } from '@/components/common/library/assigned/RunAssignedTab';
import type { AssignmentLifecycle } from '@/hooks/useAssignmentClassActions';
import {
  guidedLearningAssignedInput,
  guidedLearningAssignedResponse,
} from '@/utils/assignedAdapters';
import {
  GL_CLASS_COLLECTIONS,
  isGuidedLearningEnded,
} from '../utils/glClassLifecycle';
import { AuthContext } from '@/context/AuthContextValue';
import { useDialog } from '@/context/useDialog';
import { FolderSidebar } from '@/components/common/library/FolderSidebar';
import { FolderPickerPopover } from '@/components/common/library/FolderPickerPopover';
import { buildMoveToFolderAction } from '@/components/common/library/folderMenuAction';
import { LibraryDndContext } from '@/components/common/library/LibraryDndContext';
import { useFolderLibraryView } from '@/components/common/library/useFolderLibraryView';
import { useSourceFolders } from '@/components/common/library/useSourceFolders';
import { isSourceFolderId } from '@/components/common/library/sourceFolders';
import { latestAssignedAt } from '@/components/common/library/folderView';
import { useLibrarySelection } from '@/components/common/library/useLibrarySelection';
import { useSortableReorder } from '@/components/common/library/useSortableReorder';
import { BulkActionBar } from '@/components/common/library/BulkActionBar';
import {
  countItemsByFolder,
  ROOT_FOLDER_COUNT_KEY,
} from '@/components/common/library/folderFilters';
import { useFolders } from '@/hooks/useFolders';
import { useTranslation } from 'react-i18next';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import type {
  LibraryBadge,
  LibraryFilter,
  LibraryMenuAction,
  LibrarySortOption,
  LibraryTab,
} from '@/components/common/library/types';
import { buildDuplicateAction } from '@/components/common/library/libraryDuplicate';
import { requestRecordTour } from '@/components/tours/tourState';
import { useFolderViewSidebar } from '@/components/common/library/useFolderViewSidebar';
import type { FolderDeleteActions } from '@/components/common/library/FolderSidebar';
import { tourAttr, tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { pickedStudents } from '@/utils/assignedStudents';
import { AssignmentClassNames } from '@/components/common/library/AssignmentClassNames';
import { ExcludedStudentCount } from '@/components/common/library/ExcludedStudentCount';
import { SectionLabel } from '@/components/common/SectionLabel';
import { LibraryListLoading } from '@/components/common/library/LibraryListLoading';
import { Spinner } from '@/components/common/Spinner';

interface LibraryEntry {
  id: string;
  source: 'personal' | 'building';
  title: string;
  description?: string;
  stepCount: number;
  mode: GuidedLearningSet['mode'];
  imageUrl?: string;
  updatedAt: number;
  createdAt: number;
  order?: number;
  driveFileId?: string;
  buildingEntry?: GuidedLearningBuildingSetIndex;
  folderId?: string | null;
  claudeReviewPendingAt?: number;
  movedToHelpCenter?: boolean;
}

export interface GuidedLearningManagerProps {
  userId?: string;
  sets: GuidedLearningSetMetadata[];
  reviewBadge?: (
    item: { claudeReviewPendingAt?: number },
    onOpen: () => void
  ) => LibraryBadge | null;
  buildingSets: GuidedLearningBuildingSetIndex[];
  assignments: GuidedLearningAssignment[];

  loading: boolean;
  buildingLoading: boolean;
  assignmentsLoading: boolean;
  hasOlderAssignments?: boolean;
  onShowOlderAssignments?: () => void;
  isDriveConnected: boolean;
  isAdmin: boolean;

  onPlay: (
    setId: string,
    driveFileId?: string,
    buildingEntry?: GuidedLearningBuildingSetIndex
  ) => void;
  onEdit: (
    setId: string,
    driveFileId?: string,
    buildingEntry?: GuidedLearningBuildingSetIndex
  ) => void;
  onAssign?: (
    setId: string,
    driveFileId?: string,
    buildingEntry?: GuidedLearningBuildingSetIndex
  ) => void;
  onDeletePersonal: (
    setId: string,
    driveFileId: string
  ) => void | Promise<void>;
  onBulkDeletePersonal: (
    targets: { setId: string; driveFileId: string }[]
  ) => Promise<boolean>;
  onDuplicatePersonal?: (
    setId: string,
    driveFileId: string
  ) => void | Promise<void>;
  isDuplicatingPersonal?: (setId: string) => boolean;
  onDuplicateBuilding?: (setId: string) => void | Promise<void>;
  isDuplicatingBuilding?: (setId: string) => boolean;
  onDeleteBuilding: (setId: string) => void | Promise<void>;
  folderDeleteActions?: FolderDeleteActions;
  onConvertToLiveTour?: (
    setId: string,
    driveFileId?: string,
    buildingEntry?: GuidedLearningBuildingSetIndex
  ) => void | Promise<void>;
  isConvertingToLiveTour?: (setId: string) => boolean;
  onMoveToHelpCenter?: (
    setId: string,
    driveFileId?: string,
    buildingEntry?: GuidedLearningBuildingSetIndex
  ) => void | Promise<void>;
  isMovingToHelpCenter?: (setId: string) => boolean;
  onExport?: (
    setId: string,
    driveFileId?: string,
    buildingEntry?: GuidedLearningBuildingSetIndex
  ) => void;
  onImport?: () => void;
  importFocusCounter?: number;
  onCreateNewPersonal: () => void;
  onCreateNewBuilding: () => void;
  onOpenAIAuthoring?: (library: 'personal' | 'building') => void;
  canRecordTour?: boolean;
  onReorderPersonal: (orderedIds: string[]) => Promise<void>;
  recentSessionIds: Record<string, string>;
  onViewResults: (sessionId: string) => void;

  onAssignmentCopyLink: (assignment: GuidedLearningAssignment) => void;
  onAssignmentOpenResults: (
    assignment: GuidedLearningAssignment,
    classKey?: string | null
  ) => void;
  onAssignmentArchive: (assignment: GuidedLearningAssignment) => void;
  onAssignmentEditClasses?: (assignment: GuidedLearningAssignment) => void;
  onAssignmentUnarchive: (assignment: GuidedLearningAssignment) => void;
  onAssignmentDelete: (assignment: GuidedLearningAssignment) => void;
  onAssignmentDeleteMany?: (
    assignments: GuidedLearningAssignment[]
  ) => Promise<number>;
  onAssignmentPublishMany?: (
    assignments: GuidedLearningAssignment[]
  ) => void | Promise<boolean>;
  onAssignmentPublishScores?: (
    assignment: GuidedLearningAssignment
  ) => void | Promise<void>;
  onAssignmentUnpublishScores?: (
    assignment: GuidedLearningAssignment
  ) => void | Promise<void>;

  assignmentMode?: AssignmentMode;
  onError?: (message: string) => void;
  classLifecycle?: AssignmentLifecycle | null;
  rosters?: readonly ClassRoster[];
  assignedFocusCounter?: number;
  initialTab?: LibraryTab;
  visibleTabs?: LibraryTab[];
}

const NO_ROSTERS: readonly ClassRoster[] = [];

const readClockEnded = (
  a: GuidedLearningAssignment,
  nowMs: number
): GuidedLearningAssignment =>
  a.status === 'active' &&
  !('closedAt' in a && a.closedAt != null) &&
  isGuidedLearningEnded(a, nowMs) &&
  !Object.values(a.periodAccess ?? {}).some((r) => r.closedAt != null)
    ? { ...a, status: 'archived' }
    : a;

const SORT_OPTIONS: LibrarySortOption[] = [
  { key: 'manual', label: 'Manual order', defaultDir: 'asc' },
  { key: 'title', label: 'Title', defaultDir: 'asc' },
  { key: 'updatedAt', label: 'Last updated', defaultDir: 'desc' },
  { key: 'createdAt', label: 'Date created', defaultDir: 'desc' },
];

const MODE_LABELS: Record<GuidedLearningSet['mode'], string> = {
  structured: 'Structured',
  guided: 'Guided',
  explore: 'Explore',
  tour: 'Live tour',
};

const LIBRARY_SEARCH_FIELDS = (e: LibraryEntry): string[] => [
  e.title,
  e.description ?? '',
];

const LIBRARY_INITIAL_SORT = { key: 'manual', dir: 'asc' as const };

const LIBRARY_SORT_COMPARATORS = {
  manual: (a: LibraryEntry, b: LibraryEntry, dir: 'asc' | 'desc') => {
    const av = a.order ?? Number.POSITIVE_INFINITY;
    const bv = b.order ?? Number.POSITIVE_INFINITY;
    const diff = av - bv;
    return dir === 'asc' ? diff : -diff;
  },
  title: (a: LibraryEntry, b: LibraryEntry, dir: 'asc' | 'desc') => {
    const diff = a.title.localeCompare(b.title);
    return dir === 'asc' ? diff : -diff;
  },
  updatedAt: (a: LibraryEntry, b: LibraryEntry, dir: 'asc' | 'desc') => {
    const diff = a.updatedAt - b.updatedAt;
    return dir === 'asc' ? diff : -diff;
  },
  createdAt: (a: LibraryEntry, b: LibraryEntry, dir: 'asc' | 'desc') => {
    const diff = a.createdAt - b.createdAt;
    return dir === 'asc' ? diff : -diff;
  },
};

const TOUR_TYPE = 'tour';

const isTourEntry = (e: LibraryEntry): boolean => e.mode === 'tour';

const listsPersonal = (meta: GuidedLearningSetMetadata): boolean =>
  meta.mode !== 'tour';
const listsBuilding = (entry: GuidedLearningBuildingSetIndex): boolean =>
  entry.mode !== 'tour' && !entry.hasLiveTour && !isHelpCenterSet(entry);

const LIBRARY_FILTER_PREDICATES = {
  source: (item: LibraryEntry, value: string): boolean =>
    value === '' || item.source === value,
  type: (item: LibraryEntry, value: string): boolean =>
    isTourEntry(item) === (value === TOUR_TYPE),
};

const LIBRARY_GET_ID = (e: LibraryEntry): string => e.id;
const SET_NOUN = ['set', 'sets'] as const;

const buildLibraryEntries = (
  sets: GuidedLearningSetMetadata[],
  buildingSets: GuidedLearningBuildingSetIndex[]
): LibraryEntry[] => {
  const personal: LibraryEntry[] = sets.map((meta) => ({
    id: `personal:${meta.id}`,
    source: 'personal',
    title: meta.title,
    description: meta.description,
    stepCount: meta.stepCount,
    mode: meta.mode,
    imageUrl: thumbnailUrl(meta.imageUrl),
    updatedAt: meta.updatedAt,
    createdAt: meta.createdAt,
    order: meta.order,
    driveFileId: meta.driveFileId,
    folderId: meta.folderId ?? null,
    claudeReviewPendingAt: meta.claudeReviewPendingAt,
    movedToHelpCenter: isPendingHelpCenterMove(meta),
  }));

  const building: LibraryEntry[] = buildingSets.map((entry) => ({
    id: `building:${entry.id}`,
    source: 'building',
    title: entry.title,
    description: entry.description ?? undefined,
    stepCount: entry.stepCount,
    mode: entry.mode,
    imageUrl: thumbnailUrl(entry.thumbnail),
    updatedAt: entry.updatedAt,
    createdAt: entry.createdAt,
    ...(entry.order !== null && entry.order !== undefined
      ? { order: entry.order }
      : {}),
    buildingEntry: entry,
  }));

  return [...personal, ...building];
};

const formatDate = (ms: number): string =>
  new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

export const GuidedLearningManager: React.FC<GuidedLearningManagerProps> = ({
  userId,
  sets: allSets,
  reviewBadge,
  buildingSets: allBuildingSets,
  assignments,
  loading,
  buildingLoading,
  assignmentsLoading,
  hasOlderAssignments = false,
  onShowOlderAssignments,
  isDriveConnected,
  isAdmin,
  onPlay,
  onEdit,
  onAssign,
  onDeletePersonal,
  onBulkDeletePersonal,
  onDuplicatePersonal,
  isDuplicatingPersonal,
  onDuplicateBuilding,
  isDuplicatingBuilding,
  onDeleteBuilding,
  folderDeleteActions,
  onConvertToLiveTour,
  isConvertingToLiveTour,
  onMoveToHelpCenter,
  isMovingToHelpCenter,
  onExport,
  onImport,
  importFocusCounter = 0,
  onCreateNewPersonal,
  onCreateNewBuilding,
  onOpenAIAuthoring,
  onReorderPersonal,
  recentSessionIds,
  onViewResults,
  onAssignmentCopyLink,
  onAssignmentOpenResults,
  onAssignmentArchive,
  onAssignmentEditClasses,
  onAssignmentUnarchive,
  onAssignmentDelete,
  onAssignmentDeleteMany,
  onAssignmentPublishMany,
  onAssignmentPublishScores,
  onAssignmentUnpublishScores,
  assignmentMode = 'submissions',
  onError,
  classLifecycle,
  rosters = NO_ROSTERS,
  assignedFocusCounter = 0,
  initialTab = 'library',
  visibleTabs,
  canRecordTour = true,
}) => {
  const { t } = useTranslation();
  const sets = useMemo(
    () => (isAdmin ? allSets.filter(listsPersonal) : allSets),
    [allSets, isAdmin]
  );
  const buildingSets = useMemo(
    () => allBuildingSets.filter(listsBuilding),
    [allBuildingSets]
  );
  const isViewOnly = assignmentMode === 'view-only';
  const primaryActionLabel = isViewOnly ? 'Share' : 'Assign';
  const auth = React.useContext(AuthContext);
  const aiAuthoring =
    !!auth?.canAccessFeature('gemini-functions') &&
    !!auth?.canAccessFeature('guided-learning-ai');
  const [tabState, setTab] = React.useState<LibraryTab>(initialTab);
  const pageOn =
    classLifecycle !== undefined && !!auth?.canAccessFeature('assignment-page');
  const assignedOn =
    pageOn ||
    (classLifecycle !== undefined && !!auth?.canAccessFeature('assigned-tab'));
  const tab: LibraryTab =
    assignedOn && tabState === 'archive' ? 'active' : tabState;
  const [seenAssignedFocus, setSeenAssignedFocus] =
    React.useState(assignedFocusCounter);
  if (assignedFocusCounter !== seenAssignedFocus) {
    setSeenAssignedFocus(assignedFocusCounter);
    if (assignedOn) setTab('active');
  }

  const showAssigned = useCallback(() => setTab('active'), []);
  const assignedLinkFor = useAssignedRowLink(GUIDED_LEARNING_ROW_LINK, {
    assignments,
    flagOn: !!auth?.canAccessFeature('assignment-page'),
    inWidget: classLifecycle !== undefined,
    rosters,
    onShowAssigned: showAssigned,
  });

  const selection = useLibrarySelection();
  const [selectionMode, setSelectionMode] = React.useState(false);
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const { showConfirm } = useDialog();
  const [prevTab, setPrevTab] = React.useState(tab);
  if (prevTab !== tab) {
    setPrevTab(tab);
    if (tab !== 'library' && selectionMode) {
      setSelectionMode(false);
      selection.clear();
    }
  }

  const folderState = useFolders(userId, 'guided_learning');
  const [folderPickerTarget, setFolderPickerTarget] = React.useState<{
    rawId: string;
    title: string;
    folderId: string | null;
    sourceKey?: string;
  } | null>(null);
  const buildingSourceKeys = useMemo(
    () => [...buildingSets.map((set) => `building:${set.id}`)],
    [buildingSets]
  );
  const sourceFolders = useSourceFolders({
    userId,
    widget: 'guided_learning',
    enabled: true,
    sourceKeys: buildingSourceKeys,
    ownFolders: folderState.folders,
  });
  const { folderIdOf } = sourceFolders;
  const entryFolderId = useCallback(
    (e: LibraryEntry) =>
      e.source === 'personal' ? (e.folderId ?? null) : folderIdOf(e.id),
    [folderIdOf]
  );

  const libraryBuildingCount = buildingSourceKeys.length;
  const folderItemCounts = useMemo(() => {
    const counts = countItemsByFolder(sets);
    if (libraryBuildingCount > 0) {
      counts[ROOT_FOLDER_COUNT_KEY] =
        (counts[ROOT_FOLDER_COUNT_KEY] ?? 0) + libraryBuildingCount;
    }
    return counts;
  }, [sets, libraryBuildingCount]);
  const folderView = useFolderViewSidebar({
    setFolderColor: folderState.setFolderColor,
    reorderSiblings: folderState.reorderSiblings,
    noun: { one: 'set', many: 'sets' },
    items: sets,
    placed: sourceFolders.placed,
    ...folderDeleteActions,
  });

  const allEntries = useMemo(
    () => buildLibraryEntries(sets, buildingSets),
    [sets, buildingSets]
  );
  const lastAssignedAt = useMemo(
    () => latestAssignedAt(assignments, (a) => `personal:${a.setId}`),
    [assignments]
  );
  const entryRecentAt = useCallback(
    (e: LibraryEntry) =>
      Math.max(e.updatedAt ?? e.createdAt ?? 0, lastAssignedAt.get(e.id) ?? 0),
    [lastAssignedAt]
  );

  const sourceFilter: LibraryFilter = {
    id: 'source',
    label: 'Source',
    options: [
      { value: 'personal', label: 'Personal' },
      { value: 'building', label: 'Building' },
    ],
    visible: isAdmin,
  };

  const view = useFolderLibraryView<LibraryEntry>({
    items: allEntries,
    folderView: {
      library: 'guided_learning',
      userId,
      folders: sourceFolders.folders,
      foldersLoading: folderState.loading,
      reorderSiblings: folderState.reorderSiblings,
      getId: LIBRARY_GET_ID,
      getFolderId: entryFolderId,
      getRecentAt: entryRecentAt,
      itemNoun: SET_NOUN,
    },
    initialSort: LIBRARY_INITIAL_SORT,
    initialViewMode: 'list',
    searchFields: LIBRARY_SEARCH_FIELDS,
    sortComparators: LIBRARY_SORT_COMPARATORS,
    filterPredicates: LIBRARY_FILTER_PREDICATES,
  });

  const activeTypeFilter = view.state.filterValues.type ?? '';
  const typeFilter: LibraryFilter = {
    id: 'type',
    label: 'Type',
    options: [
      { value: TOUR_TYPE, label: 'Live tours' },
      { value: 'activity', label: 'Activities' },
    ],
    visible: activeTypeFilter !== '',
  };

  const activeSourceFilter = view.state.filterValues.source ?? '';
  const isBuildingFiltered = activeSourceFilter === 'building';
  const libraryItems = view.visibleItems;

  const [seenImportFocus, setSeenImportFocus] = useState(importFocusCounter);
  if (importFocusCounter !== seenImportFocus) {
    setSeenImportFocus(importFocusCounter);
    if (isBuildingFiltered) {
      view.toolbarProps.onFilterChange?.('source', 'personal');
    }
  }

  const personalEntries = useMemo(
    () => libraryItems.filter((e) => e.source === 'personal'),
    [libraryItems]
  );

  const onReorderCommit = useCallback(
    async (orderedIds: string[]) => {
      const personalIds = orderedIds
        .filter((id) => id.startsWith('personal:'))
        .map((id) => id.slice('personal:'.length));
      await onReorderPersonal(personalIds);
    },
    [onReorderPersonal]
  );

  const reorder = useSortableReorder<LibraryEntry>({
    items: libraryItems,
    getId: LIBRARY_GET_ID,
    onCommit: onReorderCommit,
  });

  const { moveItem } = folderState;
  const moveSetToFolder = useCallback(
    async (rawId: string, folderId: string | null): Promise<void> => {
      if (!userId) return;
      try {
        await moveItem(rawId, folderId);
      } catch {
        onError?.('That set could not be moved.');
      }
    },
    [userId, moveItem, onError]
  );
  const { move: moveSource } = sourceFolders;
  const fileBuildingSet = useCallback(
    async (sourceKey: string, folderId: string | null): Promise<void> => {
      try {
        await moveSource(sourceKey, folderId);
      } catch {
        onError?.('That set could not be moved.');
      }
    },
    [moveSource, onError]
  );
  const handleDropOnFolder = useCallback(
    async (itemId: string, folderId: string | null): Promise<void> => {
      if (itemId.startsWith('building:')) {
        await fileBuildingSet(itemId, folderId);
        return;
      }
      if (!itemId.startsWith('personal:') || isSourceFolderId(folderId)) return;
      await moveSetToFolder(itemId.slice('personal:'.length), folderId);
    },
    [moveSetToFolder, fileBuildingSet]
  );

  const handleBulkDelete = useCallback(async (): Promise<void> => {
    if (selection.count === 0) return;
    const targets = Array.from(selection.selectedIds).flatMap((id) => {
      if (!id.startsWith('personal:')) return [];
      const entry = allEntries.find((e) => e.id === id);
      return entry?.driveFileId
        ? [
            {
              setId: id.slice('personal:'.length),
              driveFileId: entry.driveFileId,
            },
          ]
        : [];
    });
    if (targets.length === 0) return;
    setBulkBusy(true);
    try {
      if (await onBulkDeletePersonal(targets)) {
        selection.clear();
        setSelectionMode(false);
      }
    } finally {
      setBulkBusy(false);
    }
  }, [selection, allEntries, onBulkDeletePersonal]);

  const handleBulkMove = useCallback(
    async (folderId: string | null): Promise<void> => {
      if (!userId || selection.count === 0) return;
      const ids = Array.from(selection.selectedIds).filter((id) =>
        id.startsWith('personal:')
      );
      setBulkBusy(true);
      try {
        const results = await Promise.allSettled(
          ids.map((id) => moveItem(id.slice('personal:'.length), folderId))
        );
        const failed = results.filter((r) => r.status === 'rejected').length;
        if (failed > 0) {
          onError?.(`${failed} set${failed === 1 ? '' : 's'} failed to move.`);
        }
        selection.clear();
        setSelectionMode(false);
      } finally {
        setBulkBusy(false);
      }
    },
    [userId, selection, moveItem, onError]
  );

  const reorderDragActive =
    !view.reorderLocked &&
    activeSourceFilter === 'personal' &&
    personalEntries.length >= 2;
  const enableCardDrag = Boolean(userId) || reorderDragActive;

  const handleReorderDrop = useCallback(
    (orderedIds: string[]) => {
      if (!reorderDragActive || !view.prepareReorder()) return;
      void reorder.handleReorder(orderedIds);
    },
    [reorder, reorderDragActive, view]
  );

  const activeAssignments = useMemo(
    () => assignments.filter((a) => a.status === 'active'),
    [assignments]
  );
  const archivedAssignments = useMemo(
    () => assignments.filter((a) => a.status === 'archived'),
    [assignments]
  );

  const primaryAction = isBuildingFiltered
    ? {
        label: 'New Building Set',
        icon: Plus,
        onClick: onCreateNewBuilding,
      }
    : {
        label: 'New set',
        icon: Plus,
        onClick: onCreateNewPersonal,
      };

  const headerSecondary = [
    ...(isAdmin && canRecordTour
      ? [
          {
            label: 'Record a tour',
            icon: Circle,
            onClick: requestRecordTour,
          },
        ]
      : []),
    ...(aiAuthoring && onOpenAIAuthoring
      ? [
          {
            label: 'AI',
            icon: Wand2,
            onClick: () =>
              onOpenAIAuthoring(isBuildingFiltered ? 'building' : 'personal'),
          },
        ]
      : []),
    ...(onImport
      ? [
          {
            label: 'Import',
            icon: Upload,
            onClick: onImport,
            disabled: !isDriveConnected,
            disabledReason: 'Connect Google Drive to import activities.',
          },
        ]
      : []),
  ];
  const secondaryActions =
    headerSecondary.length > 0 ? headerSecondary : undefined;

  const showDriveBanner =
    tab === 'library' && !isDriveConnected && !isBuildingFiltered;

  const moveToHelpCenter = async (entry: LibraryEntry, rawId: string) => {
    if (!onMoveToHelpCenter) return;
    if (entry.buildingEntry) {
      const ok = await showConfirm(
        "It leaves every teacher's building library and is hidden in the Help Center until you publish it.",
        {
          title: 'Move to Help Center',
          confirmLabel: 'Move',
        }
      );
      if (!ok) return;
    }
    await onMoveToHelpCenter(rawId, entry.driveFileId, entry.buildingEntry);
  };

  const renderLibraryCard = (
    entry: LibraryEntry,
    index?: number
  ): React.ReactElement => {
    const rawId =
      entry.source === 'personal'
        ? entry.id.slice('personal:'.length)
        : entry.id.slice('building:'.length);
    const badges: LibraryBadge[] = [
      { label: MODE_LABELS[entry.mode], tone: 'info' },
    ];
    if (entry.source === 'building') {
      badges.push({ label: 'Building', tone: 'warn' });
    }
    if (entry.movedToHelpCenter) {
      badges.push({ label: 'Moved to Help Center', tone: 'neutral' });
    }
    const review = reviewBadge?.(entry, () =>
      onEdit(rawId, entry.driveFileId, entry.buildingEntry)
    );
    if (review) badges.push(review);

    const isBuildingEntry = entry.source === 'building';
    const placedChip = isBuildingEntry
      ? sourceFolders.placedChip(entry.id)
      : null;
    const canEdit = isBuildingEntry ? isAdmin : true;
    const canDelete = isBuildingEntry ? isAdmin && !placedChip : true;

    const secondary: LibraryMenuAction[] = [];

    if (canEdit) {
      secondary.push({
        id: 'edit',
        label: 'Edit',
        icon: Pencil,
        onClick: () => onEdit(rawId, entry.driveFileId, entry.buildingEntry),
      });
    }

    const play = () => onPlay(rawId, entry.driveFileId, entry.buildingEntry);

    if (isAdmin && onConvertToLiveTour) {
      secondary.push({
        id: 'convert-to-live-tour',
        label: t('glStudio.convertToLiveTour'),
        icon: MousePointerClick,
        disabled: isConvertingToLiveTour?.(rawId),
        disabledReason: t('glStudio.convertingToLiveTour'),
        onClick: () =>
          void onConvertToLiveTour(
            rawId,
            entry.driveFileId,
            entry.buildingEntry
          ),
      });
    }

    const recentSessionId = recentSessionIds[rawId];
    if (recentSessionId) {
      secondary.push({
        id: 'results',
        label: 'View Results',
        icon: BarChart2,
        onClick: () => onViewResults(recentSessionId),
      });
    }

    if (onExport && (entry.driveFileId || entry.buildingEntry)) {
      secondary.push({
        id: 'export',
        label: 'Export (.gl.json)',
        icon: Download,
        onClick: () => onExport(rawId, entry.driveFileId, entry.buildingEntry),
      });
    }

    if (entry.source === 'personal') {
      if (onDuplicatePersonal && entry.driveFileId) {
        const fileId = entry.driveFileId;
        secondary.push(
          buildDuplicateAction(
            { id: rawId, title: entry.title },
            () => void onDuplicatePersonal(rawId, fileId),
            {
              disabled: isDuplicatingPersonal?.(rawId),
              disabledReason: 'Duplicating…',
            }
          )
        );
      }
      secondary.push(
        buildMoveToFolderAction({
          onOpenPicker: () =>
            setFolderPickerTarget({
              rawId,
              title: entry.title,
              folderId: entry.folderId ?? null,
            }),
          disabled: !userId,
        })
      );
    } else if (entry.source === 'building') {
      if (isAdmin && onDuplicateBuilding) {
        secondary.push(
          buildDuplicateAction(
            { id: rawId, title: entry.title },
            () => void onDuplicateBuilding(rawId),
            {
              disabled: isDuplicatingBuilding?.(rawId),
              disabledReason: 'Duplicating…',
            }
          )
        );
      }
      secondary.push(
        buildMoveToFolderAction({
          onOpenPicker: () =>
            setFolderPickerTarget({
              rawId,
              title: entry.title,
              folderId: placedChip ? folderIdOf(entry.id) : null,
              sourceKey: entry.id,
            }),
          disabled: !userId,
        })
      );
    }

    if (isAdmin && onMoveToHelpCenter && !entry.movedToHelpCenter) {
      secondary.push({
        id: 'help-center',
        label: 'Move to Help Center',
        icon: LifeBuoy,
        disabled: isMovingToHelpCenter?.(rawId),
        disabledReason: 'Moving…',
        onClick: () => void moveToHelpCenter(entry, rawId),
      });
    }

    if (placedChip) {
      secondary.push({
        id: 'remove-from-folder',
        label: 'Remove from folder',
        icon: FolderMinus,
        onClick: () => void fileBuildingSet(entry.id, null),
      });
    }

    if (canDelete) {
      secondary.push({
        id: 'delete',
        label: 'Delete',
        icon: Trash2,
        destructive: true,
        onClick: () => {
          if (entry.source === 'personal' && entry.driveFileId) {
            void onDeletePersonal(rawId, entry.driveFileId);
          } else if (entry.source === 'building') {
            void onDeleteBuilding(rawId);
          }
        },
      });
    }

    const subtitle = (
      <SubtitleWithAssignedLink link={assignedLinkFor(rawId)}>
        <span>
          {entry.stepCount} step{entry.stepCount === 1 ? '' : 's'}
          {' · Updated '}
          {formatDate(entry.updatedAt)}
        </span>
      </SubtitleWithAssignedLink>
    );

    const thumbnail = entry.imageUrl ? (
      <img
        src={entry.imageUrl}
        alt=""
        aria-hidden="true"
        className="h-full w-full object-cover"
        loading="lazy"
        decoding="async"
      />
    ) : (
      <BookOpen
        className="text-slate-400"
        style={{ width: 'min(20px, 5cqmin)', height: 'min(20px, 5cqmin)' }}
        aria-hidden="true"
      />
    );

    const isPersonal = entry.source === 'personal';
    const selectable = isPersonal && selectionMode;
    return (
      <LibraryItemCard<LibraryEntry>
        key={entry.id}
        id={entry.id}
        title={entry.title}
        subtitle={subtitle}
        thumbnail={thumbnail}
        badges={badges}
        secondaryPrimaryAction={
          onAssign ? { label: 'Play', icon: Play, onClick: play } : undefined
        }
        primaryAction={
          onAssign
            ? {
                label: primaryActionLabel,
                icon: Link2,
                onClick: () =>
                  onAssign(rawId, entry.driveFileId, entry.buildingEntry),
              }
            : { label: 'Play', icon: Play, onClick: play }
        }
        secondaryActions={secondary}
        onClick={
          canEdit
            ? () => onEdit(rawId, entry.driveFileId, entry.buildingEntry)
            : play
        }
        sortable={enableCardDrag && !selectionMode}
        viewMode={view.state.viewMode}
        meta={entry}
        selectionMode={selectable}
        selected={selectable && selection.isSelected(entry.id)}
        onSelectionToggle={
          selectable ? () => selection.toggle(entry.id) : undefined
        }
        tourIndex={index}
        tourWidgetType="guided-learning"
      />
    );
  };

  const assignmentSecondary = (
    a: GuidedLearningAssignment,
    mode: 'active' | 'archive'
  ): LibraryMenuAction[] => {
    const isViewOnly = a.assignmentMode === 'view-only';
    const studentLink = `${window.location.origin}/guided-learning/${a.sessionId}`;
    const secondary: LibraryMenuAction[] = [];
    if (!isViewOnly) {
      secondary.push({
        id: 'copy',
        label: 'Copy student link',
        icon: Copy,
        onClick: () => onAssignmentCopyLink(a),
      });
    }
    secondary.push({
      id: 'open',
      label: 'Open student link',
      icon: ExternalLink,
      onClick: () => window.open(studentLink, '_blank', 'noopener'),
    });

    if (
      mode === 'active' &&
      !isViewOnly &&
      onAssignmentEditClasses &&
      canEditAssignmentClasses(a)
    ) {
      secondary.push({
        id: 'edit-classes',
        label: EDIT_CLASSES_LABEL,
        icon: Users,
        onClick: () => onAssignmentEditClasses(a),
        anchor: tourTypeAttr(
          'library-shell.archive-edit-classes',
          'guided-learning'
        ),
      });
    }
    if (mode === 'active') {
      secondary.push({
        id: 'archive',
        label: isViewOnly ? 'End share' : CLOSE_ALL_LABEL,
        icon: ArchiveIcon,
        onClick: () => onAssignmentArchive(a),
      });
    } else if (!isViewOnly) {
      secondary.push({
        id: 'unarchive',
        label: 'Move to In Progress',
        icon: RotateCcw,
        onClick: () => onAssignmentUnarchive(a),
      });
    }

    if (mode === 'archive' && !isViewOnly && onAssignmentPublishScores) {
      const isPublished =
        a.scoreVisibility !== undefined && a.scoreVisibility !== 'none';
      secondary.push({
        id: 'publish-scores',
        label: isPublished ? 'Update published scores' : 'Publish scores',
        icon: Send,
        onClick: () => void onAssignmentPublishScores(a),
      });
    }
    if (
      mode === 'archive' &&
      !isViewOnly &&
      onAssignmentUnpublishScores &&
      a.scoreVisibility !== undefined &&
      a.scoreVisibility !== 'none'
    ) {
      secondary.push({
        id: 'unpublish-scores',
        label: 'Unpublish scores',
        icon: EyeOff,
        onClick: async () => {
          const ok = await showConfirm(
            'Students will no longer be able to see their scores or responses. You can republish anytime.',
            {
              title: 'Unpublish scores',
              variant: 'danger',
              confirmLabel: 'Unpublish',
            }
          );
          if (ok) await onAssignmentUnpublishScores(a);
        },
      });
    }

    secondary.push({
      id: 'delete',
      label: 'Delete permanently',
      icon: Trash2,
      destructive: true,
      onClick: () => onAssignmentDelete(a),
    });

    return secondary;
  };

  const renderAssignmentCard = (
    a: GuidedLearningAssignment,
    mode: 'active' | 'archive',
    index?: number
  ): React.ReactElement => {
    const isViewOnly = a.assignmentMode === 'view-only';
    const badges: LibraryBadge[] =
      mode === 'active'
        ? [
            {
              label: isViewOnly ? 'Shared' : 'Live',
              tone: 'success',
              dot: true,
            },
          ]
        : [
            {
              label: isViewOnly ? 'Closed' : 'Archived',
              tone: 'neutral',
            },
          ];

    if (a.source === 'building') {
      badges.push({ label: 'Building', tone: 'warn' });
    }
    if (a.targetSkippedCount) {
      badges.push({
        label: `${a.targetSkippedCount} skipped`,
        tone: 'warn',
      });
    }

    const picked = pickedStudents(a, rosters);
    const subtitle = (
      <span className="inline-flex items-center gap-2">
        <span>
          {mode === 'active' ? 'Assigned ' : 'Archived '}
          {formatDate(
            mode === 'active' ? a.createdAt : (a.archivedAt ?? a.updatedAt)
          )}
        </span>
        {isViewOnly && (
          <ShareViewCount
            collection="guided_learning_sessions"
            sessionId={a.sessionId}
          />
        )}
        {picked && (
          <AssignmentClassNames
            names={(a.rosterIds ?? []).map(
              (id) => rosters.find((r) => r.id === id)?.name
            )}
            picked={picked}
          />
        )}
        <ExcludedStudentCount assignment={a} />
      </span>
    );

    const secondary = assignmentSecondary(a, mode);

    const assignmentIsViewOnly = isViewOnly;
    const primaryAction = assignmentIsViewOnly
      ? mode === 'active'
        ? {
            label: 'Copy link',
            icon: Copy,
            onClick: () => onAssignmentCopyLink(a),
          }
        : undefined
      : {
          label: 'View Results',
          icon: BarChart2,
          onClick: () => onAssignmentOpenResults(a),
        };

    const iconActions =
      assignmentIsViewOnly && mode === 'archive'
        ? [
            {
              id: 'reactivate',
              label: 'Reactivate share',
              icon: RotateCcw,
              tone: 'primary' as const,
              onClick: () => onAssignmentUnarchive(a),
            },
          ]
        : undefined;

    return (
      <LibraryItemCard<GuidedLearningAssignment>
        key={a.id}
        id={a.id}
        title={a.setTitle}
        subtitle={subtitle}
        badges={badges}
        primaryAction={primaryAction}
        iconActions={iconActions}
        secondaryActions={secondary}
        sortable={false}
        viewMode="list"
        onClick={
          assignmentIsViewOnly ? undefined : () => onAssignmentOpenResults(a)
        }
        tourIndex={index}
        tourWidgetType="guided-learning"
      />
    );
  };

  const renderLibraryTab = () => {
    if (loading || buildingLoading) {
      return (
        <LibraryListLoading>
          <div
            className="flex items-center justify-center text-slate-500"
            style={{ height: 'min(160px, 40cqmin)' }}
          >
            <Spinner
              size="ml"
              style={{
                width: 'min(20px, 5cqmin)',
                height: 'min(20px, 5cqmin)',
              }}
            />
          </div>
        </LibraryListLoading>
      );
    }

    return (
      <div className="flex" style={{ gap: 'min(12px, 3cqmin)' }}>
        <div className="flex-1 min-w-0 flex flex-col">
          {showDriveBanner && (
            <div
              className="rounded-xl border border-amber-200 bg-amber-50 font-medium text-amber-800"
              style={{
                marginBottom: 'min(12px, 3cqmin)',
                paddingInline: 'min(12px, 3cqmin)',
                paddingBlock: 'min(8px, 2cqmin)',
                fontSize:
                  'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              Sign out and back in to allow Drive access for your sets.
            </div>
          )}

          {selectionMode && selection.count > 0 && (
            <div style={{ marginBottom: 'min(12px, 3cqmin)' }}>
              <BulkActionBar
                count={selection.count}
                onClear={() => {
                  selection.clear();
                  setSelectionMode(false);
                }}
                folders={folderState.folders}
                onMove={handleBulkMove}
                onDelete={handleBulkDelete}
                busy={bulkBusy}
              />
            </div>
          )}

          <LibraryGrid<LibraryEntry>
            items={reorder.orderedItems}
            getId={(e) => e.id}
            renderCard={renderLibraryCard}
            onReorder={handleReorderDrop}
            dragDisabled={!enableCardDrag}
            reorderLocked={reorderDragActive ? view.reorderLocked : false}
            reorderLockedReason={
              reorderDragActive ? view.reorderLockedReason : undefined
            }
            layout={view.state.viewMode}
            useExternalDndContext={Boolean(userId)}
            emptyState={
              <ScaledEmptyState
                icon={BookOpen}
                titleClassName="text-slate-700"
                subtitleClassName="text-slate-500"
                title="No sets yet"
                subtitle={
                  isBuildingFiltered
                    ? isAdmin
                      ? 'Use New Building Set or AI to add one.'
                      : undefined
                    : 'Select New set to make one.'
                }
              />
            }
          />
        </div>
      </div>
    );
  };

  const renderAssignedTab = () => (
    <RunAssignedTab<GuidedLearningAssignment>
      page={pageOn}
      makeUp={
        pageOn
          ? {
              kind: 'guided-learning',
              accent: LIBRARY_HEADER_ACCENTS['guided-learning'],
            }
          : undefined
      }
      assignments={assignments}
      loading={assignmentsLoading}
      rosters={rosters}
      collections={GL_CLASS_COLLECTIONS}
      lifecycle={classLifecycle ?? null}
      onBulkDelete={onAssignmentDeleteMany}
      onBulkPublish={onAssignmentPublishMany}
      tourWidgetType="guided-learning"
      emptyTitle="Nothing active"
      emptySub={
        isViewOnly
          ? 'Share a set from the Library.'
          : 'Assign a set from the Library.'
      }
      title={(a) => a.setTitle}
      viewOnly={(a) => a.assignmentMode === 'view-only'}
      toInput={guidedLearningAssignedInput}
      responsesPath={(a) => `guided_learning_sessions/${a.sessionId}/responses`}
      toResponses={(_a, docs) =>
        docs.map((d) =>
          guidedLearningAssignedResponse(d as GuidedLearningResponse)
        )
      }
      onResults={onAssignmentOpenResults}
      onPublish={
        onAssignmentPublishScores
          ? (a) => void onAssignmentPublishScores(a)
          : undefined
      }
      fallbackPrimary={(a) => ({
        label: 'Copy link',
        onClick: () => onAssignmentCopyLink(a),
      })}
      menu={(a) =>
        assignmentSecondary(a, a.status === 'archived' ? 'archive' : 'active')
      }
      replacedMenuIds={['archive', 'unarchive']}
      normalize={readClockEnded}
      footer={
        hasOlderAssignments && onShowOlderAssignments ? (
          <button
            type="button"
            {...tourAttr('gl-manager.show-older')}
            onClick={onShowOlderAssignments}
            className="self-center rounded-lg px-3 py-1.5 font-semibold text-brand-blue-primary hover:bg-slate-100"
            style={{
              fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {t('glAssignments.showOlder')}
          </button>
        ) : undefined
      }
    />
  );

  const renderAssignmentTab = (mode: 'active' | 'archive') => {
    if (assignmentsLoading) {
      return (
        <div
          className="flex items-center justify-center text-slate-500"
          style={{ height: 'min(160px, 40cqmin)' }}
        >
          <Spinner
            size="ml"
            style={{ width: 'min(20px, 5cqmin)', height: 'min(20px, 5cqmin)' }}
          />
        </div>
      );
    }
    const list = mode === 'active' ? activeAssignments : archivedAssignments;
    const showOlderButton =
      mode === 'archive' && hasOlderAssignments && onShowOlderAssignments ? (
        <button
          type="button"
          {...tourAttr('gl-manager.show-older')}
          onClick={onShowOlderAssignments}
          className="self-center rounded-lg px-3 py-1.5 font-semibold text-brand-blue-primary hover:bg-slate-100"
          style={{
            fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {t('glAssignments.showOlder')}
        </button>
      ) : null;
    if (list.length === 0) {
      return (
        <div className="flex flex-col">
          <ScaledEmptyState
            icon={mode === 'active' ? Play : ArchiveIcon}
            titleClassName="text-slate-700"
            subtitleClassName="text-slate-500"
            title={
              mode === 'active'
                ? 'No live assignments'
                : 'No archived assignments'
            }
            subtitle={
              mode === 'active'
                ? 'Assign a set from the Library tab to get started.'
                : 'Archived assignments will appear here.'
            }
          />
          {showOlderButton}
        </div>
      );
    }
    return (
      <div className="flex flex-col">
        {list.map((a, index) => renderAssignmentCard(a, mode, index))}
        {showOlderButton}
      </div>
    );
  };

  const folderSidebarSlot =
    tab === 'library' && userId ? (
      <FolderSidebar
        widget="guided_learning"
        folders={sourceFolders.folders}
        loading={folderState.loading}
        error={folderState.error}
        selectedFolderId={view.selectedFolderId}
        onSelectFolder={view.onSelectFolder}
        folderView={view.folderView}
        itemCounts={folderItemCounts}
        onCreateFolder={folderState.createFolder}
        onRenameFolder={folderState.renameFolder}
        onMoveFolder={folderState.moveFolder}
        onDeleteFolder={folderState.deleteFolder}
        {...folderView}
        enableDrop
        anchors={{
          newFolder: tourAttr('gl-manager.folder-new'),
          root: tourAttr('gl-manager.folder-root'),
          newFolderInput: tourAttr('gl-manager.folder-name'),
        }}
      />
    ) : undefined;

  const orderedIds = reorder.orderedItems.map((e) => e.id);

  const renderDragOverlay = (activeId: string): React.ReactNode => {
    const entry = reorder.orderedItems.find((e) => e.id === activeId);
    if (!entry) return null;
    const thumbnail = entry.imageUrl ? (
      <img
        src={entry.imageUrl}
        alt=""
        aria-hidden="true"
        className="h-full w-full object-cover"
        loading="lazy"
        decoding="async"
      />
    ) : (
      <BookOpen
        className="text-slate-400"
        style={{ width: 'min(20px, 5cqmin)', height: 'min(20px, 5cqmin)' }}
        aria-hidden="true"
      />
    );
    const subtitle = (
      <span>
        {entry.stepCount} step{entry.stepCount === 1 ? '' : 's'}
        {' · Updated '}
        {formatDate(entry.updatedAt)}
      </span>
    );
    return (
      <LibraryItemCard<LibraryEntry>
        id={entry.id}
        title={entry.title}
        subtitle={subtitle}
        thumbnail={thumbnail}
        badges={[{ label: MODE_LABELS[entry.mode], tone: 'info' }]}
        primaryAction={{
          label: onAssign ? primaryActionLabel : 'Play',
          icon: onAssign ? Link2 : Play,
          onClick: () => undefined,
        }}
        viewMode={view.state.viewMode}
        sortable={false}
        isDragOverlay
        meta={entry}
      />
    );
  };

  const shell = (
    <LibraryShell
      widgetLabel="Guided Learning"
      widgetType="guided-learning"
      folderView={view.folderView}
      folderViewMode={view.state.viewMode}
      tab={tab}
      onTabChange={setTab}
      visibleTabs={visibleTabs}
      assignedLayout={assignedOn}
      counts={{
        library: allEntries.length,
        active: assignedOn ? undefined : activeAssignments.length,
        archive: assignedOn ? undefined : archivedAssignments.length,
      }}
      tabLabels={isViewOnly ? { active: 'Shared' } : undefined}
      primaryAction={tab === 'library' ? primaryAction : undefined}
      secondaryActions={tab === 'library' ? secondaryActions : undefined}
      filterSidebarSlot={folderSidebarSlot}
      toolbarSlot={
        tab === 'library' ? (
          <LibraryToolbar
            {...view.toolbarProps}
            sortOptions={SORT_OPTIONS}
            filters={[sourceFilter, typeFilter]}
            searchPlaceholder="Search sets…"
            widgetType="guided-learning"
            rightSlot={
              <span
                className="flex items-center"
                style={{ gap: 'min(8px, 2cqmin)' }}
              >
                {isBuildingFiltered && (
                  <SectionLabel
                    as="span"
                    size="inherit"
                    block={false}
                    className="inline-flex items-center"
                    style={{
                      gap: 'min(4px, 1cqmin)',
                      fontSize:
                        'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    <Building2
                      style={{
                        width: 'min(12px, 3.5cqmin)',
                        height: 'min(12px, 3.5cqmin)',
                      }}
                    />
                    Building library
                  </SectionLabel>
                )}
                {userId && (
                  <button
                    type="button"
                    {...tourAttr('gl-manager.select-mode')}
                    onClick={() => {
                      if (selectionMode) {
                        selection.clear();
                        setSelectionMode(false);
                      } else {
                        setSelectionMode(true);
                      }
                    }}
                    className={`inline-flex items-center rounded-lg font-bold uppercase tracking-wider transition-colors ${
                      selectionMode
                        ? 'bg-brand-blue-primary text-white hover:bg-brand-blue-dark'
                        : 'bg-white/70 text-slate-600 hover:bg-white hover:text-slate-800'
                    }`}
                    style={{
                      gap: 'min(6px, 1.5cqmin)',
                      paddingInline: 'min(10px, 2.5cqmin)',
                      paddingBlock: 'min(6px, 1.5cqmin)',
                      fontSize:
                        'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
                    }}
                    aria-pressed={selectionMode}
                    title={
                      selectionMode
                        ? 'Exit selection mode'
                        : 'Enter selection mode'
                    }
                  >
                    <CheckSquare
                      style={{
                        width: 'min(14px, 3.5cqmin)',
                        height: 'min(14px, 3.5cqmin)',
                      }}
                    />
                    {selectionMode ? 'Cancel' : 'Select'}
                  </button>
                )}
              </span>
            }
          />
        ) : undefined
      }
    >
      {tab === 'library' && renderLibraryTab()}
      {tab === 'active' && assignedOn && renderAssignedTab()}
      {tab === 'active' && !assignedOn && renderAssignmentTab('active')}
      {tab === 'archive' && renderAssignmentTab('archive')}
    </LibraryShell>
  );

  const folderPickerDialog = folderPickerTarget ? (
    <FolderPickerPopover
      variant="dialog"
      folders={folderState.folders}
      selectedFolderId={folderPickerTarget.folderId}
      onSelect={(folderId) => {
        if (folderPickerTarget.sourceKey) {
          void fileBuildingSet(folderPickerTarget.sourceKey, folderId);
        } else {
          void moveSetToFolder(folderPickerTarget.rawId, folderId);
        }
      }}
      onClose={() => setFolderPickerTarget(null)}
      title={`Move "${folderPickerTarget.title}" to…`}
      rootAnchor={tourAttr('gl-folder-picker.root')}
      rowAnchor={(id) =>
        tourFieldAttr('gl-folder-picker.folder', 'guided-learning', id)
      }
    />
  ) : null;

  return userId && tab === 'library' ? (
    <>
      <LibraryDndContext
        folderView={view.folderView}
        selectedIds={selection.selectedIds}
        folderActions={folderState}
        itemIds={orderedIds}
        onDropOnFolder={handleDropOnFolder}
        onReorder={handleReorderDrop}
        renderOverlay={renderDragOverlay}
      >
        {shell}
      </LibraryDndContext>
      {folderPickerDialog}
    </>
  ) : (
    <>
      {shell}
      {folderPickerDialog}
    </>
  );
};
