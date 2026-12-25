import { assignmentRowOpen } from '@/components/common/library/assignmentRowOpen';
import { CLOSE_ALL_LABEL } from '@/components/common/library/assigned/closeAll';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import React, { useCallback, useMemo, useState } from 'react';
import {
  Plus,
  FileUp,
  Download,
  Box,
  Globe,
  Play,
  Pencil,
  Trash2,
  Link2,
  Share2,
  BarChart3,
  BookDown,
  Loader2,
  ExternalLink,
  Copy,
  CheckSquare,
  RotateCcw,
  FolderMinus,
  Send,
  Users,
  Monitor,
  Calendar,
  Ban,
} from 'lucide-react';
import { EDIT_CLASSES_LABEL } from '@/components/common/library/AssignmentClassesModal';
import { canEditAssignmentClasses } from '@/utils/assignmentClassEdit';
import type {
  AssignmentMode,
  ClassRoster,
  MiniAppItem,
  GlobalMiniAppItem,
  MiniAppAssignment,
} from '@/types';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { LibraryShell } from '@/components/common/library/LibraryShell';
import { LibraryToolbar } from '@/components/common/library/LibraryToolbar';
import { LibraryGrid } from '@/components/common/library/LibraryGrid';
import { LibraryItemCard } from '@/components/common/library/LibraryItemCard';
import { useAssignedRowLink } from '@/components/common/library/assigned/useAssignedRowLink';
import { MINI_APP_ROW_LINK } from '@/components/common/library/assigned/rowLinkSources';
import { SubtitleWithAssignedLink } from '@/components/common/library/assigned/SubtitleWithAssignedLink';
import { AssignmentArchiveCard } from '@/components/common/library/AssignmentArchiveCard';
import { ViewCountBadge } from '@/components/common/library/ViewCountBadge';
import { useSessionViewCount } from '@/hooks/useSessionViewCount';
import { useAuth } from '@/context/useAuth';
import { AuthContext } from '@/context/AuthContextValue';
import { RunAssignedTab } from '@/components/common/library/assigned/RunAssignedTab';
import type { AssignmentLifecycle } from '@/hooks/useAssignmentClassActions';
import { miniAppAssignedInput } from '@/utils/assignedAdapters';
import { MINI_APP_CLASS_COLLECTIONS } from '../utils/miniAppClassLifecycle';
import { miniAppRowResponses } from '../utils/miniAppAssignedResponses';
import { AssignmentClassNames } from '@/components/common/library/AssignmentClassNames';
import { FolderSidebar } from '@/components/common/library/FolderSidebar';
import { useLibraryFolderShare } from '@/components/common/library/useLibraryFolderShare';
import {
  shareIdFromUrl,
  type FolderLinkAdapter,
} from '@/components/common/library/folderLink';
import { shareMiniApp } from '@/utils/miniAppShare';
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
import { countItemsByFolder } from '@/components/common/library/folderFilters';
import { useFolders } from '@/hooks/useFolders';
import type {
  LibraryBadge,
  LibraryTab,
  LibrarySortDir,
  LibraryFilter,
  LibrarySortOption,
  LibraryMenuAction,
  LibraryPrimaryAction,
  AssignmentStatusBadge,
} from '@/components/common/library/types';
import { buildDuplicateAction } from '@/components/common/library/libraryDuplicate';
import { useFolderViewSidebar } from '@/components/common/library/useFolderViewSidebar';
import type { FolderDeleteActions } from '@/components/common/library/FolderSidebar';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { pickedStudents } from '@/utils/assignedStudents';
import { miniAppCanSubmit } from '@/utils/miniAppSubmitCheck';
import { miniAppSize } from '@/utils/miniAppHtmlFile';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';

const MiniAppRowMeta: React.FC<{ app: MiniAppItem }> = ({ app }) => {
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2">
      <span className="font-mono">
        {(miniAppSize(app) / 1024).toFixed(1)} KB
      </span>
      {!miniAppCanSubmit(app) && (
        <span className="inline-flex items-center gap-1 text-slate-500">
          <Ban className="h-3 w-3 shrink-0" aria-hidden="true" />
          Can&apos;t collect results
        </span>
      )}
    </span>
  );
};

export type MiniAppSource = 'personal' | 'global';

export interface MiniAppManagerProps {
  userId?: string;
  clearsConnectionTab?: boolean;
  tab: LibraryTab;
  onTabChange: (tab: LibraryTab) => void;

  personalLibrary: MiniAppItem[];
  globalLibrary: GlobalMiniAppItem[];

  assignments: MiniAppAssignment[];
  assignmentsLoading?: boolean;

  onCreate: () => void;
  onEdit: (app: MiniAppItem) => void;
  badgesFor?: (app: MiniAppItem) => LibraryBadge[];
  onDelete: (app: MiniAppItem) => unknown;
  onBulkDelete?: (apps: MiniAppItem[]) => Promise<boolean>;
  folderDeleteActions?: FolderDeleteActions;
  onDuplicate?: (app: MiniAppItem) => void | Promise<void>;
  isDuplicating?: (appId: string) => boolean;
  onShare?: (app: MiniAppItem) => void;
  onRun: (app: MiniAppItem) => void;
  onAssign: (app: MiniAppItem) => void;
  onShowAssignments: (app: MiniAppItem) => void;
  onReorder: (nextOrderedIds: string[]) => Promise<void> | void;

  onSaveGlobalToLibrary: (app: GlobalMiniAppItem) => void;
  savingGlobalId: string | null;

  onImport: () => void;
  onExport: () => void;

