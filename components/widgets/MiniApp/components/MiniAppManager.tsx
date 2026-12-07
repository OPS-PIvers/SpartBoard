/**
 * MiniAppManager — Wave 2-MA library surface for the MiniApp widget.
 *
 * Composes the shared library primitives (`LibraryShell`, `LibraryToolbar`,
 * `LibraryGrid`, `LibraryItemCard`, `AssignmentArchiveCard`, `useLibraryView`,
 * `useSortableReorder`) into a 3-tab surface: Library / In Progress / Archive.
 *
 * MiniApp-specific wrinkles (vs the Quiz reference):
 *
 *   1. "My Apps" vs "Global Apps" is a toolbar filter (`source`), NOT a tab.
 *      Switching to `source === 'global'` enables read-only mode:
 *        - `LibraryGrid.dragDisabled = true` (no reorder on global).
 *        - Only Run / Save-to-Library / Assign / Assignments actions.
 *        - Destructive actions (Delete/Edit) are hidden.
 *
 *   2. Library persistence is owned by the parent widget. Reorder, delete,
 *      save-global-to-personal, etc. are surfaced via callbacks.
 *
 *   3. JSON Import / Export are secondary shell actions (not a toolbar
 *      button). They invoke callbacks provided by the parent.
 *
 *   4. Magic Generator (Gemini) stays inside the editor body; it is NOT
 *      surfaced in the import wizard — by design.
 *
 * This component is presentational + toolbar state only. All Firestore /
 * session lifecycle lives in the parent Widget.tsx.
 */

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
import { LibraryPreviewPane } from '@/components/common/library/LibraryPreviewPane';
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

const MarkNoResultsContext = React.createContext(false);

/** Size, plus a marker when the app's code has no way to send results. */
const MiniAppRowMeta: React.FC<{ app: MiniAppItem }> = ({ app }) => {
  const mark = React.useContext(MarkNoResultsContext);
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2">
      <span className="font-mono">
        {(app.html.length / 1024).toFixed(1)} KB
      </span>
      {mark && !miniAppCanSubmit(app) && (
        <span className="inline-flex items-center gap-1 text-slate-500">
          <Ban className="h-3 w-3 shrink-0" aria-hidden="true" />
          Can&apos;t collect results
        </span>
      )}
    </span>
  );
};

/* ─── Types ───────────────────────────────────────────────────────────────── */

export type MiniAppSource = 'personal' | 'global';

export interface MiniAppManagerProps {
  /** Teacher's Firebase UID — scopes the folders subcollection. */
  userId?: string;
  /** The widget shows a connection corner tab over the header's right end. */
  clearsConnectionTab?: boolean;
  /** Which tab is active. Parent owns this so it can persist across flips. */
  tab: LibraryTab;
  onTabChange: (tab: LibraryTab) => void;

  /** Personal ("My Apps") library. Already ordered by Firestore `order`. */
  personalLibrary: MiniAppItem[];
  /** Admin-published Global library. Filtered by building upstream. */
  globalLibrary: GlobalMiniAppItem[];

  /** All MiniApp assignments for this teacher (active + archive). */
  assignments: MiniAppAssignment[];
  assignmentsLoading?: boolean;

