import { confirmCloseAll } from '@/components/common/library/assigned/closeAll';
import { useDialog } from '@/context/useDialog';
import React, {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  CheckSquare,
  Inbox,
  NotebookPen,
  Play,
  Plus,
  SquarePen,
  Trash2,
} from 'lucide-react';
import type {
  WidgetData,
  WritingAssignmentDefinition,
  WritingAssignmentRecord,
  WritingConfig,
} from '@/types';
import { useAuth } from '@/context/useAuth';
import { useAssignedRowLink } from '@/components/common/library/assigned/useAssignedRowLink';
import { WRITING_ROW_LINK } from '@/components/common/library/assigned/rowLinkSources';
import { SubtitleWithAssignedLink } from '@/components/common/library/assigned/SubtitleWithAssignedLink';
import { useDashboard } from '@/context/useDashboard';
import {
  useWritingAssignmentLibrary,
  type UseWritingAssignmentLibraryResult,
} from '@/hooks/useWritingAssignmentLibrary';
import { useFolders, type UseFoldersResult } from '@/hooks/useFolders';
import { useWritingAssignmentSessions } from '@/hooks/useWritingAssignmentSessions';
import type { WritingAssignSubmission } from '@/utils/writingAssign';
import {
  BulkActionBar,
  FolderPickerPopover,
  FolderSidebar,
  LibraryDndContext,
  LibraryGrid,
  LibraryItemCard,
  LibraryShell,
  LibraryToolbar,
  buildDuplicateAction,
  useLibraryDuplicate,
  useLibraryDelete,
  buildMoveToFolderAction,
  countItemsByFolder,
  useLibrarySelection,
  useFolderLibraryView,
  useSortableReorder,
  LIBRARY_ITEM_NOUNS,
  useLibraryDeleteConfirm,
} from '@/components/common/library';
import type {
  LibraryMenuAction,
  LibrarySortOption,
  LibraryTab,
} from '@/components/common/library/types';
import { useFolderViewSidebar } from '@/components/common/library/useFolderViewSidebar';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { tourAttr } from '@/config/tourAnchors';
import {
  MAX_WRITING_STIMULI,
  newWritingAssignment,
  writingGradingLabel,
} from '@/utils/writingAssignments';
import { WritingEditorModal } from './WritingEditorModal';
import { WritingAssignStepper } from './WritingAssignStepper';
import { submitWritingAssignment } from '../writingAssignSubmit';
import { openInputsFor } from '@/utils/openAssignmentClasses';
import { WritingAssignmentRow } from './WritingAssignmentRow';
import { WritingAssignedTab } from './WritingAssignedTab';
import type { LibraryPageHost } from '@/components/libraryPage/useLibraryPageHost';
import { useLibraryPageItem } from '@/components/libraryPage/useLibraryPageItem';
import { LibraryListLoading } from '@/components/common/library/LibraryListLoading';
import { Spinner } from '@/components/common/Spinner';
import { FullPageDialog } from '@/components/common/FullPageDialog';

type Item = WritingAssignmentDefinition;

const formatDate = (ms: number): string =>
  new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

const SORT_OPTIONS: LibrarySortOption[] = [
  { key: 'manual', label: 'Manual order', defaultDir: 'asc' },
  { key: 'title', label: 'Title', defaultDir: 'asc' },
  { key: 'updatedAt', label: 'Last updated', defaultDir: 'desc' },
  { key: 'createdAt', label: 'Date created', defaultDir: 'desc' },
];

const LIBRARY_SEARCH_FIELDS = (a: Item): string[] => [a.title];
const LIBRARY_INITIAL_SORT = { key: 'manual', dir: 'asc' as const };
const signed = (diff: number, dir: 'asc' | 'desc'): number =>
  dir === 'asc' ? diff : -diff;
const LIBRARY_SORT_COMPARATORS = {
  manual: (a: Item, b: Item, dir: 'asc' | 'desc') =>
    signed(
      (a.order ?? Number.POSITIVE_INFINITY) -
        (b.order ?? Number.POSITIVE_INFINITY),
      dir
    ),
  title: (a: Item, b: Item, dir: 'asc' | 'desc') =>
    signed(a.title.localeCompare(b.title), dir),
  updatedAt: (a: Item, b: Item, dir: 'asc' | 'desc') =>
    signed(a.updatedAt - b.updatedAt, dir),
  createdAt: (a: Item, b: Item, dir: 'asc' | 'desc') =>
    signed(a.createdAt - b.createdAt, dir),
};