  onArchiveCopyUrl: (assignment: MiniAppAssignment) => void;
  onArchiveEnd: (assignment: MiniAppAssignment) => void;
  onArchiveReactivate?: (assignment: MiniAppAssignment) => void;
  onArchiveEditClasses?: (assignment: MiniAppAssignment) => void;
  onArchivePublishScores?: (assignment: MiniAppAssignment) => void;
  onArchiveDelete: (assignment: MiniAppAssignment) => void;
  onArchiveDeleteMany?: (assignments: MiniAppAssignment[]) => Promise<number>;
  onArchivePublishMany?: (
    assignments: MiniAppAssignment[]
  ) => void | Promise<boolean>;
  onArchiveOpenApp?: (assignment: MiniAppAssignment) => void;
  onArchiveMonitor?: (
    assignment: MiniAppAssignment,
    classKey?: string | null
  ) => void;
  onArchiveResults?: (
    assignment: MiniAppAssignment,
    classKey?: string | null
  ) => void;
  assignmentClassNames?: (assignment: MiniAppAssignment) => string[];
  classLifecycle?: AssignmentLifecycle | null;
  rosters?: readonly ClassRoster[];

  assignmentMode?: AssignmentMode;

  readOnly?: boolean;
  visibleTabs?: LibraryTab[];
}

const SORT_OPTIONS: LibrarySortOption[] = [
  { key: 'manual', label: 'Manual order', defaultDir: 'asc' },
  { key: 'title', label: 'Title', defaultDir: 'asc' },
  { key: 'createdAt', label: 'Date added', defaultDir: 'desc' },
  { key: 'size', label: 'Size', defaultDir: 'desc' },
];

const SOURCE_FILTER: LibraryFilter = {
  id: 'source',
  label: 'Source',
  options: [
    { value: 'personal', label: 'My apps' },
    { value: 'global', label: 'Global' },
  ],
};

type UnifiedRow =
  | { kind: 'personal'; item: MiniAppItem }
  | { kind: 'global'; item: GlobalMiniAppItem };

function getRowId(row: UnifiedRow): string {
  return `${row.kind}:${row.item.id}`;
}

const APP_NOUN = ['Mini app', 'Mini apps'] as const;

const NO_ROSTERS: readonly ClassRoster[] = [];

function rowFolderId(row: UnifiedRow): string | null {
  return row.kind === 'personal' ? (row.item.folderId ?? null) : null;
}

function getRowTitle(row: UnifiedRow): string {
  return row.item.title;
}

function getRowCreatedAt(row: UnifiedRow): number {
  return row.item.createdAt;
}

function getRowSize(row: UnifiedRow): number {
  return miniAppSize(row.item);
}

function compareStrings(a: string, b: string, dir: LibrarySortDir): number {
  const cmp = a.localeCompare(b, undefined, { sensitivity: 'base' });
  return dir === 'asc' ? cmp : -cmp;
}

function compareNumbers(a: number, b: number, dir: LibrarySortDir): number {
  return dir === 'asc' ? a - b : b - a;
}

const LIBRARY_SEARCH_FIELDS = (row: UnifiedRow): string => row.item.title;

const LIBRARY_INITIAL_SORT = { key: 'manual', dir: 'asc' as const };

const LIBRARY_INITIAL_FILTER_VALUES = { source: 'personal' };

const LIBRARY_SORT_COMPARATORS = {
  manual: () => 0,
  title: (a: UnifiedRow, b: UnifiedRow, dir: LibrarySortDir) =>
    compareStrings(getRowTitle(a), getRowTitle(b), dir),
  createdAt: (a: UnifiedRow, b: UnifiedRow, dir: LibrarySortDir) =>
    compareNumbers(getRowCreatedAt(a), getRowCreatedAt(b), dir),
  size: (a: UnifiedRow, b: UnifiedRow, dir: LibrarySortDir) =>
    compareNumbers(getRowSize(a), getRowSize(b), dir),
};

const FOLDER_VIEW_FILTER_PREDICATES = {
  source: (row: UnifiedRow, value: string): boolean =>
    value === 'personal' || row.kind === value,
};

const MiniAppArchiveRow: React.FC<{
  assignment: MiniAppAssignment;
  mode: 'active' | 'archive';
  status: AssignmentStatusBadge;
  primaryAction?: LibraryPrimaryAction;
  secondaryActions: LibraryMenuAction[];
  onOpen?: () => void;
  tourIndex?: number;
  aligned: boolean;
  classNamesFor?: (assignment: MiniAppAssignment) => string[];
  rosters: readonly ClassRoster[];
}> = ({
  assignment,
  mode,
  status,
  primaryAction,
  secondaryActions,
  onOpen,
  tourIndex,
  aligned,
  classNamesFor,
  rosters,
}) => {
  const isViewOnly = assignment.mode === 'view-only';
  const { canAccessFeature } = useAuth();
  const trackingEnabled = canAccessFeature('share-link-tracking');
  const { count } = useSessionViewCount(
    'mini_app_sessions',
    assignment.sessionId,
    isViewOnly && trackingEnabled
  );
  const classList = !!classNamesFor && !isViewOnly;
  const appTitle = (assignment.appTitle ?? '').trim().toLowerCase();
  const sameTitle =
    !!appTitle &&
    appTitle === (assignment.assignmentName ?? '').trim().toLowerCase();
  return (
    <AssignmentArchiveCard<MiniAppAssignment>
      assignment={assignment}
      mode={mode}
      status={status}
      title={assignment.assignmentName}
      subtitle={sameTitle ? undefined : assignment.appTitle}
      meta={
        <>
          {aligned && (
            <span
              className="inline-flex items-center"
              style={{ gap: 'min(2px, 0.5cqmin)' }}
            >
              <Calendar
                aria-hidden
                style={{
                  width: 'min(12px, 3cqmin)',
                  height: 'min(12px, 3cqmin)',
                }}
              />
              {new Date(assignment.createdAt).toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}
            </span>
          )}
          {isViewOnly && trackingEnabled && <ViewCountBadge count={count} />}
          {!!assignment.targetSkippedCount &&
            assignment.targetSkippedCount > 0 && (
              <span
                className="font-semibold text-amber-600"
                title="These students could not be individually targeted — see PLC/roster changes since assignment"
              >
                {assignment.targetSkippedCount} skipped
              </span>
            )}
          {aligned && classList && (
            <AssignmentClassNames
              names={classNamesFor(assignment)}
              picked={pickedStudents(assignment, rosters)}
            />
          )}
        </>
      }
      primaryAction={primaryAction}
      secondaryActions={secondaryActions}
      onOpen={onOpen}
      tourIndex={tourIndex}
      tourWidgetType="miniApp"
    />
  );
};