  /* ── Library-tab callbacks (personal) ─────────────────────────────────── */
  onCreate: () => void;
  onEdit: (app: MiniAppItem) => void;
  /** Status chips for a personal app's card, e.g. the Claude review mark. */
  badgesFor?: (app: MiniAppItem) => LibraryBadge[];
  /** Marks apps whose code has no way to send results (flag mini-app-submit-check). */
  markNoResults?: boolean;
  /** Confirms and deletes one app (the widget's library delete policy). */
  onDelete: (app: MiniAppItem) => unknown;
  /** Confirms and deletes the selection; resolves true when a delete was attempted. */
  onBulkDelete?: (apps: MiniAppItem[]) => Promise<boolean>;
  /** The widget's delete path for the folder delete dialog's "delete everything" choice. */
  folderDeleteActions?: FolderDeleteActions;
  /**
   * Phase 5 — duplicate kebab item. Owns the actual write (the widget
   * already has Firestore access). Optional so test harnesses can omit.
   */
  onDuplicate?: (app: MiniAppItem) => void | Promise<void>;
  /**
   * Optional busy-state probe. When provided, the Duplicate kebab item
   * disables itself for any app id whose duplicate is currently
   * in-flight. Prevents rapid double-click → two identical copies.
   */
  isDuplicating?: (appId: string) => boolean;
  /** Copies a share link a colleague opens to import the app. Omitted when the flag is off. */
  onShare?: (app: MiniAppItem) => void;
  onRun: (app: MiniAppItem) => void;
  /** Unset (the Library page) makes Run the row's main button. */
  onAssign?: (app: MiniAppItem) => void;
  onShowAssignments?: (app: MiniAppItem) => void;
  /** Persist a new ordering. Invoked by `useSortableReorder`. */
  onReorder: (nextOrderedIds: string[]) => Promise<void> | void;

  /* ── Library-tab callbacks (global — read-only) ───────────────────────── */
  onSaveGlobalToLibrary: (app: GlobalMiniAppItem) => void;
  savingGlobalId: string | null;

  /* ── Secondary shell actions ──────────────────────────────────────────── */
  onImport: () => void;
  onExport: () => void;

  /* ── Archive / In Progress callbacks ──────────────────────────────────── */
  onArchiveCopyUrl: (assignment: MiniAppAssignment) => void;
  onArchiveEnd: (assignment: MiniAppAssignment) => void;
  /**
   * Re-open a previously ended share (view-only mode only). Flips the
   * assignment + session status back to active so the URL works again.
   * Optional so consumers that don't support reactivate can omit it.
   */
  onArchiveReactivate?: (assignment: MiniAppAssignment) => void;
  /** Opens the Edit classes dialog for an in-progress assignment. */
  onArchiveEditClasses?: (assignment: MiniAppAssignment) => void;
  /** Opens Publish scores for an ended submissions assignment; unset hides the item. */
  onArchivePublishScores?: (assignment: MiniAppAssignment) => void;
  onArchiveDelete: (assignment: MiniAppAssignment) => void;
  /** Assigned tab bulk delete, already confirmed; resolves to how many failed. */
  onArchiveDeleteMany?: (assignments: MiniAppAssignment[]) => Promise<number>;
  /** Opens the publish dialog once for several closed assignments. */
  onArchivePublishMany?: (assignments: MiniAppAssignment[]) => void;
  /** Optional — open the underlying app in the widget. */
  onArchiveOpenApp?: (assignment: MiniAppAssignment) => void;
  /** Opens the live monitor (Start, Pause, who has submitted); unset keeps Copy link as the row button. */
  onArchiveMonitor?: (assignment: MiniAppAssignment) => void;
  /** Opens an assignment's results; unset keeps Copy link as the Completed row button. */
  onArchiveResults?: (assignment: MiniAppAssignment) => void;
  /** Names of the classes an assignment went to, for the row's class list. */
  assignmentClassNames?: (assignment: MiniAppAssignment) => string[];
  /** Whole-run writes the Assigned tab drives (ASSIGNED_TAB.md D21); unset keeps the old tabs. */
  classLifecycle?: AssignmentLifecycle | null;
  rosters?: readonly ClassRoster[];

  /** Org-wide assignment mode. Drives Assign-vs-Share button labels and the
   *  In-Progress-vs-Shared tab label. Defaults to `'submissions'`. */
  assignmentMode?: AssignmentMode;

  /**
   * When true, every authoring affordance is hidden (Create / Edit /
   * Delete / Duplicate / Assign / Import / Export / reorder). Subs can
   * still Run apps. Distinct from `source === 'global'` which is a
   * personal/global filter — `readOnly` is a permission state that
   * overrides regardless of the source filter.
   */
  readOnly?: boolean;
  /** Restricts the shell's tabs, e.g. Library only on the Library page. */
  visibleTabs?: LibraryTab[];
}