const GET_ID = (a: Item): string => a.id;
const RECENT_AT = (a: Item): number => a.updatedAt ?? a.createdAt ?? 0;
const ITEM_NOUN = ['writing assignment', 'writing assignments'] as const;
const NOUN = LIBRARY_ITEM_NOUNS.writing;

const plural = (n: number): string =>
  `${n} writing assignment${n === 1 ? '' : 's'}`;

const TAB_LABELS = { archive: 'Completed' };
const ASSIGNED_NOUN = { one: 'assignment', other: 'assignments' };

export interface WritingLibrarySources {
  library: UseWritingAssignmentLibraryResult;
  folders: UseFoldersResult;
}

export const WritingManager: React.FC<
  | {
      widget: WidgetData;
      libraryPage?: undefined;
      onResultsClass?: (sessionId: string, classKey: string | null) => void;
    }
  | {
      widget?: undefined;
      onResultsClass?: undefined;
      libraryPage: LibraryPageHost<WritingConfig, WritingLibrarySources>;
    }
> = ({ widget, libraryPage, onResultsClass }) => {
  const config = (libraryPage?.config ?? widget?.config) as WritingConfig;
  const widgetId = widget?.id;
  const sources = libraryPage?.sources;
  const { updateWidget, addToast, rosters } = useDashboard();
  const { showConfirm } = useDialog();
  const { user, canAccessFeature } = useAuth();
  const pageOn = canAccessFeature('assignment-page');
  const assignedOn = pageOn || canAccessFeature('assigned-tab');
  const confirmDelete = useLibraryDeleteConfirm();
  const userId = user?.uid;

  const liveLibrary = useWritingAssignmentLibrary(
    sources?.library ? undefined : userId
  );
  const {
    assignments,
    loading,
    error,
    saveAssignment,
    deleteAssignment,
    duplicateAssignment,
    reorderAssignments,
  } = sources?.library ?? liveLibrary;
  const libraryDuplicate = useLibraryDuplicate({
    duplicate: duplicateAssignment,
    addToast,
    errorMessage: 'That writing assignment could not be duplicated.',
  });
  const libraryDelete = useLibraryDelete<Item>({
    noun: NOUN,
    titleOf: (item) => item.title,
    remove: (item) => deleteAssignment(item.id),
    addToast,
  });
  const liveFolders = useFolders(
    sources?.folders ? undefined : userId,
    'writing'
  );
  const folderState = sources?.folders ?? liveFolders;
  const sessions = useWritingAssignmentSessions(userId);

  const storedTab: LibraryTab = libraryPage
    ? 'library'
    : (config.managerTab ?? 'library');
  const tab: LibraryTab =
    assignedOn && storedTab === 'archive' ? 'active' : storedTab;
  const [justAssignedId, setJustAssignedId] = useState<string | null>(null);
  const pageUpdate = libraryPage?.update;
  const update = useCallback(
    (updates: Partial<WritingConfig>) => {
      if (pageUpdate) pageUpdate(updates);
      else if (widgetId)
        updateWidget(widgetId, { config: { ...config, ...updates } });
    },
    [config, pageUpdate, updateWidget, widgetId]
  );

  const [widgetEditingId, setWidgetEditingId] = useState<string | null>(null);
  const [pageEditingId, setPageEditingId] = useLibraryPageItem<string>();
  const [unsavedNew, setUnsavedNew] = useState<Item | null>(null);
  const editingId = libraryPage ? pageEditingId : widgetEditingId;
  const setEditingId = libraryPage ? setPageEditingId : setWidgetEditingId;
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [folderPickerTarget, setFolderPickerTarget] = useState<Item | null>(
    null
  );
  const [selectionMode, setSelectionMode] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const selection = useLibrarySelection();

  const setTab = (next: LibraryTab): void => {
    if (next !== 'library' && selectionMode) {
      setSelectionMode(false);
      selection.clear();
    }
    update({
      managerTab: next === 'active' || next === 'archive' ? next : 'library',
    });
  };

  const byId = useMemo(
    () => new Map(assignments.map((a) => [a.id, a])),
    [assignments]
  );
  const byIdRef = useRef(byId);
  useLayoutEffect(() => {
    byIdRef.current = byId;
  }, [byId]);
  const libraryItems = useMemo(
    () => assignments.filter((a) => !a.archivedAt),
    [assignments]
  );
  const activeRecords = useMemo(
    () => sessions.records.filter((r) => r.status !== 'ended'),
    [sessions.records]
  );
  const endedRecords = useMemo(
    () => sessions.records.filter((r) => r.status === 'ended'),
    [sessions.records]
  );
  const assignedLinkFor = useAssignedRowLink(WRITING_ROW_LINK, {
    assignments: sessions.records,
    flagOn: pageOn,
    inWidget: !libraryPage,
    rosters,
    onShowAssigned: () => setTab('active'),
  });

  const folderItemCounts = useMemo(
    () => countItemsByFolder(libraryItems),
    [libraryItems]
  );
  const folderView = useFolderViewSidebar({
    setFolderColor: folderState.setFolderColor,
    reorderSiblings: folderState.reorderSiblings,
    noun: { one: NOUN.one, many: NOUN.other },
    items: libraryItems,
    deleteItems: libraryDelete.folderActions(libraryItems).deleteItems,
  });

  const view = useFolderLibraryView<Item>({
    items: libraryItems,
    folderView: {
      library: 'writing',
      userId,
      folders: folderState.folders,
      foldersLoading: folderState.loading,
      reorderSiblings: folderState.reorderSiblings,
      getId: GET_ID,
      getRecentAt: RECENT_AT,
      itemNoun: ITEM_NOUN,
    },
    initialSort: LIBRARY_INITIAL_SORT,
    initialViewMode: config.libraryViewMode ?? 'list',
    searchFields: LIBRARY_SEARCH_FIELDS,
    sortComparators: LIBRARY_SORT_COMPARATORS,
    onViewModeChange: (libraryViewMode) => update({ libraryViewMode }),
  });

  const reorder = useSortableReorder<Item>({
    items: view.visibleItems,
    getId: GET_ID,
    onCommit: reorderAssignments,
  });

  const { moveItem } = folderState;
  const handleDropOnFolder = useCallback(
    async (itemId: string, folderId: string | null): Promise<void> => {
      if (!userId) return;
      try {
        await moveItem(itemId, folderId);
      } catch {
        addToast('That writing assignment could not be moved.', 'error');
      }
    },
    [addToast, moveItem, userId]
  );

  const reorderDragActive =
    !view.reorderLocked && view.visibleItems.length >= 2;
  const handleReorderDrop = useCallback(
    (orderedIds: string[]) => {
      if (!reorderDragActive || !view.prepareReorder()) return;
      void reorder.handleReorder(orderedIds);
    },
    [reorder, reorderDragActive, view]
  );

  const handleCreate = (): void => {
    const next = newWritingAssignment(
      crypto.randomUUID(),
      'New writing assignment',
      view.selectedFolderId,
      Date.now()
    );
    setUnsavedNew(next);
    setEditingId(next.id);
  };

  const handleSave = useCallback(
    async (next: Item): Promise<void> => {
      const current =
        byIdRef.current.get(next.id) ??
        (unsavedNew?.id === next.id ? unsavedNew : undefined);
      if (!current) return;
      try {
        await saveAssignment({
          ...next,
          archivedAt: current.archivedAt ?? null,
          order: current.order,
        });
        setUnsavedNew((prev) => (prev?.id === next.id ? next : prev));
      } catch {
        addToast('That writing assignment could not be saved.', 'error');
        throw new Error('save failed');
      }
    },
    [addToast, saveAssignment, unsavedNew]
  );

  const performAssign = async ({
    input,
    rosterIds,
    expandedTargeting,
    studentTargetClassIds,
  }: WritingAssignSubmission): Promise<boolean> => {
    let sessionId: string;
    try {
      sessionId = await submitWritingAssignment(
        {
          uid: user?.uid,
          assign: sessions.assign,
          saveStandards: canAccessFeature('analysis'),
          targets: byId.get(input.itemId)?.targets,
          addToast,
        },
        { input, rosterIds, expandedTargeting, studentTargetClassIds }
      );
    } catch {
      addToast('That writing assignment could not be assigned.', 'error');
      return false;
    }
    setAssigningId(null);
    if (assignedOn) setJustAssignedId(sessionId);
    update({ managerTab: 'active' });
    addToast('Assigned.', 'success');
    return true;
  };

  const handleEnd = async (record: WritingAssignmentRecord): Promise<void> => {
    if (!(await confirmCloseAll(showConfirm, record.title))) return;
    try {
      await sessions.end(record.id);
    } catch {
      addToast('That assignment could not be ended.', 'error');
    }
  };

  const handleDeleteRecord = async (
    record: WritingAssignmentRecord
  ): Promise<void> => {
    const ok = await confirmDelete({
      titles: [record.title],
      noun: ASSIGNED_NOUN,
      detail: "Students' writing is deleted with it.",
    });
    if (!ok) return;
    try {
      await sessions.remove(record.id);
    } catch {
      addToast('That assignment could not be deleted.', 'error');
    }
  };

  const exitSelection = (): void => {
    selection.clear();
    setSelectionMode(false);
  };

  const handleBulkMove = async (folderId: string | null): Promise<void> => {
    if (!userId || selection.count === 0) return;
    setBulkBusy(true);
    try {
      const results = await Promise.allSettled(
        Array.from(selection.selectedIds).map((id) => moveItem(id, folderId))
      );
      const failed = results.filter((r) => r.status === 'rejected').length;
      if (failed > 0) addToast(`${plural(failed)} failed to move.`, 'error');
      exitSelection();
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkDelete = async (): Promise<void> => {
    if (selection.count === 0) return;
    const targets = Array.from(selection.selectedIds).flatMap((id) => {
      const item = byId.get(id);
      return item ? [item] : [];
    });
    setBulkBusy(true);
    try {
      if (await libraryDelete.deleteMany(targets)) exitSelection();
    } finally {
      setBulkBusy(false);
    }
  };

  const subtitleFor = (item: Item): React.ReactElement => (
    <SubtitleWithAssignedLink link={assignedLinkFor(item.id)}>
      <span>
        {writingGradingLabel(item.grading)}
        {' · Updated '}
        {formatDate(item.updatedAt)}
      </span>
    </SubtitleWithAssignedLink>
  );

  const renderLibraryCard = (item: Item, index?: number) => {
    const secondary: LibraryMenuAction[] = [
      {
        id: 'edit',
        label: 'Edit',
        icon: SquarePen,
        onClick: () => setEditingId(item.id),
      },
      buildDuplicateAction(item, () => libraryDuplicate.duplicate(item), {
        disabled: libraryDuplicate.isDuplicating(item.id),
      }),
      buildMoveToFolderAction({
        onOpenPicker: () => setFolderPickerTarget(item),
        disabled: !userId,
      }),
      {
        id: 'delete',
        label: 'Delete',
        icon: Trash2,
        destructive: true,
        onClick: () => void libraryDelete.deleteOne(item),
      },
    ];
    return (
      <LibraryItemCard<Item>
        key={item.id}
        id={item.id}
        title={item.title}
        subtitle={subtitleFor(item)}
        primaryAction={{
          label: 'Assign',
          icon: Play,
          onClick: () => setAssigningId(item.id),
        }}
        secondaryActions={secondary}
        viewMode={view.state.viewMode}
        meta={item}
        selectionMode={selectionMode}
        selected={selection.isSelected(item.id)}
        onSelectionToggle={() => selection.toggle(item.id)}
        onClick={() => setEditingId(item.id)}
        tourIndex={index}
        tourWidgetType="writing"
      />
    );
  };

  const editing = editingId
    ? (byId.get(editingId) ??
      (unsavedNew?.id === editingId ? unsavedNew : undefined))
    : undefined;
  const renderEditor = (item: Item, asPage?: { backLabel: string }) => (
    <WritingEditorModal
      isOpen
      assignment={item}
      folders={folderState.folders}
      teacherUid={userId ?? ''}
      onSave={handleSave}
      onClose={() => setEditingId(null)}
      onStimulusLimit={() =>
        addToast(`Up to ${MAX_WRITING_STIMULI} stimuli.`, 'info')
      }
      asPage={asPage}
    />
  );
  const assigning = assigningId ? byId.get(assigningId) : undefined;

  const openMonitor = (
    r: WritingAssignmentRecord,
    classKey: string | null = null
  ) => {
    onResultsClass?.(r.id, classKey);
    update({ view: 'monitor', monitorSessionId: r.id });
  };
  const openResults = (
    r: WritingAssignmentRecord,
    classKey: string | null = null
  ) => {
    onResultsClass?.(r.id, classKey);
    update({ view: 'results', resultsSessionId: r.id });
  };

  const renderRecords = (
    records: WritingAssignmentRecord[],
    mode: 'active' | 'archive'
  ) =>
    sessions.loading ? (
      <LoadingRow />
    ) : records.length === 0 ? (
      <ScaledEmptyState
        icon={Inbox}
        titleClassName="text-slate-700"
        subtitleClassName="text-slate-500"
        title={
          mode === 'active'
            ? 'No writing assignments in progress'
            : 'No completed assignments'
        }
        subtitle={
          mode === 'active'
            ? 'Assign one from the Library tab.'
            : 'Ended assignments appear here.'
        }
      />
    ) : (
      <div className="flex flex-col">
        {records.map((record, index) => (
          <WritingAssignmentRow
            key={record.id}
            record={record}
            mode={mode}
            tourIndex={index}
            onEnd={(r) => void handleEnd(r)}
            onDelete={(r) => void handleDeleteRecord(r)}
            onMonitor={openMonitor}
            onResults={openResults}
          />
        ))}
      </div>
    );

  const folderSidebarSlot =
    tab === 'library' && userId ? (
      <FolderSidebar
        widget="writing"
        folders={folderState.folders}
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
      />
    ) : undefined;

  const selectButton = userId ? (
    <button
      type="button"
      {...tourAttr('writing.selection-mode', widgetId, 'writing')}
      onClick={() => (selectionMode ? exitSelection() : setSelectionMode(true))}
      className={`inline-flex items-center rounded-lg font-bold uppercase tracking-wider transition-colors ${
        selectionMode
          ? 'bg-brand-blue-primary text-white hover:bg-brand-blue-dark'
          : 'bg-white/70 text-slate-600 hover:bg-white hover:text-slate-800'
      }`}
      style={{
        gap: 'min(6px, 1.5cqmin)',
        paddingInline: 'min(10px, 2.5cqmin)',
        paddingBlock: 'min(6px, 1.5cqmin)',
        fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
      }}
      aria-pressed={selectionMode}
      title={selectionMode ? 'Exit selection mode' : 'Enter selection mode'}
    >
      <CheckSquare
        style={{ width: 'min(14px, 3.5cqmin)', height: 'min(14px, 3.5cqmin)' }}
      />
      {selectionMode ? 'Cancel' : 'Select'}
    </button>
  ) : undefined;

  const shell = (
    <LibraryShell
      widgetLabel="Writing"
      widgetType="writing"
      tab={tab}
      onTabChange={setTab}
      counts={{
        library: libraryItems.length,
        active: assignedOn ? undefined : activeRecords.length,
        archive: assignedOn ? undefined : endedRecords.length,
      }}
      tabLabels={TAB_LABELS}
      assignedLayout={assignedOn}
      visibleTabs={libraryPage ? [] : ['library', 'active', 'archive']}
      primaryAction={
        tab === 'library'
          ? {
              label: 'New writing assignment',
              icon: Plus,
              onClick: handleCreate,
            }
          : undefined
      }
      folderPanelMode={config.folderPanelMode}
      onFolderPanelModeChange={(folderPanelMode) => update({ folderPanelMode })}
      filterSidebarSlot={folderSidebarSlot}
      folderView={view.folderView}
      folderViewMode={view.state.viewMode}
      toolbarSlot={
        tab === 'library' ? (
          <LibraryToolbar
            {...view.toolbarProps}
            sortOptions={SORT_OPTIONS}
            searchPlaceholder="Search writing assignments…"
            widgetType="writing"
            rightSlot={selectButton}
          />
        ) : undefined
      }
    >
      {loading ? (
        <LoadingRow />
      ) : tab === 'library' ? (
        <div className="flex flex-col">
          {error && (
            <p
              role="status"
              className="mb-3 rounded-xl bg-red-50 px-3 py-2 font-semibold text-brand-red-primary"
              style={{
                fontSize:
                  'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {error}
            </p>
          )}
          {selectionMode && selection.count > 0 && (
            <div style={{ marginBottom: 'min(12px, 3cqmin)' }}>
              <BulkActionBar
                count={selection.count}
                onClear={exitSelection}
                folders={folderState.folders}
                onMove={handleBulkMove}
                onDelete={handleBulkDelete}
                busy={bulkBusy}
                anchors={{
                  move: tourAttr('writing.bulk-move'),
                  delete: tourAttr('writing.bulk-delete'),
                  clear: tourAttr('writing.bulk-clear'),
                }}
              />
            </div>
          )}
          <LibraryGrid<Item>
            items={reorder.orderedItems}
            getId={GET_ID}
            renderCard={renderLibraryCard}
            onReorder={handleReorderDrop}
            dragDisabled={!userId}
            reorderLocked={reorderDragActive ? view.reorderLocked : false}
            reorderLockedReason={
              reorderDragActive ? view.reorderLockedReason : undefined
            }
            layout={view.state.viewMode}
            useExternalDndContext={Boolean(userId)}
            emptyState={
              <ScaledEmptyState
                icon={NotebookPen}
                titleClassName="text-slate-700"
                subtitleClassName="text-slate-500"
                title={
                  libraryItems.length === 0
                    ? 'No writing assignments yet'
                    : 'Nothing matches'
                }
                subtitle={
                  libraryItems.length === 0
                    ? 'Click "New writing assignment" to start one.'
                    : 'Try a different search, folder, or filter.'
                }
              />
            }
          />
        </div>
      ) : tab === 'active' && assignedOn ? (
        <WritingAssignedTab
          page={pageOn}
          records={sessions.records}
          loading={sessions.loading}
          rosters={rosters}
          pinnedId={justAssignedId}
          onMonitor={openMonitor}
          onResults={openResults}
          onDelete={(r) => void handleDeleteRecord(r)}
          onBulkDelete={async (list) => {
            const results = await Promise.allSettled(
              list.map((x) => sessions.remove(x.id))
            );
            return results.filter((x) => x.status === 'rejected').length;
          }}
        />
      ) : tab === 'active' ? (
        renderRecords(activeRecords, 'active')
      ) : (
        renderRecords(endedRecords, 'archive')
      )}
    </LibraryShell>
  );

  return (
    <>
      {userId && tab === 'library' ? (
        <LibraryDndContext
          folderView={view.folderView}
          selectedIds={selection.selectedIds}
          folderActions={folderState}
          itemIds={reorder.orderedItems.map(GET_ID)}
          onReorder={handleReorderDrop}
          onDropOnFolder={handleDropOnFolder}
          renderOverlay={(activeId) => {
            const item = reorder.orderedItems.find((a) => a.id === activeId);
            return item ? renderLibraryCard(item) : null;
          }}
        >
          {shell}
        </LibraryDndContext>
      ) : (
        shell
      )}

      {folderPickerTarget && (
        <FolderPickerPopover
          variant="dialog"
          folders={folderState.folders}
          selectedFolderId={folderPickerTarget.folderId ?? null}
          onSelect={(folderId) => {
            void handleDropOnFolder(folderPickerTarget.id, folderId);
          }}
          onClose={() => setFolderPickerTarget(null)}
          title={`Move "${folderPickerTarget.title}" to…`}
        />
      )}

      {assigning && (
        <WritingAssignStepper
          isOpen
          item={assigning}
          rosters={rosters}
          onClose={() => setAssigningId(null)}
          onAssign={performAssign}
          openAssignments={openInputsFor(
            sessions.records,
            rosters,
            (r) => r.itemId === assigning.id,
            (r) => r.status !== 'ended',
            { canAddClasses: () => false }
          )}
          {...(libraryPage
            ? {}
            : {
                onEditOpen: (id: string) => {
                  setAssigningId(null);
                  update({ view: 'monitor', monitorSessionId: id });
                },
              })}
        />
      )}

      {editing &&
        (libraryPage ? (
          <FullPageDialog
            className="fixed inset-0 z-modal flex flex-col bg-white"
            aria-label={editing.title}
          >
            {renderEditor(editing, { backLabel: 'Back to Writing' })}
          </FullPageDialog>
        ) : (
          renderEditor(editing)
        ))}
    </>
  );
};

const LoadingRow: React.FC = () => (
  <LibraryListLoading>
    <div
      className="flex items-center justify-center text-brand-blue-primary"
      style={{ gap: 'min(12px, 3cqmin)', height: 'min(160px, 40cqmin)' }}
    >
      <Spinner
        size="ml"
        label="Loading"
        style={{ width: 'min(24px, 6cqmin)', height: 'min(24px, 6cqmin)' }}
      />
    </div>
  </LibraryListLoading>
);