export const MiniAppManager: React.FC<MiniAppManagerProps> = ({
  userId,
  clearsConnectionTab = false,
  tab: tabProp,
  onTabChange,
  personalLibrary,
  globalLibrary,
  assignments,
  assignmentsLoading = false,
  onCreate,
  onEdit,
  badgesFor,
  onDelete,
  onBulkDelete,
  folderDeleteActions,
  onDuplicate,
  isDuplicating,
  onShare,
  onRun,
  onAssign,
  onShowAssignments,
  onReorder,
  onSaveGlobalToLibrary,
  savingGlobalId,
  onImport,
  onExport,
  onArchiveCopyUrl,
  onArchiveEnd,
  onArchiveReactivate,
  onArchiveEditClasses,
  onArchivePublishScores,
  onArchiveDelete,
  onArchiveDeleteMany,
  onArchivePublishMany,
  onArchiveOpenApp,
  onArchiveMonitor,
  onArchiveResults,
  assignmentClassNames,
  classLifecycle,
  rosters = NO_ROSTERS,
  assignmentMode = 'submissions',
  readOnly = false,
  visibleTabs,
}) => {
  const isViewOnly = assignmentMode === 'view-only';
  const auth = React.useContext(AuthContext);
  const pageOn =
    classLifecycle !== undefined && !!auth?.canAccessFeature('assignment-page');
  const assignedOn =
    pageOn ||
    (classLifecycle !== undefined && !!auth?.canAccessFeature('assigned-tab'));
  const tab: LibraryTab =
    assignedOn && tabProp === 'archive' ? 'active' : tabProp;
  const showAssigned = useCallback(() => onTabChange('active'), [onTabChange]);
  const assignedLinkFor = useAssignedRowLink(MINI_APP_ROW_LINK, {
    assignments,
    flagOn: !!auth?.canAccessFeature('assignment-page'),
    inWidget: classLifecycle !== undefined,
    rosters,
    onShowAssigned: showAssigned,
  });
  const aligned = !!onArchiveMonitor;
  const appsWithSubmissions = useMemo(
    () =>
      new Set(
        assignments.filter((a) => a.mode !== 'view-only').map((a) => a.appId)
      ),
    [assignments]
  );
  const primaryActionLabel = isViewOnly ? 'Share' : 'Assign';
  const activeAssignments = useMemo(
    () => assignments.filter((a) => a.status === 'active'),
    [assignments]
  );
  const archivedAssignments = useMemo(
    () => assignments.filter((a) => a.status === 'inactive'),
    [assignments]
  );

  const selection = useLibrarySelection();
  const [selectionMode, setSelectionMode] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [prevTab, setPrevTab] = useState(tab);
  if (prevTab !== tab) {
    setPrevTab(tab);
    if (tab !== 'library' && selectionMode) {
      setSelectionMode(false);
      selection.clear();
    }
  }

  const folderState = useFolders(userId, 'miniapp');
  const [folderPickerTarget, setFolderPickerTarget] = useState<{
    id: string;
    title: string;
    folderId: string | null;
    sourceKey?: string;
  } | null>(null);
  const globalSourceKeys = useMemo(
    () => globalLibrary.map((app) => `global:${app.id}`),
    [globalLibrary]
  );
  const sourceFolders = useSourceFolders({
    userId,
    widget: 'miniapp',
    enabled: true,
    sourceKeys: globalSourceKeys,
    ownFolders: folderState.folders,
  });
  const { folderIdOf, move: moveSource } = sourceFolders;
  const folderLink = useMemo<FolderLinkAdapter | undefined>(() => {
    if (!userId) return undefined;
    const byId = new Map(personalLibrary.map((app) => [app.id, app]));
    return {
      library: 'miniApp',
      items: personalLibrary.map((app) => ({
        id: app.id,
        title: app.title,
        folderId: app.folderId ?? null,
      })),
      shareOne: async (id) => {
        const app = byId.get(id);
        if (!app) throw new Error('Mini app not found.');
        return shareIdFromUrl(await shareMiniApp(userId, app));
      },
    };
  }, [userId, personalLibrary]);
  const folderShare = useLibraryFolderShare({
    folders: folderState.folders,
    setFolderPlcSync: folderState.setFolderPlcSync,
    link: folderLink,
  });
  const getFolderIdOfRow = useCallback(
    (row: UnifiedRow) =>
      row.kind === 'global' ? folderIdOf(getRowId(row)) : rowFolderId(row),
    [folderIdOf]
  );
  const fileGlobalApp = useCallback(
    async (sourceKey: string, folderId: string | null): Promise<void> => {
      try {
        await moveSource(sourceKey, folderId);
      } catch (err) {
        console.error('[MiniAppManager] filing a district app failed:', err);
      }
    },
    [moveSource]
  );

  const folderItemCounts = useMemo(
    () => countItemsByFolder(personalLibrary),
    [personalLibrary]
  );
  const folderView = useFolderViewSidebar({
    setFolderColor: folderState.setFolderColor,
    reorderSiblings: folderState.reorderSiblings,
    noun: { one: 'Mini app', many: 'Mini apps' },
    items: personalLibrary,
    placed: sourceFolders.placed,
    ...folderDeleteActions,
  });

  const personalRows = useMemo<UnifiedRow[]>(
    () => personalLibrary.map((item) => ({ kind: 'personal', item })),
    [personalLibrary]
  );
  const globalRows = useMemo<UnifiedRow[]>(
    () => globalLibrary.map((item) => ({ kind: 'global', item })),
    [globalLibrary]
  );

  const onReorderCommit = useCallback(
    async (nextOrderedIds: string[]) => {
      const ids = nextOrderedIds
        .filter((id) => id.startsWith('personal:'))
        .map((id) => id.slice('personal:'.length));
      await onReorder(ids);
    },
    [onReorder]
  );

  const reorderHook = useSortableReorder<UnifiedRow>({
    items: personalRows,
    getId: getRowId,
    onCommit: onReorderCommit,
  });

  const allRows = useMemo<UnifiedRow[]>(
    () => [...reorderHook.orderedItems, ...globalRows],
    [reorderHook.orderedItems, globalRows]
  );

  const lastAssignedAt = useMemo(
    () => latestAssignedAt(assignments, (a) => `personal:${a.appId}`),
    [assignments]
  );
  const rowRecentAt = useCallback(
    (row: UnifiedRow) =>
      Math.max(row.item.createdAt ?? 0, lastAssignedAt.get(getRowId(row)) ?? 0),
    [lastAssignedAt]
  );

  const view = useFolderLibraryView<UnifiedRow>({
    items: allRows,
    folderView: {
      library: 'miniapp',
      userId,
      folders: sourceFolders.folders,
      foldersLoading: folderState.loading,
      reorderSiblings: folderState.reorderSiblings,
      getId: getRowId,
      getFolderId: getFolderIdOfRow,
      getRecentAt: rowRecentAt,
      itemNoun: APP_NOUN,
    },
    initialSort: LIBRARY_INITIAL_SORT,
    initialFilterValues: LIBRARY_INITIAL_FILTER_VALUES,
    searchFields: LIBRARY_SEARCH_FIELDS,
    sortComparators: LIBRARY_SORT_COMPARATORS,
    filterPredicates: FOLDER_VIEW_FILTER_PREDICATES,
    initialViewMode: 'list',
  });

  const source: MiniAppSource =
    (view.state.filterValues.source as MiniAppSource | undefined) ?? 'personal';
  const isGlobalView = source === 'global';

  if (
    isGlobalView &&
    (view.selectedFolderId !== null ||
      view.folderView?.location.kind !== 'folder')
  ) {
    view.resetToTopLevel();
  }

  const primaryAction = readOnly
    ? undefined
    : {
        label: 'New app',
        icon: Plus,
        onClick: onCreate,
      };

  const secondaryActions = readOnly
    ? []
    : [
        {
          label: 'Import',
          icon: FileUp,
          onClick: onImport,
        },
        {
          label: 'Export',
          icon: Download,
          onClick: onExport,
          disabled: personalLibrary.length === 0,
          disabledReason: 'Your library is empty.',
        },
      ];

  const { moveItem } = folderState;
  const moveAppToFolder = useCallback(
    async (rawId: string, folderId: string | null): Promise<void> => {
      if (!userId) return;
      try {
        await moveItem(rawId, folderId);
      } catch (err) {
        console.error('[MiniAppManager] moveItem failed:', err);
      }
    },
    [userId, moveItem]
  );
  const handleDropOnFolder = useCallback(
    async (itemId: string, folderId: string | null): Promise<void> => {
      if (itemId.startsWith('global:')) {
        await fileGlobalApp(itemId, folderId);
        return;
      }
      if (!itemId.startsWith('personal:') || isSourceFolderId(folderId)) return;
      await moveAppToFolder(itemId.slice('personal:'.length), folderId);
    },
    [moveAppToFolder, fileGlobalApp]
  );

  const handleBulkDelete = useCallback(async (): Promise<void> => {
    if (selection.count === 0) return;
    const personalIds = Array.from(selection.selectedIds).filter((id) =>
      id.startsWith('personal:')
    );
    const targets = personalIds.flatMap((id) => {
      const app = personalLibrary.find(
        (a) => a.id === id.slice('personal:'.length)
      );
      return app ? [app] : [];
    });
    if (targets.length === 0) return;
    setBulkBusy(true);
    try {
      if (await onBulkDelete?.(targets)) {
        selection.clear();
        setSelectionMode(false);
      }
    } finally {
      setBulkBusy(false);
    }
  }, [selection, personalLibrary, onBulkDelete]);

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
        results.forEach((result, idx) => {
          if (result.status === 'rejected') {
            console.error(
              '[MiniAppManager] bulk move failed for',
              ids[idx],
              result.reason
            );
          }
        });
        selection.clear();
        setSelectionMode(false);
      } finally {
        setBulkBusy(false);
      }
    },
    [userId, selection, moveItem]
  );

  const folderSidebarSlot =
    tab === 'library' && userId && !isGlobalView ? (
      <FolderSidebar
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
        {...folderShare.sidebarProps}
        enableDrop
        anchors={{
          newFolder: tourTypeAttr('mini-app.folder-new', 'miniApp'),
          root: tourTypeAttr('mini-app.folder-root', 'miniApp'),
          newFolderInput: tourTypeAttr('mini-app.folder-name', 'miniApp'),
        }}
      />
    ) : undefined;

  function renderPersonalCard(
    row: UnifiedRow & { kind: 'personal' },
    index?: number
  ) {
    const app = row.item;
    const viewAssignments: LibraryMenuAction = {
      id: 'assignments',
      label: 'View assignments',
      icon: BarChart3,
      onClick: () => onShowAssignments(app),
    };
    const shareAction: LibraryMenuAction[] = onShare
      ? [
          {
            id: 'share-copy',
            label: 'Share',
            icon: Share2,
            onClick: () => onShare(app),
            anchor: tourTypeAttr('mini-app.card-share', 'miniApp'),
          },
        ]
      : [];
    const secondary: LibraryMenuAction[] = isViewOnly
      ? [
          ...(appsWithSubmissions.has(app.id) ? [viewAssignments] : []),
          {
            id: 'edit',
            label: 'Edit',
            icon: Pencil,
            onClick: () => onEdit(app),
          },
          ...(onDuplicate
            ? [
                buildDuplicateAction(app, () => void onDuplicate(app), {
                  disabled: isDuplicating?.(app.id),
                  disabledReason: 'Duplicating…',
                }),
              ]
            : []),
          ...shareAction,
          buildMoveToFolderAction({
            onOpenPicker: () =>
              setFolderPickerTarget({
                id: app.id,
                title: app.title,
                folderId: app.folderId ?? null,
              }),
            disabled: !userId,
          }),
          {
            id: 'delete',
            label: 'Delete',
            icon: Trash2,
            onClick: () => void onDelete(app),
            destructive: true,
          },
        ]
      : [
          {
            id: 'run',
            label: 'Run app',
            icon: Play,
            onClick: () => onRun(app),
            anchor: tourTypeAttr('mini-app.card-run', 'miniApp'),
          },
          {
            id: 'assignments',
            label: 'View assignments',
            icon: BarChart3,
            onClick: () => onShowAssignments(app),
          },
          {
            id: 'edit',
            label: 'Edit',
            icon: Pencil,
            onClick: () => onEdit(app),
          },
          ...(onDuplicate
            ? [
                buildDuplicateAction(app, () => void onDuplicate(app), {
                  disabled: isDuplicating?.(app.id),
                  disabledReason: 'Duplicating…',
                }),
              ]
            : []),
          ...shareAction,
          buildMoveToFolderAction({
            onOpenPicker: () =>
              setFolderPickerTarget({
                id: app.id,
                title: app.title,
                folderId: app.folderId ?? null,
              }),
            disabled: !userId,
          }),
          {
            id: 'delete',
            label: 'Delete',
            icon: Trash2,
            onClick: () => void onDelete(app),
            destructive: true,
          },
        ];

    const READ_ONLY_SAFE_ACTION_IDS = new Set(['run', 'assignments']);
    const visibleSecondary = readOnly
      ? secondary.filter((a) => READ_ONLY_SAFE_ACTION_IDS.has(a.id))
      : secondary;

    return (
      <LibraryItemCard<MiniAppItem>
        key={getRowId(row)}
        id={getRowId(row)}
        title={app.title}
        badges={badgesFor?.(app)}
        subtitle={
          <SubtitleWithAssignedLink link={assignedLinkFor(app.id)}>
            <MiniAppRowMeta app={app} />
          </SubtitleWithAssignedLink>
        }
        thumbnail={
          <div
            className="flex h-full w-full items-center justify-center bg-indigo-50 font-black uppercase tracking-widest text-indigo-600"
            style={{
              fontSize: 'calc(min(10px, 4cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            HTML
          </div>
        }
        primaryAction={
          readOnly || isViewOnly
            ? undefined
            : {
                label: primaryActionLabel,
                icon: Link2,
                onClick: () => onAssign(app),
              }
        }
        iconActions={
          isViewOnly
            ? [
                {
                  id: 'run',
                  label: 'Run app',
                  icon: Play,
                  tone: 'primary',
                  onClick: () => onRun(app),
                  anchor: tourTypeAttr('mini-app.card-run', 'miniApp'),
                },
                ...(readOnly
                  ? []
                  : [
                      {
                        id: 'share',
                        label: 'Share link',
                        icon: Link2,
                        onClick: () => onAssign(app),
                      },
                    ]),
              ]
            : undefined
        }
        secondaryActions={visibleSecondary}
        onClick={readOnly ? () => onRun(app) : () => onEdit(app)}
        sortable={!selectionMode && !readOnly}
        viewMode={view.state.viewMode}
        selectionMode={selectionMode}
        selected={selection.isSelected(getRowId(row))}
        onSelectionToggle={() => selection.toggle(getRowId(row))}
        tourIndex={index}
        tourWidgetType="miniApp"
      />
    );
  }

  function renderGlobalCard(
    row: UnifiedRow & { kind: 'global' },
    index?: number
  ) {
    const app = row.item;
    const saving = savingGlobalId === app.id;
    const secondary: LibraryMenuAction[] = isViewOnly
      ? [
          ...(appsWithSubmissions.has(app.id)
            ? [
                {
                  id: 'assignments',
                  label: 'View assignments',
                  icon: BarChart3,
                  onClick: () => onShowAssignments(app),
                },
              ]
            : []),
          {
            id: 'save',
            label: saving ? 'Saving…' : 'Save to my library',
            icon: saving ? Loader2 : BookDown,
            onClick: () => onSaveGlobalToLibrary(app),
            disabled: saving,
            anchor: tourTypeAttr('mini-app.card-save-library', 'miniApp'),
          },
        ]
      : [
          {
            id: 'run',
            label: 'Run app',
            icon: Play,
            onClick: () => onRun(app),
            anchor: tourTypeAttr('mini-app.card-run', 'miniApp'),
          },
          {
            id: 'assignments',
            label: 'View assignments',
            icon: BarChart3,
            onClick: () => onShowAssignments(app),
          },
          {
            id: 'save',
            label: saving ? 'Saving…' : 'Save to my library',
            icon: saving ? Loader2 : BookDown,
            onClick: () => onSaveGlobalToLibrary(app),
            disabled: saving,
            anchor: tourTypeAttr('mini-app.card-save-library', 'miniApp'),
          },
        ];

    const sourceKey = getRowId(row);
    const placedChip = sourceFolders.placedChip(sourceKey);
    if (!isViewOnly) {
      secondary.push(
        buildMoveToFolderAction({
          onOpenPicker: () =>
            setFolderPickerTarget({
              id: app.id,
              title: app.title,
              folderId: placedChip ? folderIdOf(sourceKey) : null,
              sourceKey,
            }),
          disabled: !userId,
        })
      );
      if (placedChip) {
        secondary.push({
          id: 'remove-from-folder',
          label: 'Remove from folder',
          icon: FolderMinus,
          onClick: () => void fileGlobalApp(sourceKey, null),
        });
      }
    }
    const READ_ONLY_SAFE_ACTION_IDS = new Set(['run', 'assignments']);
    const visibleSecondary = readOnly
      ? secondary.filter((a) => READ_ONLY_SAFE_ACTION_IDS.has(a.id))
      : secondary;

    return (
      <LibraryItemCard<GlobalMiniAppItem>
        key={getRowId(row)}
        id={getRowId(row)}
        title={app.title}
        subtitle={
          <SubtitleWithAssignedLink link={assignedLinkFor(app.id)}>
            <MiniAppRowMeta app={app} />
          </SubtitleWithAssignedLink>
        }
        thumbnail={
          <div
            className="flex h-full w-full items-center justify-center bg-violet-50 font-black uppercase tracking-widest text-violet-600"
            style={{
              fontSize: 'calc(min(10px, 4cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            HTML
          </div>
        }
        primaryAction={
          readOnly || isViewOnly
            ? undefined
            : {
                label: primaryActionLabel,
                icon: Link2,
                onClick: () => onAssign(app),
              }
        }
        iconActions={
          isViewOnly
            ? [
                {
                  id: 'run',
                  label: 'Run app',
                  icon: Play,
                  tone: 'primary',
                  onClick: () => onRun(app),
                  anchor: tourTypeAttr('mini-app.card-run', 'miniApp'),
                },
                ...(readOnly
                  ? []
                  : [
                      {
                        id: 'share',
                        label: 'Share link',
                        icon: Link2,
                        onClick: () => onAssign(app),
                      },
                    ]),
              ]
            : undefined
        }
        secondaryActions={visibleSecondary}
        onClick={() => onRun(app)}
        badges={
          placedChip ? [{ label: placedChip, tone: 'neutral' }] : undefined
        }
        sortable={!readOnly && !selectionMode}
        viewMode={view.state.viewMode}
        tourIndex={index}
        tourWidgetType="miniApp"
      />
    );
  }

  function renderCard(row: UnifiedRow, index?: number): React.ReactElement {
    if (row.kind === 'personal') return renderPersonalCard(row, index);
    return renderGlobalCard(row, index);
  }

  const personalEmpty = (
    <ScaledEmptyState
      icon={Box}
      title="No apps saved yet"
      subtitle="Import a file or create your first mini-app."
      titleClassName="text-slate-700"
      subtitleClassName="text-slate-500"
    />
  );

  const globalEmpty = (
    <ScaledEmptyState
      icon={Globe}
      title="No shared apps yet"
      subtitle="Your admin has not published any apps yet."
      titleClassName="text-slate-700"
      subtitleClassName="text-slate-500"
    />
  );

  const activeEmpty = (
    <div
      className="flex flex-col items-center justify-center text-center text-slate-400"
      style={{
        gap: 'min(8px, 2cqmin)',
        paddingTop: 'min(40px, 10cqmin)',
        paddingBottom: 'min(40px, 10cqmin)',
      }}
    >
      <SectionLabel
        as="p"
        size="inherit"
        weight="black"
        space="none"
        style={{
          fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {isViewOnly ? 'No active shares' : 'No active assignments'}
      </SectionLabel>
      <p
        className="font-medium text-slate-500"
        style={{
          fontSize: 'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {isViewOnly
          ? 'Share a mini-app to create a viewable link for students.'
          : 'Assign a mini-app to create a live link for students.'}
      </p>
    </div>
  );

  const archiveEmpty = (
    <div
      className="flex flex-col items-center justify-center text-center text-slate-400"
      style={{
        gap: 'min(8px, 2cqmin)',
        paddingTop: 'min(40px, 10cqmin)',
        paddingBottom: 'min(40px, 10cqmin)',
      }}
    >
      <SectionLabel
        as="p"
        size="inherit"
        weight="black"
        space="none"
        style={{
          fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {isViewOnly ? 'No ended shares' : 'No completed assignments'}
      </SectionLabel>
      <p
        className="font-medium text-slate-500"
        style={{
          fontSize: 'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {isViewOnly
          ? 'Ended share links will appear here.'
          : 'Ended assignments will appear here.'}
      </p>
    </div>
  );

  function statusBadge(
    assignment: MiniAppAssignment,
    mode: 'active' | 'archive'
  ): AssignmentStatusBadge {
    const isViewOnly = assignment.mode === 'view-only';
    if (mode === 'archive') {
      return {
        label: isViewOnly ? 'Closed' : 'Ended',
        tone: 'neutral',
      };
    }
    return {
      label: isViewOnly ? 'Shared' : 'Live',
      tone: 'success',
      dot: true,
    };
  }

  function assignmentSecondary(
    assignment: MiniAppAssignment,
    mode: 'active' | 'archive'
  ): LibraryMenuAction[] {
    const isViewOnly = assignment.mode === 'view-only';
    const actions: LibraryMenuAction[] = [];

    if (!isViewOnly) {
      actions.push({
        id: 'copy-url',
        label: aligned ? 'Copy link' : 'Copy student link',
        icon: Copy,
        onClick: () => onArchiveCopyUrl(assignment),
      });
    }

    if (onArchiveOpenApp) {
      actions.push({
        id: 'open',
        label: 'Open app',
        icon: ExternalLink,
        onClick: () => onArchiveOpenApp(assignment),
      });
    }
    if (
      mode === 'active' &&
      !isViewOnly &&
      onArchiveEditClasses &&
      canEditAssignmentClasses(assignment)
    ) {
      actions.push({
        id: 'edit-classes',
        label: EDIT_CLASSES_LABEL,
        icon: Users,
        onClick: () => onArchiveEditClasses(assignment),
        anchor: tourTypeAttr('library-shell.archive-edit-classes', 'miniApp'),
      });
    }
    if (mode === 'active') {
      actions.push({
        id: 'end',
        label: isViewOnly ? 'End share' : CLOSE_ALL_LABEL,
        icon: Box,
        onClick: () => onArchiveEnd(assignment),
      });
    }

    if (!isViewOnly && onArchiveResults) {
      actions.push({
        id: 'results',
        label: 'Results',
        icon: BarChart3,
        onClick: () => onArchiveResults(assignment),
        anchor: tourTypeAttr('mini-app.archive-results', 'miniApp'),
      });
    }

    if (
      mode === 'archive' &&
      assignment.resultsVersion === 2 &&
      onArchivePublishScores
    ) {
      actions.push({
        id: 'publish-scores',
        label:
          assignment.scoreVisibility && assignment.scoreVisibility !== 'none'
            ? 'Update published scores'
            : 'Publish scores',
        icon: Send,
        onClick: () => onArchivePublishScores(assignment),
        anchor: tourTypeAttr('mini-app.archive-publish-scores', 'miniApp'),
      });
    }

    if (mode === 'archive' && isViewOnly && onArchiveReactivate !== undefined) {
      actions.push({
        id: 'reactivate',
        label: 'Reactivate',
        icon: RotateCcw,
        onClick: () => onArchiveReactivate(assignment),
      });
    }

    actions.push({
      id: 'delete',
      label: 'Delete',
      icon: Trash2,
      onClick: () => onArchiveDelete(assignment),
      destructive: true,
    });
    return actions;
  }

  const handleLibraryReorderDrop = (ids: string[]): void => {
    if (!view.prepareReorder()) return;
    void reorderHook.handleReorder(ids);
  };

  let tabContent: React.ReactElement;
  if (tab === 'active' && assignedOn) {
    tabContent = (
      <RunAssignedTab<MiniAppAssignment>
        page={pageOn}
        makeUp={
          pageOn
            ? { kind: 'mini-app', accent: LIBRARY_HEADER_ACCENTS.miniApp }
            : undefined
        }
        assignments={assignments}
        loading={assignmentsLoading}
        rosters={rosters}
        collections={MINI_APP_CLASS_COLLECTIONS}
        lifecycle={classLifecycle ?? null}
        tourWidgetType="miniApp"
        emptyTitle="Nothing active"
        emptySub={
          isViewOnly
            ? 'Share a mini app from the Library.'
            : 'Assign a mini app from the Library.'
        }
        title={(a) =>
          a.assignmentName?.trim() ? a.assignmentName : a.appTitle
        }
        viewOnly={(a) => a.mode === 'view-only'}
        toInput={miniAppAssignedInput}
        responsesPath={(a) => `mini_app_sessions/${a.sessionId}/submissions`}
        toResponses={miniAppRowResponses}
        classCounts={(a) => Object.keys(a.periodAccess ?? {}).length <= 1}
        onMonitor={onArchiveMonitor}
        onResults={onArchiveResults}
        onPublish={
          onArchivePublishScores
            ? (a) => {
                if (a.resultsVersion === 2) onArchivePublishScores(a);
                else onArchiveResults?.(a);
              }
            : undefined
        }
        fallbackPrimary={(a) => ({
          label: 'Copy link',
          onClick: () => onArchiveCopyUrl(a),
        })}
        menu={(a) =>
          assignmentSecondary(a, a.status === 'inactive' ? 'archive' : 'active')
        }
        replacedMenuIds={['end', 'reactivate']}
        publishes={(a) => a.resultsVersion === 2}
        onBulkDelete={onArchiveDeleteMany}
        onBulkPublish={onArchivePublishMany}
      />
    );
  } else if (tab === 'active') {
    if (assignmentsLoading) {
      tabContent = (
        <div
          className="flex items-center justify-center text-slate-400"
          style={{
            paddingTop: 'min(48px, 12cqmin)',
            paddingBottom: 'min(48px, 12cqmin)',
          }}
        >
          <Spinner
            size="ml"
            style={{ width: 'min(24px, 6cqmin)', height: 'min(24px, 6cqmin)' }}
          />
        </div>
      );
    } else if (activeAssignments.length === 0) {
      tabContent = activeEmpty;
    } else {
      tabContent = (
        <div className="flex flex-col">
          {activeAssignments.map((a, index) => (
            <MiniAppArchiveRow
              key={a.id}
              rosters={rosters}
              assignment={a}
              mode="active"
              status={statusBadge(a, 'active')}
              primaryAction={
                a.mode !== 'view-only' && onArchiveMonitor
                  ? {
                      label: 'Monitor',
                      icon: Monitor,
                      onClick: () => onArchiveMonitor(a),
                    }
                  : {
                      label: 'Copy link',
                      icon: Copy,
                      onClick: () => onArchiveCopyUrl(a),
                    }
              }
              secondaryActions={assignmentSecondary(a, 'active')}
              onOpen={assignmentRowOpen(
                { live: true, viewOnly: a.mode === 'view-only' },
                { monitor: onArchiveMonitor && (() => onArchiveMonitor(a)) }
              )}
              tourIndex={index}
              aligned={aligned}
              classNamesFor={assignmentClassNames}
            />
          ))}
        </div>
      );
    }
  } else if (tab === 'archive') {
    if (assignmentsLoading) {
      tabContent = (
        <div
          className="flex items-center justify-center text-slate-400"
          style={{
            paddingTop: 'min(48px, 12cqmin)',
            paddingBottom: 'min(48px, 12cqmin)',
          }}
        >
          <Spinner
            size="ml"
            style={{ width: 'min(24px, 6cqmin)', height: 'min(24px, 6cqmin)' }}
          />
        </div>
      );
    } else if (archivedAssignments.length === 0) {
      tabContent = archiveEmpty;
    } else {
      tabContent = (
        <div className="flex flex-col">
          {archivedAssignments.map((a, index) => {
            const archiveIsViewOnly = a.mode === 'view-only';
            return (
              <MiniAppArchiveRow
                key={a.id}
                rosters={rosters}
                assignment={a}
                mode="archive"
                status={statusBadge(a, 'archive')}
                primaryAction={
                  archiveIsViewOnly
                    ? undefined
                    : onArchiveResults
                      ? {
                          label: 'Results',
                          icon: BarChart3,
                          onClick: () => onArchiveResults(a),
                        }
                      : {
                          label: 'Copy link',
                          icon: Copy,
                          onClick: () => onArchiveCopyUrl(a),
                        }
                }
                secondaryActions={assignmentSecondary(a, 'archive')}
                onOpen={assignmentRowOpen(
                  { live: false, viewOnly: archiveIsViewOnly },
                  { results: onArchiveResults && (() => onArchiveResults(a)) }
                )}
                tourIndex={index}
                aligned={aligned}
                classNamesFor={assignmentClassNames}
              />
            );
          })}
        </div>
      );
    }
  } else {
    const empty = isGlobalView ? globalEmpty : personalEmpty;
    const enableCardDrag = Boolean(userId) && !isGlobalView;
    tabContent = (
      <div className="flex" style={{ gap: 'min(12px, 3cqmin)' }}>
        <div className="flex-1 min-w-0 flex flex-col">
          {selectionMode && selection.count > 0 && (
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
              anchors={{
                clear: tourTypeAttr('mini-app.bulk-clear', 'miniApp'),
                move: tourTypeAttr('mini-app.bulk-move', 'miniApp'),
                delete: tourTypeAttr('mini-app.bulk-delete', 'miniApp'),
              }}
            />
          )}
          <LibraryGrid<UnifiedRow>
            items={view.visibleItems}
            getId={getRowId}
            renderCard={renderCard}
            onReorder={isGlobalView ? undefined : handleLibraryReorderDrop}
            dragDisabled={!enableCardDrag}
            reorderLocked={
              enableCardDrag ? false : !isGlobalView && view.reorderLocked
            }
            reorderLockedReason={
              enableCardDrag ? undefined : view.reorderLockedReason
            }
            layout={view.state.viewMode}
            useExternalDndContext={enableCardDrag}
            emptyState={empty}
          />
        </div>
      </div>
    );
  }

  const libraryDndEnabled =
    tab === 'library' && Boolean(userId) && !isGlobalView;
  const orderedRowIds = libraryDndEnabled
    ? view.visibleItems.map(getRowId)
    : [];
  const renderLibraryDragOverlay = (activeId: string): React.ReactNode => {
    const row = view.visibleItems.find((r) => getRowId(r) === activeId);
    if (!row) return null;
    const app = row.item;
    return (
      <LibraryItemCard<MiniAppItem>
        id={getRowId(row)}
        title={app.title}
        subtitle={<MiniAppRowMeta app={app} />}
        thumbnail={
          <div
            className="flex h-full w-full items-center justify-center bg-indigo-50 font-black uppercase tracking-widest text-indigo-600"
            style={{
              fontSize: 'calc(min(10px, 4cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            HTML
          </div>
        }
        primaryAction={{
          label: primaryActionLabel,
          icon: Link2,
          onClick: () => undefined,
        }}
        viewMode={view.state.viewMode}
        sortable={false}
        isDragOverlay
      />
    );
  };

  const toolbarSlot =
    tab === 'library' ? (
      <LibraryToolbar
        search={view.toolbarProps.search}
        onSearchChange={view.toolbarProps.onSearchChange}
        searchPlaceholder="Search mini-apps…"
        widgetType="miniApp"
        sort={view.toolbarProps.sort}
        sortOptions={SORT_OPTIONS}
        onSortChange={view.toolbarProps.onSortChange}
        filters={[SOURCE_FILTER]}
        filterValues={view.toolbarProps.filterValues}
        onFilterChange={view.toolbarProps.onFilterChange}
        rightSlot={
          userId && !isGlobalView ? (
            <button
              type="button"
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
                paddingLeft: 'min(10px, 2.5cqmin)',
                paddingRight: 'min(10px, 2.5cqmin)',
                paddingTop: 'min(6px, 1.5cqmin)',
                paddingBottom: 'min(6px, 1.5cqmin)',
                fontSize:
                  'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
              }}
              aria-pressed={selectionMode}
              {...tourTypeAttr('mini-app.select-mode', 'miniApp')}
              title={
                selectionMode ? 'Exit selection mode' : 'Enter selection mode'
              }
            >
              <CheckSquare
                style={{
                  width: 'min(14px, 4cqmin)',
                  height: 'min(14px, 4cqmin)',
                }}
              />
              {selectionMode ? 'Cancel' : 'Select'}
            </button>
          ) : undefined
        }
      />
    ) : null;

  const shell = (
    <LibraryShell
      widgetLabel="Mini App"
      widgetType="miniApp"
      clearsConnectionTab={clearsConnectionTab}
      folderView={isGlobalView ? null : view.folderView}
      folderViewMode={view.state.viewMode}
      tab={tab}
      onTabChange={onTabChange}
      visibleTabs={visibleTabs}
      counts={{
        library: personalLibrary.length + globalLibrary.length,
        active: assignedOn ? undefined : activeAssignments.length,
        archive: assignedOn ? undefined : archivedAssignments.length,
      }}
      assignedLayout={assignedOn}
      tabLabels={{
        ...(isViewOnly ? { active: 'Shared' } : {}),
        archive: 'Completed',
      }}
      primaryAction={primaryAction}
      secondaryActions={secondaryActions}
      filterSidebarSlot={folderSidebarSlot}
      toolbarSlot={toolbarSlot}
    >
      {tabContent}
    </LibraryShell>
  );

  const folderPickerDialog = folderPickerTarget ? (
    <FolderPickerPopover
      variant="dialog"
      folders={folderState.folders}
      selectedFolderId={folderPickerTarget.folderId}
      onSelect={(folderId) => {
        if (folderPickerTarget.sourceKey) {
          void fileGlobalApp(folderPickerTarget.sourceKey, folderId);
        } else {
          void moveAppToFolder(folderPickerTarget.id, folderId);
        }
      }}
      onClose={() => setFolderPickerTarget(null)}
      title={`Move "${folderPickerTarget.title}" to…`}
      rootAnchor={tourTypeAttr('mini-app.folder-picker-root', 'miniApp')}
      rowAnchor={(id) =>
        tourFieldAttr('mini-app.folder-picker-folder', 'miniApp', id)
      }
    />
  ) : null;

  return (
    <>
      {libraryDndEnabled ? (
        <>
          <LibraryDndContext
            folderView={isGlobalView ? null : view.folderView}
            selectedIds={selection.selectedIds}
            folderActions={folderState}
            itemIds={orderedRowIds}
            onDropOnFolder={handleDropOnFolder}
            onReorder={handleLibraryReorderDrop}
            renderOverlay={renderLibraryDragOverlay}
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
      )}
    </>
  );
};