/* ─── Constants ───────────────────────────────────────────────────────────── */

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

/* ─── Unified row type (so toolbar filter/sort can drive one list) ────────── */

type UnifiedRow =
  | { kind: 'personal'; item: MiniAppItem }
  | { kind: 'global'; item: GlobalMiniAppItem };

function getRowId(row: UnifiedRow): string {
  // Namespace so a personal + global row with identical ids never collide in
  // dnd-kit's SortableContext (ids must be unique across the context).
  return `${row.kind}:${row.item.id}`;
}

const APP_NOUN = ['Mini app', 'Mini apps'] as const;

const NO_ROSTERS: readonly ClassRoster[] = [];

// District apps can't be filed yet, so they sit at the top level.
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
  return row.item.html.length;
}

function compareStrings(a: string, b: string, dir: LibrarySortDir): number {
  const cmp = a.localeCompare(b, undefined, { sensitivity: 'base' });
  return dir === 'asc' ? cmp : -cmp;
}

function compareNumbers(a: number, b: number, dir: LibrarySortDir): number {
  return dir === 'asc' ? a - b : b - a;
}

/* ─── Library hook option constants (module-level for referential stability) ─

 * Inline literals passed to `useLibraryView` would re-derive `visibleItems` on
 * every render, which in turn triggers a re-render loop through
 * `useSortableReorder`. Module-scoped constants keep the references stable. */

const LIBRARY_SEARCH_FIELDS = (row: UnifiedRow): string => row.item.title;

const LIBRARY_INITIAL_SORT = { key: 'manual', dir: 'asc' as const };

const LIBRARY_INITIAL_FILTER_VALUES = { source: 'personal' };

const LIBRARY_SORT_COMPARATORS = {
  // Manual = keep input order (personal first in its stored order, then
  // global). useLibraryView preserves the input order when the comparator
  // returns 0.
  manual: () => 0,
  title: (a: UnifiedRow, b: UnifiedRow, dir: LibrarySortDir) =>
    compareStrings(getRowTitle(a), getRowTitle(b), dir),
  createdAt: (a: UnifiedRow, b: UnifiedRow, dir: LibrarySortDir) =>
    compareNumbers(getRowCreatedAt(a), getRowCreatedAt(b), dir),
  size: (a: UnifiedRow, b: UnifiedRow, dir: LibrarySortDir) =>
    compareNumbers(getRowSize(a), getRowSize(b), dir),
};

// District apps sit in "My apps" under their source folder (D21).
const FOLDER_VIEW_FILTER_PREDICATES = {
  source: (row: UnifiedRow, value: string): boolean =>
    value === 'personal' || row.kind === value,
};

/* ─── View-only row wrapper (per-row hook host for view-count fetch) ──────── */

const MiniAppArchiveRow: React.FC<{
  assignment: MiniAppAssignment;
  mode: 'active' | 'archive';
  status: AssignmentStatusBadge;
  primaryAction?: LibraryPrimaryAction;
  secondaryActions: LibraryMenuAction[];
  tourIndex?: number;
  /** The Quiz-style row: date and class list in the meta line. */
  aligned: boolean;
  classNamesFor?: (assignment: MiniAppAssignment) => string[];
  rosters: readonly ClassRoster[];
}> = ({
  assignment,
  mode,
  status,
  primaryAction,
  secondaryActions,
  tourIndex,
  aligned,
  classNamesFor,
  rosters,
}) => {
  const isViewOnly = assignment.mode === 'view-only';
  // Admin-only by default — view-count display fires one Firestore
  // aggregation per visible card on every dashboard tab-focus, so we gate
  // it behind the `share-link-tracking` global permission. Users without it
  // pass `enabled: false` to the hook → no Firestore read at all.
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
      tourIndex={tourIndex}
      tourWidgetType="miniApp"
    />
  );
};

