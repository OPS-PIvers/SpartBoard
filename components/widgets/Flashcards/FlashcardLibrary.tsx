import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { useVoiceFillProgress } from './speak/speakVoiceFill';
import {
  BookOpen,
  Copy,
  FileUp,
  Layers,
  MonitorPlay,
  Pencil,
  PencilLine,
  Play,
  Plus,
  Send,
  Settings as SettingsIcon,
  Share2,
  Trash2,
  Users2,
  Link2,
} from 'lucide-react';
import type {
  ClassRoster,
  FlashcardAssignment,
  FlashcardSet,
  Plc,
} from '@/types';
import { copyEntryFolderAdapter } from '@/components/common/library/folderShare';
import { itemFolderLink } from '@/components/common/library/folderLink';
import { useLibraryFolderShare } from '@/components/common/library/useLibraryFolderShare';
import type { LibraryCopyLink } from '@/utils/libraryCopyLink';
import { loadPlcEntries } from '@/hooks/usePlcLibraryEntries';
import { PLC_FLASHCARD_SETS } from '@/hooks/usePlcFlashcards';
import type { UseFoldersResult } from '@/hooks/useFolders';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import {
  BulkActionBar,
  FolderPickerPopover,
  FolderSidebar,
  LibraryGrid,
  LibraryDndContext,
  LibraryItemCard,
  LibraryRowSubtitle,
  LibrarySelectToggle,
  LibraryShell,
  LibraryToolbar,
  buildDuplicateAction,
  buildMoveToFolderAction,
  countItemsByFolder,
  latestAssignedAt,
  useFolderLibraryView,
  useLibrarySelection,
} from '@/components/common/library';
import type {
  LibraryBadge,
  LibraryMenuAction,
  LibraryTab,
} from '@/components/common/library';
import { useFolderViewSidebar } from '@/components/common/library/useFolderViewSidebar';
import type { FolderDeleteActions } from '@/components/common/library/FolderSidebar';
import { FlashcardAssignmentRow } from './FlashcardAssignmentRow';
import { flashcardAssignmentPaused } from './utils/flashcardAssignmentRow';
import { FlashcardAssignedTab } from './FlashcardAssignedTab';
import type { FlashcardLifecycle } from './utils/flashcardClassLifecycle';
import { LibraryListLoading } from '@/components/common/library/LibraryListLoading';
import { AuthContext } from '@/context/AuthContextValue';
import { useAssignedRowLink } from '@/components/common/library/assigned/useAssignedRowLink';
import { FLASHCARD_ROW_LINK } from '@/components/common/library/assigned/rowLinkSources';
import { Spinner } from '@/components/common/Spinner';

interface FlashcardLibraryProps {
  userId?: string;
  sets: FlashcardSet[];
  loading: boolean;
  error: string | null;
  folders: UseFoldersResult;
  assignments: FlashcardAssignment[];
  assignmentsLoading: boolean;
  tab: LibraryTab;
  onTabChange: (tab: LibraryTab) => void;
  onNew: () => void;
  onImport: () => void;
  onEdit: (set: FlashcardSet) => void;
  onPresent: (set: FlashcardSet) => void;
  onShare: (set: FlashcardSet) => void;
  onAssign: (set: FlashcardSet) => void;
  onDelete: (set: FlashcardSet) => void;
  onDuplicate?: (set: FlashcardSet) => void;
  isDuplicating?: (id: string) => boolean;
  folderDeleteActions?: FolderDeleteActions;
  badgesFor?: (set: FlashcardSet) => LibraryBadge[];
  onAssignmentResults: (
    assignment: FlashcardAssignment,
    classKey?: string | null
  ) => void;
  onAssignmentPublishScores: (assignment: FlashcardAssignment) => void;
  onAssignmentUnpublishScores: (assignment: FlashcardAssignment) => void;
  onAssignmentEnd: (assignment: FlashcardAssignment) => void;
  onAssignmentReopen: (assignment: FlashcardAssignment) => void;
  onAssignmentDelete: (assignment: FlashcardAssignment) => void;
  onAssignmentDeleteMany?: (
    assignments: FlashcardAssignment[]
  ) => Promise<number>;
  onAssignmentPublishMany?: (
    assignments: FlashcardAssignment[]
  ) => void | Promise<boolean>;
  onError?: (message: string) => void;
  onShareWithPlc?: (set: FlashcardSet) => void;
  copyLink?: LibraryCopyLink<FlashcardSet>;
  folderPlcShare?: {
    plcs: Plc[];
    shareOne: (set: FlashcardSet, plc: Plc) => Promise<void>;
    updateOne: (set: FlashcardSet, plc: Plc) => Promise<void>;
    loadEntries?: (
      plc: Plc
    ) => Promise<{ id: string; data: Record<string, unknown> }[]>;
  };
  onAssignmentStopSharingWithPlc?: (assignment: FlashcardAssignment) => void;
  onAssignmentMonitor?: (
    assignment: FlashcardAssignment,
    classKey?: string | null
  ) => void;
  onAssignmentSettings?: (assignment: FlashcardAssignment) => void;
  onBulkDelete?: (sets: FlashcardSet[]) => Promise<boolean>;
  classLifecycle?: FlashcardLifecycle;
  rosters?: ClassRoster[];
  libraryOnly?: boolean;
}