/* ─── Component ───────────────────────────────────────────────────────────── */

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
  markNoResults = false,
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
  const runAsPrimary = !onAssign;
  const isViewOnly = assignmentMode === 'view-only';
  // Some hosts mount the manager outside AuthProvider, so read the context softly.
  const auth = React.useContext(AuthContext);
  // ASSIGNED_TAB.md D12/D19: Library and Assigned, behind the preview flag.
  // ADR 0018: the assignment page design wins over the Assigned tab design when both are on (F2).
  const pageOn =
    classLifecycle !== undefined && !!auth?.canAccessFeature('assignment-page');
  const assignedOn =
    pageOn ||
    (classLifecycle !== undefined && !!auth?.canAccessFeature('assigned-tab'));
  const tab: LibraryTab =
    assignedOn && tabProp === 'archive' ? 'active' : tabProp;
  // The host wires the monitor only behind the Mini App submissions flag.
  const aligned = !!onArchiveMonitor;
  // Apps with older submissions assignments keep View assignments in view-only mode.
  const appsWithSubmissions = useMemo(
    () =>
      new Set(
        assignments.filter((a) => a.mode !== 'view-only').map((a) => a.appId)
      ),
    [assignments]
  );
  const primaryActionLabel = isViewOnly ? 'Share' : 'Assign';
  /* ── Assignment buckets ─────────────────────────────────────────────── */
  const activeAssignments = useMemo(
    () => assignments.filter((a) => a.status === 'active'),
    [assignments]
  );
  const archivedAssignments = useMemo(
    () => assignments.filter((a) => a.status === 'inactive'),
    [assignments]
  );

  /* ── Bulk selection (Step 8) ───────────────────────────────────────── */
  const selection = useLibrarySelection();
  const [selectionMode, setSelectionMode] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  // Phase 5 follow-up — preview pane state. Stores the row's composite
  // id (e.g. `personal:abc`/`global:xyz`); deriving the live row from
  // the current `view.visibleItems` on every render means the pane
  // always shows the latest Firestore snapshot and auto-closes when an
  // admin republishes a global app or a teacher's library shifts the
  // row away (subagent review flag on PR #1588: the previous
  // object-pinned state could have routed "Save to my library" against
  // the stale HTML of a republished global app).
  const [previewRowId, setPreviewRowId] = useState<string | null>(null);
  const [prevTab, setPrevTab] = useState(tab);
  if (prevTab !== tab) {
    setPrevTab(tab);
    if (tab !== 'library' && selectionMode) {
      setSelectionMode(false);
      selection.clear();
    }
  }

  /* ── Folder navigation (Wave 3-B-3) ────────────────────────────────── */
  const folderState = useFolders(userId, 'miniapp');
  const [folderPickerTarget, setFolderPickerTarget] = useState<{
    id: string;
    title: string;
    folderId: string | null;
    /** Set for a district app, which is filed by placement instead of moved. */
    sourceKey?: string;
  } | null>(null);
  const globalSourceKeys = useMemo(
    () => globalLibrary.map((app) => `global:${app.id}`),
    [globalLibrary]
  );
  // Global row ids double as their placement source keys.
  const sourceFolders = useSourceFolders({
    userId,
    widget: 'miniapp',
    enabled: true,
    sourceKeys: globalSourceKeys,
    ownFolders: folderState.folders,
  });
  const { folderIdOf, move: moveSource } = sourceFolders;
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

  // Count personal apps per folder id (+ `root` for unfoldered items) for the
  // sidebar badges. Global apps never live in a teacher's folder.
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

  /* ── Unified rows (sorted by source + ordering) ─────────────────────── */
  const personalRows = useMemo<UnifiedRow[]>(
    () => personalLibrary.map((item) => ({ kind: 'personal', item })),
    [personalLibrary]
  );
  const globalRows = useMemo<UnifiedRow[]>(
    () => globalLibrary.map((item) => ({ kind: 'global', item })),
    [globalLibrary]
  );

  /* ── Reorder is only meaningful for personal rows ───────────────────── */
  const onReorderCommit = useCallback(
    async (nextOrderedIds: string[]) => {
      // Strip the "personal:" prefix before handing to the parent.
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

  /* ── useLibraryView manages toolbar state + filtered list ────────────── */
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
    // Phase 2 redesign: the library is list-only (monitor row idiom).
    initialViewMode: 'list',
  });

  const source: MiniAppSource =
    (view.state.filterValues.source as MiniAppSource | undefined) ?? 'personal';
  const isGlobalView = source === 'global';

  // Folder navigation is personal-only; switching to the global source clears
  // any stale personal-folder selection so the library isn't hidden behind a
  // filter that no longer applies.
  if (
    isGlobalView &&
    (view.selectedFolderId !== null ||
      view.folderView?.location.kind !== 'folder')
  ) {
    view.resetToTopLevel();
  }

  /* ── Shell actions ────────────────────────────────────────────────────── */
  // Top-of-manager affordances. All three are authoring actions and hide
  // entirely when `readOnly` is true (substitute / view-only board). Subs
  // can still Run apps via the per-card icon actions.
  const primaryAction = readOnly
    ? undefined
    : {
        label: 'New App',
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

  /* ── Drop-to-folder handler (Wave 3-B-3) ─────────────────────────────── */
  const { moveItem } = folderState;
  // Takes an unprefixed app id — the folder picker already has one.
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
      // District apps are filed privately (D22); own apps never go into a source folder.
      if (itemId.startsWith('global:')) {
        await fileGlobalApp(itemId, folderId);
        return;
      }
      if (!itemId.startsWith('personal:') || isSourceFolderId(folderId)) return;
      await moveAppToFolder(itemId.slice('personal:'.length), folderId);
    },
    [moveAppToFolder, fileGlobalApp]
  );

  /* ── Bulk handlers (Step 8) ──────────────────────────────────────────── */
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

  /* ── Folder sidebar (Library tab + personal source only) ─────────────── */
  const folderSidebarSlot =
    tab === 'library' && userId && !isGlobalView ? (
      <FolderSidebar
        widget="miniapp"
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
          newFolder: tourTypeAttr('mini-app.folder-new', 'miniApp'),
          root: tourTypeAttr('mini-app.folder-root', 'miniApp'),
          newFolderInput: tourTypeAttr('mini-app.folder-name', 'miniApp'),
        }}
      />
    ) : undefined;

  /* ── Card builders ────────────────────────────────────────────────────── */

  function renderPersonalCard(
    row: UnifiedRow & { kind: 'personal' },
    index?: number
  ) {
    const app = row.item;
    // View-only mode: Run is the dominant action — teachers nearly always
    // want to *run* a mini-app on the dashboard before they share it. Pair
    // Run with a compact Share/Link icon and drop "View assignments" from
    // the overflow menu (the Shared tab is the surface for that).
    // Submissions mode keeps the existing prominent "Assign" button and the
    // full kebab so teachers can still jump to the assignments archive.
    const viewAssignments: LibraryMenuAction = {
      id: 'assignments',
      label: 'View assignments',
      icon: BarChart3,
      onClick: () => onShowAssignments?.(app),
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
          // Phase 5 — Duplicate is offered in both view-only and
          // submissions modes; mini-apps are personal HTML blobs and the
          // duplicate semantics don't depend on assignment shape.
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
            onClick: () => onShowAssignments?.(app),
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

    // In read-only mode, strip every authoring affordance from the per-
    // card menu. Subs keep Run (and "View assignments" — that surface is
    // itself read-only data). Edit / Delete / Duplicate / Move-to-folder
    // disappear, the primary Assign/Share button hides, and double-click-
    // to-edit becomes a no-op (still opens the preview pane).
    const READ_ONLY_SAFE_ACTION_IDS = new Set(['run', 'assignments']);
    const visibleSecondary = (
      readOnly
        ? secondary.filter((a) => READ_ONLY_SAFE_ACTION_IDS.has(a.id))
        : secondary
    ).filter(
      (a) =>
        !(runAsPrimary && a.id === 'run') &&
        !(!onShowAssignments && a.id === 'assignments')
    );

    return (
      <LibraryItemCard<MiniAppItem>
        key={getRowId(row)}
        id={getRowId(row)}
        title={app.title}
        badges={badgesFor?.(app)}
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
        primaryAction={
          readOnly || isViewOnly
            ? undefined
            : runAsPrimary
              ? {
                  label: 'Run app',
                  icon: Play,
                  onClick: () => onRun(app),
                  anchor: tourTypeAttr('mini-app.card-run', 'miniApp'),
                }
              : {
                  label: primaryActionLabel,
                  icon: Link2,
                  onClick: () => onAssign?.(app),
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
                ...(readOnly || runAsPrimary
                  ? []
                  : [
                      {
                        id: 'share',
                        label: 'Share link',
                        icon: Link2,
                        onClick: () => onAssign?.(app),
                      },
                    ]),
              ]
            : undefined
        }
        secondaryActions={visibleSecondary}
        // Phase 5 follow-up — single-click opens preview pane,
        // double-click opens editor. Suppress the edit shortcut for subs.
        onClick={() => setPreviewRowId(getRowId(row))}
        onDoubleClick={readOnly ? undefined : () => onEdit(app)}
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
                  onClick: () => onShowAssignments?.(app),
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
            onClick: () => onShowAssignments?.(app),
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
    // Same READ_ONLY allowlist as personal cards. Global apps' "Save to
    // my library" is authoring (it writes a copy into the teacher's
    // personal library), so it disappears in read-only mode too.
    const READ_ONLY_SAFE_ACTION_IDS = new Set(['run', 'assignments']);
    const visibleSecondary = (
      readOnly
        ? secondary.filter((a) => READ_ONLY_SAFE_ACTION_IDS.has(a.id))
        : secondary
    ).filter(
      (a) =>
        !(runAsPrimary && a.id === 'run') &&
        !(!onShowAssignments && a.id === 'assignments')
    );

    return (
      <LibraryItemCard<GlobalMiniAppItem>
        key={getRowId(row)}
        id={getRowId(row)}
        title={app.title}
        subtitle={<MiniAppRowMeta app={app} />}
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
            : runAsPrimary
              ? {
                  label: 'Run app',
                  icon: Play,
                  onClick: () => onRun(app),
                  anchor: tourTypeAttr('mini-app.card-run', 'miniApp'),
                }
              : {
                  label: primaryActionLabel,
                  icon: Link2,
                  onClick: () => onAssign?.(app),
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
                ...(readOnly || runAsPrimary
                  ? []
                  : [
                      {
                        id: 'share',
                        label: 'Share link',
                        icon: Link2,
                        onClick: () => onAssign?.(app),
                      },
                    ]),
              ]
            : undefined
        }
        secondaryActions={visibleSecondary}
        // Global apps are read-only here. Single-click still opens the
        // preview pane (so teachers can inspect what they'd be saving
        // before clicking "Save to my library"); no double-click for
        // editor because there is no editor for global apps from this
        // surface.
        onClick={() => setPreviewRowId(getRowId(row))}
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

  /* ── Empty states ─────────────────────────────────────────────────────── */

  const personalEmpty = (
    <ScaledEmptyState
      icon={Box}
      title="No apps saved yet"
      subtitle="Import a file or create your first mini-app."
      titleClassName="text-slate-500"
      subtitleClassName="text-slate-400"
    />
  );

  const globalEmpty = (
    <ScaledEmptyState
      icon={Globe}
      title="No shared apps yet"
      subtitle="Your admin has not published any apps yet."
      titleClassName="text-slate-500"
      subtitleClassName="text-slate-400"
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
      <p
        className="font-black uppercase tracking-widest text-slate-500"
        style={{
          fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {isViewOnly ? 'No active shares' : 'No active assignments'}
      </p>
      <p
        className="font-medium text-slate-400"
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
      <p
        className="font-black uppercase tracking-widest text-slate-500"
        style={{
          fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {isViewOnly ? 'No ended shares' : 'No completed assignments'}
      </p>
      <p
        className="font-medium text-slate-400"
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

  /* ── Render helpers for Active / Archive tabs ─────────────────────────── */

  function statusBadge(
    assignment: MiniAppAssignment,
    mode: 'active' | 'archive'
  ): AssignmentStatusBadge {
    // Per-assignment mode is frozen at creation. View-only entries get
    // share-flavored labels so teachers can distinguish them at a glance
    // even when the org-wide admin toggle is later flipped back.
    const isViewOnly = assignment.mode === 'view-only';
    if (mode === 'archive') {
      return {
        // "Closed" reads cleaner than "Ended share" and matches the
        // single-word convention used elsewhere for terminal states.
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

    // For view-only assignments the Shared-tab card already has a primary
    // "Copy link" button, and archive view-only cards show "Reactivate" in
    // place of a primary action — so the kebab Copy entry is redundant
    // there. Submissions-mode cards keep the kebab entry as a stable
    // secondary surface.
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
        label: isViewOnly ? 'End share' : 'End assignment',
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

    // Reactivate is view-only-only, archive-only — flips status back to
    // active so the URL works again. Submissions-mode assignments don't get
    // this affordance: re-collecting submissions on a stale roster is a
    // bigger UX call than this PR is scoped to make.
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

  // A card-to-card drop switches the view to Manual; a drop during search is a no-op.
  const handleLibraryReorderDrop = (ids: string[]): void => {
    if (!view.prepareReorder()) return;
    void reorderHook.handleReorder(ids);
  };

  /* ── Tab content ──────────────────────────────────────────────────────── */

  let tabContent: React.ReactElement;
  if (tab === 'active' && assignedOn) {
    tabContent = (
      <RunAssignedTab<MiniAppAssignment>
        split={
          pageOn
            ? { kindLabel: 'App', searchPlaceholder: 'Search mini-apps' }
            : undefined
        }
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
          <Loader2
            className="animate-spin"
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
          <Loader2
            className="animate-spin"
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
            // Archived view-only shares have a dead URL — Firestore rules
            // (and the student app guard) reject access once `status ==
            // 'ended'`. Surfacing a Copy-link button there would mislead
            // teachers; the kebab's "Reactivate" is the way to bring the
            // link back if needed.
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
    /* Library tab */
    const empty = isGlobalView ? globalEmpty : personalEmpty;
    // Enable card drag when a teacher is signed in so drag-to-folder works.
    // In the Global view we keep drag disabled — global items are read-only
    // and never move between folders.
    const enableCardDrag = Boolean(userId) && !isGlobalView;
    // When folder drag is enabled we keep the drag handle active so cards can
    // be dropped on folder tiles — even in filtered/sorted views. The card-to-
    // card reorder commit is gated separately (see the onReorder wiring on
    // the shared `LibraryDndContext` below), so a non-manual sort won't persist
    // a new order.
    tabContent = (
      <div className="flex" style={{ gap: 'min(12px, 3cqmin)' }}>
        <div className="flex-1 min-w-0 flex flex-col">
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
                anchors={{
                  clear: tourTypeAttr('mini-app.bulk-clear', 'miniApp'),
                  move: tourTypeAttr('mini-app.bulk-move', 'miniApp'),
                  delete: tourTypeAttr('mini-app.bulk-delete', 'miniApp'),
                }}
              />
            </div>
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
        {(() => {
          const livePreviewRow = previewRowId
            ? (view.visibleItems.find((r) => getRowId(r) === previewRowId) ??
              null)
            : null;
          if (!livePreviewRow) return null;
          return (
            <MiniAppPreviewPane
              row={livePreviewRow}
              onClose={() => setPreviewRowId(null)}
              onEdit={onEdit}
              onSaveGlobalToLibrary={onSaveGlobalToLibrary}
              savingGlobalId={savingGlobalId}
              isViewOnly={isViewOnly}
            />
          );
        })()}
      </div>
    );
  }

  /* ── Shared DndContext wiring (must wrap full shell so FolderSidebar
   *    droppables live in the same context as sortable cards) ───────────── */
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

  /* ── Toolbar is only meaningful on the Library tab ────────────────────── */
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
        // The Assigned tab's Active section depends on grading, so it shows no count.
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
    <MarkNoResultsContext.Provider value={markNoResults}>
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
    </MarkNoResultsContext.Provider>
  );
};

/**
 * Preview pane content for the MiniAppManager. Renders the app's HTML
 * inside a sandboxed iframe so the teacher can see what the app looks
 * like before opening the editor.
 *
 * Security note — the preview sandbox is DELIBERATELY tighter than the
 * runtime player's:
 *
 *   preview:  sandbox="allow-scripts"
 *   runtime:  sandbox="allow-scripts allow-forms allow-popups allow-modals"
 *
 * Neither grants `allow-same-origin` — app html is untrusted (AI-generated
 * or imported), and on a `srcDoc` iframe that flag hands the app's JS the
 * PARENT document's own origin (DOM/localStorage access to the teacher's
 * live session), not some isolated app-local storage. Apps talk to the host
 * purely over the SPART_MINIAPP_INIT/RESULT postMessage protocol (see
 * aiGeneration.ts), which needs no same-origin grant. Preview additionally
 * withholds `allow-forms`/`allow-popups`/`allow-modals` so a teacher
 * inspecting a malicious global app (review path) sees a strictly quieter
 * surface than runtime: forms POST, `window.open`, and `alert/confirm/
 * prompt` will look inert in preview yet work at runtime.
 */
const MiniAppPreviewPane: React.FC<{
  row: UnifiedRow;
  onClose: () => void;
  onEdit: (app: MiniAppItem) => void;
  onSaveGlobalToLibrary: (app: GlobalMiniAppItem) => void;
  savingGlobalId: string | null;
  isViewOnly: boolean;
}> = ({
  row,
  onClose,
  onEdit,
  onSaveGlobalToLibrary,
  savingGlobalId,
  isViewOnly,
}) => {
  const app = row.item;
  const isPersonal = row.kind === 'personal';
  const saving = !isPersonal && savingGlobalId === app.id;
  return (
    <LibraryPreviewPane
      isOpen={true}
      onClose={onClose}
      closeAnchor={tourTypeAttr('mini-app.preview-close', 'miniApp')}
      title={app.title}
      subtitle={<MiniAppRowMeta app={app} />}
      primaryAction={
        isPersonal && !isViewOnly
          ? {
              label: 'Open editor',
              icon: Pencil,
              anchor: tourTypeAttr('mini-app.preview-open-editor', 'miniApp'),
              onClick: () => {
                const a = app;
                onClose();
                onEdit(a);
              },
            }
          : !isPersonal
            ? {
                label: saving ? 'Saving…' : 'Save to my library',
                icon: Pencil,
                anchor: tourTypeAttr(
                  'mini-app.preview-save-library',
                  'miniApp'
                ),
                disabled: saving,
                onClick: () => {
                  const a = app as GlobalMiniAppItem;
                  onSaveGlobalToLibrary(a);
                },
              }
            : undefined
      }
    >
      {/*
        See the component header for the sandbox security trade-off.
        `srcDoc` inlines the HTML directly so no real URL is needed.
      */}
      <iframe
        title={`Preview of ${app.title}`}
        srcDoc={app.html}
        sandbox="allow-scripts"
        className="w-full aspect-4/3 rounded-lg border border-slate-200 bg-white"
        loading="lazy"
      />
    </LibraryPreviewPane>
  );
};