const titleComparator = (
  a: FlashcardSet,
  b: FlashcardSet,
  direction: 'asc' | 'desc'
): number => {
  const result = a.title.localeCompare(b.title);
  return direction === 'asc' ? result : -result;
};

const updatedComparator = (
  a: FlashcardSet,
  b: FlashcardSet,
  direction: 'asc' | 'desc'
): number => {
  const result = a.updatedAt - b.updatedAt;
  return direction === 'asc' ? result : -result;
};

const SET_NOUN = ['set', 'sets'] as const;
const getSetId = (set: FlashcardSet): string => set.id;

export const FlashcardLibrary: React.FC<FlashcardLibraryProps> = ({
  userId,
  sets,
  loading,
  error,
  folders,
  assignments,
  assignmentsLoading,
  tab: tabProp,
  onTabChange,
  onNew,
  onImport,
  onEdit,
  onPresent,
  onShare,
  onAssign,
  onDelete,
  onDuplicate,
  isDuplicating,
  folderDeleteActions,
  badgesFor,
  onAssignmentResults,
  onAssignmentPublishScores,
  onAssignmentUnpublishScores,
  onAssignmentEnd,
  onAssignmentReopen,
  onAssignmentDelete,
  onAssignmentDeleteMany,
  onAssignmentPublishMany,
  onError,
  onShareWithPlc,
  copyLink,
  folderPlcShare,
  onAssignmentStopSharingWithPlc,
  onAssignmentMonitor,
  onAssignmentSettings,
  onBulkDelete,
  classLifecycle,
  rosters = [],
  libraryOnly = false,
}) => {
  const assignedOn = !!classLifecycle;
  const auth = React.useContext(AuthContext);
  const showAssigned = useCallback(() => onTabChange('active'), [onTabChange]);
  const assignedLinkFor = useAssignedRowLink(FLASHCARD_ROW_LINK, {
    assignments,
    flagOn: !!auth?.canAccessFeature('assignment-page'),
    inWidget: assignedOn,
    rosters,
    onShowAssigned: showAssigned,
  });
  const tab: LibraryTab =
    assignedOn && tabProp === 'archive' ? 'active' : tabProp;
  const [folderTarget, setFolderTarget] = useState<FlashcardSet | null>(null);
  const selection = useLibrarySelection();
  const [selectionOn, setSelectionOn] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const selectionMode = selectionOn && tab === 'library';
  const [selectionTab, setSelectionTab] = useState(tab);
  if (selectionTab !== tab) {
    setSelectionTab(tab);
    if (tab !== 'library' && selectionOn) {
      setSelectionOn(false);
      selection.clear();
    }
  }
  const { t } = useTranslation();
  const voiceFills = useVoiceFillProgress();
  const setStatus = (set: FlashcardSet): string => {
    const fill = voiceFills.get(set.id);
    return fill
      ? t('flashcards.speak.editor.finishingCards', { ...fill })
      : `Updated ${new Date(set.updatedAt).toLocaleDateString()}`;
  };
  const lastAssigned = useMemo(
    () => latestAssignedAt(assignments, (a) => a.setId),
    [assignments]
  );
  const recentAt = useCallback(
    (set: FlashcardSet) =>
      Math.max(set.updatedAt, lastAssigned.get(set.id) ?? 0),
    [lastAssigned]
  );

  const view = useFolderLibraryView({
    items: sets,
    initialSort: { key: 'updated', dir: 'desc' },
    initialViewMode: 'list',
    searchFields: (set) => [
      set.title,
      set.description ?? '',
      ...set.cards.flatMap((card) => [card.term, card.definition]),
    ],
    sortComparators: {
      updated: updatedComparator,
      title: titleComparator,
    },
    folderView: {
      library: 'flashcards',
      userId,
      folders: folders.folders,
      foldersLoading: folders.loading,
      reorderSiblings: folders.reorderSiblings,
      getId: getSetId,
      getRecentAt: recentAt,
      itemNoun: SET_NOUN,
    },
  });
  const { moveItem } = folders;
  const handleDropOnFolder = useCallback(
    async (itemId: string, folderId: string | null): Promise<void> => {
      try {
        await moveItem(itemId, folderId);
      } catch {
        onError?.('That set could not be moved.');
      }
    },
    [moveItem, onError]
  );
  const folderCounts = useMemo(() => countItemsByFolder(sets), [sets]);
  const folderView = useFolderViewSidebar({
    setFolderColor: folders.setFolderColor,
    reorderSiblings: folders.reorderSiblings,
    noun: { one: 'flashcard set', many: 'flashcard sets' },
    items: sets,
    ...folderDeleteActions,
  });
  const folderPlcAdapter = useMemo(
    () =>
      folderPlcShare && userId
        ? copyEntryFolderAdapter({
            plcs: folderPlcShare.plcs,
            items: sets,
            folderOf: (set) => set.folderId ?? null,
            loadEntries:
              folderPlcShare.loadEntries ??
              ((plc) => loadPlcEntries(plc.id, PLC_FLASHCARD_SETS)),
            shareOne: folderPlcShare.shareOne,
            updateOne: folderPlcShare.updateOne,
            logScope: 'FlashcardFolderShare',
          })
        : undefined,
    [folderPlcShare, userId, sets]
  );
  const folderShare = useLibraryFolderShare({
    folders: folders.folders,
    setFolderPlcSync: folders.setFolderPlcSync,
    adapter: folderPlcAdapter,
    link: copyLink
      ? itemFolderLink('flashcards', sets, copyLink.create)
      : undefined,
  });
  const activeAssignments = useMemo(
    () => assignments.filter((a) => a.status === 'active'),
    [assignments]
  );
  const endedAssignments = useMemo(
    () => assignments.filter((a) => a.status !== 'active'),
    [assignments]
  );
  const tabAssignments =
    tab === 'archive' ? endedAssignments : activeAssignments;

  const setsById = useMemo(
    () => new Map(sets.map((set) => [set.id, set])),
    [sets]
  );
  const renderAssignmentRow = (
    assignment: FlashcardAssignment,
    index: number
  ) => (
    <FlashcardAssignmentRow
      key={assignment.id}
      assignment={assignment}
      mode={tab === 'archive' ? 'archive' : 'active'}
      tourIndex={index}
      onMonitor={onAssignmentMonitor ?? onAssignmentResults}
      onResults={onAssignmentResults}
      onSettings={onAssignmentSettings}
      onShare={
        setsById.has(assignment.setId)
          ? (a) => {
              const set = setsById.get(a.setId);
              if (set) onShare(set);
            }
          : undefined
      }
      onPublishScores={onAssignmentPublishScores}
      onUnpublishScores={onAssignmentUnpublishScores}
      onEnd={onAssignmentEnd}
      onReopen={onAssignmentReopen}
      onDelete={onAssignmentDelete}
      onStopSharingWithPlc={onAssignmentStopSharingWithPlc}
    />
  );

  const assignedMenu = (a: FlashcardAssignment): LibraryMenuAction[] => {
    const items: LibraryMenuAction[] = [];
    if (onAssignmentSettings)
      items.push({
        id: 'settings',
        label: 'Settings',
        icon: SettingsIcon,
        onClick: () => onAssignmentSettings(a),
      });
    if (a.kind === 'check')
      items.push({
        id: 'publish-scores',
        label: 'Publish scores',
        icon: Send,
        onClick: () => onAssignmentPublishScores(a),
      });
    items.push({
      id: 'delete',
      label: 'Delete',
      icon: Trash2,
      destructive: true,
      onClick: () => onAssignmentDelete(a),
    });
    if (a.plcShare && onAssignmentStopSharingWithPlc)
      items.push({
        id: 'stop-sharing-plc',
        label: 'Stop sharing with PLC',
        icon: Users2,
        onClick: () => onAssignmentStopSharingWithPlc(a),
      });
    return items;
  };

  const assignmentsContent =
    assignedOn && classLifecycle ? (
      <FlashcardAssignedTab
        assignments={assignments}
        loading={assignmentsLoading}
        rosters={rosters}
        lifecycle={classLifecycle}
        onMonitor={onAssignmentMonitor ?? onAssignmentResults}
        onResults={onAssignmentResults}
        onPublish={onAssignmentPublishScores}
        menu={assignedMenu}
        onBulkDelete={onAssignmentDeleteMany}
        onBulkPublish={onAssignmentPublishMany}
      />
    ) : assignmentsLoading ? (
      <div
        className="flex items-center justify-center text-slate-400"
        style={{ padding: 'min(48px, 12cqmin)' }}
      >
        <Spinner
          size="ml"
          style={{ width: 'min(24px, 6cqmin)', height: 'min(24px, 6cqmin)' }}
        />
      </div>
    ) : tabAssignments.length === 0 ? (
      <ScaledEmptyState
        icon={Send}
        iconClassName="text-rose-300"
        iconSize="min(52px, 14cqmin)"
        titleClassName="text-slate-800"
        subtitleClassName="max-w-md mx-auto text-slate-500"
        title={
          tab === 'archive' ? 'Nothing completed yet' : 'Nothing assigned yet'
        }
        subtitle={
          tab === 'archive'
            ? 'Assignments you end show up here.'
            : 'Assign a set to a ClassLink class to see it here.'
        }
      />
    ) : (
      <div className="flex flex-col">
        {tabAssignments.map((assignment, index) =>
          renderAssignmentRow(assignment, index)
        )}
      </div>
    );

  const folderSidebar = (
    <FolderSidebar
      folders={folders.folders}
      selectedFolderId={view.selectedFolderId}
      onSelectFolder={view.onSelectFolder}
      itemCounts={folderCounts}
      folderView={view.folderView}
      onCreateFolder={folders.createFolder}
      onRenameFolder={folders.renameFolder}
      onMoveFolder={folders.moveFolder}
      onDeleteFolder={folders.deleteFolder}
      {...folderView}
      {...folderShare.sidebarProps}
      loading={folders.loading}
      error={folders.error}
      anchors={{
        newFolder: tourTypeAttr('flashcards.folder-new', 'flashcards'),
        root: tourTypeAttr('flashcards.folder-root', 'flashcards'),
        newFolderInput: tourTypeAttr('flashcards.folder-name', 'flashcards'),
      }}
    />
  );

  const assignmentsBySetId = useMemo(() => {
    const bySet = new Map<string, FlashcardAssignment[]>();
    for (const a of assignments) {
      const list = bySet.get(a.setId);
      if (list) list.push(a);
      else bySet.set(a.setId, [a]);
    }
    return bySet;
  }, [assignments]);

  const setBadges = (set: FlashcardSet): LibraryBadge[] => {
    const related = assignmentsBySetId.get(set.id) ?? [];
    const linked = !!assignedLinkFor(set.id);
    const live = related.find(
      (a) => a.status === 'active' && !flashcardAssignmentPaused(a)
    );
    const ended = related
      .filter((a) => a.status !== 'active')
      .sort((a, b) => (b.endedAt ?? b.createdAt) - (a.endedAt ?? a.createdAt));
    const latestEnded = ended[0];
    return [
      ...(badgesFor?.(set) ?? []),
      ...(live && !linked
        ? [
            {
              label: 'Live now',
              tone: 'success' as const,
              dot: true,
              actionLabel: 'Open live monitor',
              onClick: () => (onAssignmentMonitor ?? onAssignmentResults)(live),
            },
          ]
        : []),
      ...(latestEnded && !linked
        ? [
            {
              label: 'Results',
              tone: 'neutral' as const,
              actionLabel: 'View results',
              onClick: () => onAssignmentResults(latestEnded),
            },
          ]
        : []),
    ];
  };

  const handleBulkMove = async (folderId: string | null): Promise<void> => {
    if (selection.count === 0) return;
    const ids = Array.from(selection.selectedIds);
    setBulkBusy(true);
    try {
      const results = await Promise.allSettled(
        ids.map((id) => moveItem(id, folderId))
      );
      const failed = results.filter((r) => r.status === 'rejected').length;
      if (failed > 0)
        onError?.(`${failed} set${failed === 1 ? '' : 's'} failed to move.`);
      selection.clear();
      setSelectionOn(false);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkDelete = async (): Promise<void> => {
    if (!onBulkDelete) return;
    const targets = sets.filter((set) => selection.selectedIds.has(set.id));
    if (targets.length === 0) return;
    setBulkBusy(true);
    try {
      if (await onBulkDelete(targets)) {
        selection.clear();
        setSelectionOn(false);
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const renderSetCard = (
    set: FlashcardSet,
    index: number,
    isOverlay = false
  ) => (
    <LibraryItemCard<FlashcardSet>
      key={set.id}
      isDragOverlay={isOverlay}
      id={set.id}
      title={set.title || 'Untitled set'}
      tourIndex={index}
      tourWidgetType="flashcards"
      badges={setBadges(set)}
      subtitle={
        <LibraryRowSubtitle
          countLabel={`${set.cards.length} ${set.cards.length === 1 ? 'card' : 'cards'}`}
          status={setStatus(set)}
          lastAssignedAt={lastAssigned.get(set.id)}
          assignedLink={assignedLinkFor(set.id)}
        />
      }
      thumbnail={
        <div className="flex h-full w-full items-center justify-center bg-rose-50 text-rose-600">
          <Layers
            style={{
              width: 'min(38px, 10cqmin)',
              height: 'min(38px, 10cqmin)',
            }}
          />
        </div>
      }
      primaryAction={{
        label: 'Assign',
        icon: Play,
        onClick: () => onAssign(set),
      }}
      secondaryActions={[
        {
          id: 'edit',
          label: 'Edit',
          icon: Pencil,
          onClick: () => onEdit(set),
        },
        {
          id: 'present',
          label: 'Present',
          icon: MonitorPlay,
          onClick: () => onPresent(set),
        },
        ...(onDuplicate
          ? [
              buildDuplicateAction(set, () => onDuplicate(set), {
                disabled: isDuplicating?.(set.id),
              }),
            ]
          : []),
        copyLink || onShareWithPlc
          ? {
              id: 'share',
              label: 'Share',
              icon: Share2,
              onClick: () => onShare(set),
              anchor: tourTypeAttr('flashcards.card-share-menu', 'flashcards'),
              submenu: [
                {
                  id: 'get-link',
                  label: 'Get link',
                  icon: Link2,
                  onClick: () => onShare(set),
                },
                ...(copyLink
                  ? [
                      {
                        id: 'share-copy',
                        label: 'Share a copy',
                        icon: Copy,
                        onClick: () => void copyLink.copy(set),
                        anchor: tourTypeAttr(
                          'flashcards.card-share-copy',
                          'flashcards'
                        ),
                      },
                    ]
                  : []),
                ...(onShareWithPlc
                  ? [
                      {
                        id: 'share-with-plc',
                        label: 'Share with PLC',
                        icon: Users2,
                        onClick: () => onShareWithPlc(set),
                      },
                    ]
                  : []),
              ],
            }
          : {
              id: 'share',
              label: 'Share',
              icon: Share2,
              onClick: () => onShare(set),
            },
        buildMoveToFolderAction({
          onOpenPicker: () => setFolderTarget(set),
        }),
        {
          id: 'delete',
          label: 'Delete',
          icon: Trash2,
          destructive: true,
          onClick: () => onDelete(set),
        },
      ]}
      onClick={() => onEdit(set)}
      viewMode={view.state.viewMode}
      sortable={!selectionMode}
      meta={set}
      selectionMode={selectionMode}
      selected={selection.isSelected(set.id)}
      onSelectionToggle={() => selection.toggle(set.id)}
    />
  );

  const shell = (
    <LibraryShell
      widgetLabel="Flashcards"
      widgetType="flashcards"
      tab={tab}
      onTabChange={onTabChange}
      visibleTabs={libraryOnly ? [] : ['library', 'active', 'archive']}
      pageTitle={libraryOnly ? 'Flashcards' : undefined}
      tabLabels={{ archive: 'Completed' }}
      assignedLayout={assignedOn}
      counts={{
        library: loading ? null : sets.length,
        active: assignedOn
          ? undefined
          : assignmentsLoading
            ? null
            : activeAssignments.length,
        archive: assignedOn
          ? undefined
          : assignmentsLoading
            ? null
            : endedAssignments.length,
      }}
      primaryAction={
        tab === 'library'
          ? {
              label: 'New set',
              icon: Plus,
              onClick: onNew,
              menuItems: [
                {
                  id: 'item-1',
                  label: 'Create',
                  icon: PencilLine,
                  onClick: onNew,
                },
                {
                  id: 'item-2',
                  label: 'Import',
                  icon: FileUp,
                  onClick: onImport,
                },
              ],
            }
          : undefined
      }
      toolbarSlot={
        tab !== 'library' ? undefined : (
          <LibraryToolbar
            {...view.toolbarProps}
            searchPlaceholder="Search flashcard sets…"
            widgetType="flashcards"
            sortOptions={[
              { key: 'updated', label: 'Last updated', defaultDir: 'desc' },
              { key: 'title', label: 'Title', defaultDir: 'asc' },
            ]}
            rightSlot={
              <LibrarySelectToggle
                selectionMode={selectionMode}
                onChange={(next) => {
                  if (!next) selection.clear();
                  setSelectionOn(next);
                }}
                anchor={tourTypeAttr('flashcards.select-mode', 'flashcards')}
              />
            }
          />
        )
      }
      filterSidebarSlot={tab === 'library' ? folderSidebar : undefined}
      folderView={view.folderView}
      folderViewMode={view.state.viewMode}
    >
      {tab !== 'library' ? (
        assignmentsContent
      ) : loading ? (
        <LibraryListLoading>
          <div
            className="flex h-full flex-col items-center justify-center text-rose-600"
            style={{ gap: 'min(10px, 2.5cqmin)' }}
          >
            <Spinner
              size="ml"
              style={{
                width: 'min(30px, 8cqmin)',
                height: 'min(30px, 8cqmin)',
              }}
            />
            <span
              className="font-bold"
              style={{
                fontSize:
                  'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              Loading flashcards…
            </span>
          </div>
        </LibraryListLoading>
      ) : error ? (
        <div
          className="rounded-2xl border border-rose-200 bg-rose-50 font-bold text-rose-700"
          style={{
            padding: 'min(14px, 3.5cqmin)',
            fontSize: 'calc(min(12px, 3.8cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {error}
        </div>
      ) : (
        <>
          {selectionMode && selection.count > 0 && (
            <BulkActionBar
              count={selection.count}
              onClear={() => selection.clear()}
              folders={folders.folders}
              onMove={handleBulkMove}
              onDelete={onBulkDelete ? handleBulkDelete : undefined}
              busy={bulkBusy}
            />
          )}
          <LibraryGrid
            items={view.visibleItems}
            getId={(set) => set.id}
            reorderLocked
            reorderLockedReason="Drag into a folder"
            useExternalDndContext
            layout={view.state.viewMode}
            emptyState={
              <ScaledEmptyState
                icon={BookOpen}
                iconClassName="text-rose-300"
                iconSize="min(52px, 14cqmin)"
                titleClassName="text-slate-800"
                subtitleClassName="max-w-md mx-auto text-slate-500"
                title={
                  sets.length === 0
                    ? 'Build your first set'
                    : 'No matching sets'
                }
                subtitle={
                  sets.length === 0
                    ? 'Create a set from scratch, paste a Quizlet export, or import a CSV or Google Sheet.'
                    : 'Try a different search or folder.'
                }
              />
            }
            renderCard={(set, index) => renderSetCard(set, index)}
          />
        </>
      )}
    </LibraryShell>
  );

  return (
    <>
      <LibraryDndContext
        itemIds={view.visibleItems.map((set) => set.id)}
        onDropOnFolder={handleDropOnFolder}
        renderOverlay={(id) => {
          const set = sets.find((s) => s.id === id);
          return set ? renderSetCard(set, 0, true) : null;
        }}
        folderView={view.folderView}
        folderActions={folders}
      >
        {shell}
      </LibraryDndContext>

      {folderTarget && (
        <FolderPickerPopover
          variant="dialog"
          folders={folders.folders}
          selectedFolderId={folderTarget.folderId ?? null}
          title={`Move “${folderTarget.title}” to…`}
          rootAnchor={tourTypeAttr(
            'flashcards.folder-picker-root',
            'flashcards'
          )}
          rowAnchor={(id) =>
            tourFieldAttr('flashcards.folder-picker-folder', 'flashcards', id)
          }
          onClose={() => setFolderTarget(null)}
          onSelect={(folderId) => {
            void handleDropOnFolder(folderTarget.id, folderId);
            setFolderTarget(null);
          }}
        />
      )}
      {folderShare.dialog}
    </>
  );
};
