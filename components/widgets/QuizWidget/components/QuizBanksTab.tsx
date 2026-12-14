import { Button } from '@/components/common/Button';
import React, { useCallback, useMemo, useState } from 'react';
import {
  CheckSquare,
  Edit2,
  Eye,
  FileUp,
  Library,
  Plus,
  FolderMinus,
  Folder,
  FolderOpen,
  Users2,
} from 'lucide-react';
import type { Plc, QuestionBankMetadata } from '@/types';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import type { BankSource } from '@/hooks/useBankSources';
import {
  LibraryShell,
  LibraryToolbar,
  LibraryGrid,
  LibraryItemCard,
  FolderSidebar,
  FolderPickerPopover,
  LibraryDndContext,
  buildMoveToFolderAction,
  useFolderLibraryView,
  useLibrarySelection,
  useSortableReorder,
  BulkActionBar,
  type LibraryBadge,
  type LibraryMenuAction,
  type LibrarySortOption,
  type LibraryShellProps,
} from '@/components/common/library';
import { countItemsByFolder } from '@/components/common/library/folderFilters';
import { useFolders, type UseFoldersResult } from '@/hooks/useFolders';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { useFolderViewSidebar } from '@/components/common/library/useFolderViewSidebar';
import type { FolderDeleteActions } from '@/components/common/library/FolderSidebar';
import { useSourceFolders } from '@/components/common/library/useSourceFolders';
import { isSourceFolderId } from '@/components/common/library/sourceFolders';
import { visibleTeammateBanks } from './teammateBankRows';
import { placementSourceKey } from '@/hooks/useLibraryPlacements';
import { useBankMenuActions } from './useBankMenuActions';
import { LibraryKindIcon } from './LibraryKindIcon';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';

/** Banks filed in the Quiz library's folders, listed flat beside the Quiz sidebar. */
export interface BankLibraryFolders {
  state: UseFoldersResult;
  folderOf: (bank: QuestionBankMetadata) => string | null;
  move: (bankId: string, folderId: string | null) => Promise<void>;
  sidebar: React.ReactNode;
}

export interface QuizBanksTabProps {
  userId?: string;
  banks: QuestionBankMetadata[];
  loading: boolean;
  /** Teammates' shared banks (kind 'plc'); own banks are excluded upstream. */
  sharedBankSources: BankSource[];
  /** District library banks the teacher added (kind 'district'); read-only. */
  districtBankSources?: BankSource[];
  onRemoveDistrictBank?: (source: BankSource) => void | Promise<void>;
  /** Set when district banks live in the library's District library folder: they list as that one folder. */
  onOpenDistrictFolder?: () => void;
  plcs: readonly Plc[];
  shell: Pick<
    LibraryShellProps,
    | 'tab'
    | 'onTabChange'
    | 'counts'
    | 'tabLabels'
    | 'widgetLabel'
    | 'widgetType'
    | 'clearsConnectionTab'
    | 'assignedLayout'
    | 'pageTitle'
  >;
  onNewBank: () => void;
  /** Replaces the New bank and Import buttons when banks share the Quiz library header. */
  headerAction?: LibraryShellProps['primaryAction'];
  /** Opens the CSV / Google Sheet import wizard for a new bank. */
  onImportBank?: () => void;
  onEditBank: (meta: QuestionBankMetadata) => void;
  onDuplicateBank: (meta: QuestionBankMetadata) => void | Promise<void>;
  /** Confirms and deletes one bank. */
  onDeleteBank: (meta: QuestionBankMetadata) => unknown;
  /** Confirms and deletes the selection; resolves true when a delete was attempted. */
  onBulkDeleteBanks?: (banks: QuestionBankMetadata[]) => Promise<boolean>;
  /** The widget's delete path for the folder delete dialog's "delete everything" choice. */
  folderDeleteActions?: FolderDeleteActions;
  onReorderBanks?: (orderedIds: string[]) => Promise<void> | void;
  /** Opens the widget's PLC picker for this bank. */
  onShareBankWithPlc?: (meta: QuestionBankMetadata) => void;
  /** Opens the widget's PLC picker for every selected bank. */
  onBulkShareBanksWithPlc?: (banks: QuestionBankMetadata[]) => void;
  onUnshareBankFromPlc?: (
    meta: QuestionBankMetadata,
    plcId: string
  ) => void | Promise<void>;
  onPreviewBank?: (source: BankSource) => void;
  /** Surfaces a failed folder move (drag or bulk) as a toast. */
  onError?: (message: string) => void;
  /** Set when banks share the Quiz library's folders. */
  libraryFolders?: BankLibraryFolders;
}

const SORT_OPTIONS: LibrarySortOption[] = [
  { key: 'manual', label: 'Manual', defaultDir: 'asc' },
  { key: 'updated', label: 'Last updated', defaultDir: 'desc' },
  { key: 'created', label: 'Date created', defaultDir: 'desc' },
  { key: 'title', label: 'Title', defaultDir: 'asc' },
  { key: 'questions', label: 'Question count', defaultDir: 'desc' },
];

const SEARCH_FIELDS = (b: QuestionBankMetadata): string =>
  b.searchText ? `${b.title} ${b.searchText}` : b.title;

const INITIAL_SORT = { key: 'updated', dir: 'desc' as const };

const GET_ID = (b: QuestionBankMetadata): string => b.id;
const NO_DISTRICT_BANKS: BankSource[] = [];
const BANK_NOUN = ['question bank', 'question banks'] as const;

const SORT_COMPARATORS: Record<
  string,
  (
    a: QuestionBankMetadata,
    b: QuestionBankMetadata,
    dir: 'asc' | 'desc'
  ) => number
> = {
  manual: (a, b) => (a.order ?? 0) - (b.order ?? 0),
  updated: (a, b, dir) => {
    const av = a.updatedAt || a.createdAt;
    const bv = b.updatedAt || b.createdAt;
    return dir === 'asc' ? av - bv : bv - av;
  },
  created: (a, b, dir) =>
    dir === 'asc' ? a.createdAt - b.createdAt : b.createdAt - a.createdAt,
  title: (a, b, dir) => {
    const cmp = a.title.localeCompare(b.title);
    return dir === 'asc' ? cmp : -cmp;
  },
  questions: (a, b, dir) =>
    dir === 'asc'
      ? a.questionCount - b.questionCount
      : b.questionCount - a.questionCount,
};

const plural = (n: number, word: string): string =>
  `${n} ${word}${n === 1 ? '' : 's'}`;

export const QuizBanksTab: React.FC<QuizBanksTabProps> = ({
  userId,
  banks,
  loading,
  sharedBankSources,
  districtBankSources = NO_DISTRICT_BANKS,
  onRemoveDistrictBank,
  onOpenDistrictFolder,
  plcs,
  shell,
  onNewBank,
  headerAction,
  onImportBank,
  onEditBank,
  onDuplicateBank,
  onDeleteBank,
  onBulkDeleteBanks,
  folderDeleteActions,
  onReorderBanks,
  onShareBankWithPlc,
  onBulkShareBanksWithPlc,
  onUnshareBankFromPlc,
  onPreviewBank,
  onError,
  libraryFolders,
}) => {
  const { plcNameById, buildActions } = useBankMenuActions({
    userId,
    plcs,
    onEditBank,
    onDuplicateBank,
    onDeleteBank,
    onShareBankWithPlc,
    onUnshareBankFromPlc,
  });

  // ─── Folders ─────────────────────────────────────────────────────────────
  const bankFolderState = useFolders(
    libraryFolders ? undefined : userId,
    'question_bank'
  );
  const folderState = libraryFolders?.state ?? bankFolderState;
  const [folderPickerTarget, setFolderPickerTarget] =
    useState<QuestionBankMetadata | null>(null);
  const folderItemCounts = useMemo(() => countItemsByFolder(banks), [banks]);

  // Teammates' banks live in "From your PLCs" until filed (D21-D24).
  const folderViewEnabled = !libraryFolders;
  const teammateBanks = useMemo(
    () =>
      sharedBankSources.flatMap((source) =>
        source.plcId
          ? [
              {
                source,
                key: placementSourceKey('plcbank', source.plcId, source.bankId),
              },
            ]
          : []
      ),
    [sharedBankSources]
  );
  const teammateKeys = useMemo(
    () => teammateBanks.map((t) => t.key),
    [teammateBanks]
  );
  const sourceFolders = useSourceFolders({
    userId,
    widget: 'question_bank',
    enabled: folderViewEnabled,
    sourceKeys: teammateKeys,
    ownFolders: folderState.folders,
  });
  const { folderIdOf, move: moveSource } = sourceFolders;
  const teammateFolderIds = useMemo(
    () => (folderViewEnabled ? teammateKeys.map(folderIdOf) : undefined),
    [folderViewEnabled, teammateKeys, folderIdOf]
  );
  const [sharedPickerTarget, setSharedPickerTarget] = useState<{
    key: string;
    title: string;
    folderId: string | null;
  } | null>(null);
  const fileTeammateBank = useCallback(
    async (key: string, folderId: string | null): Promise<void> => {
      try {
        await moveSource(key, folderId);
      } catch {
        onError?.('That question bank could not be moved.');
      }
    },
    [moveSource, onError]
  );

  const folderView = useFolderViewSidebar({
    setFolderColor: folderState.setFolderColor,
    reorderSiblings: folderState.reorderSiblings,
    noun: { one: 'question bank', many: 'question banks' },
    items: banks,
    placed: sourceFolders.placed,
    ...folderDeleteActions,
  });

  // ─── Selection / view / reorder ───────────────────────────────────────────
  const selection = useLibrarySelection();
  const [selectionMode, setSelectionMode] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const libraryView = useFolderLibraryView<QuestionBankMetadata>({
    items: banks,
    folderView: {
      library: 'question_bank',
      userId,
      folders: sourceFolders.folders,
      foldersLoading: folderState.loading,
      reorderSiblings: folderState.reorderSiblings,
      getId: GET_ID,
      itemNoun: BANK_NOUN,
      extraItemFolderIds: teammateFolderIds,
      ...(libraryFolders ? { enabled: false } : {}),
    },
    initialSort: INITIAL_SORT,
    initialViewMode: 'list',
    searchFields: SEARCH_FIELDS,
    sortComparators: SORT_COMPARATORS,
  });
  const onReorderCommit = useCallback(
    async (orderedIds: string[]) => {
      if (onReorderBanks) await onReorderBanks(orderedIds);
    },
    [onReorderBanks]
  );
  const reorder = useSortableReorder<QuestionBankMetadata>({
    items: libraryView.visibleItems,
    getId: GET_ID,
    onCommit: onReorderCommit,
  });

  const moveItem = libraryFolders?.move ?? folderState.moveItem;
  const handleDropOnFolder = useCallback(
    async (itemId: string, folderId: string | null): Promise<void> => {
      if (!userId || isSourceFolderId(folderId)) return;
      try {
        await moveItem(itemId, folderId);
      } catch {
        onError?.('That question bank could not be moved.');
      }
    },
    [userId, moveItem, onError]
  );
  const handleReorderDrop = useCallback(
    async (nextOrderedIds: string[]): Promise<void> => {
      if (!onReorderBanks || !libraryView.prepareReorder()) return;
      await reorder.handleReorder(nextOrderedIds);
    },
    [libraryView, onReorderBanks, reorder]
  );

  const handleBulkMove = useCallback(
    async (folderId: string | null): Promise<void> => {
      if (!userId || selection.count === 0) return;
      const ids = Array.from(selection.selectedIds);
      setBulkBusy(true);
      try {
        const results = await Promise.allSettled(
          ids.map((id) => moveItem(id, folderId))
        );
        const failed = results.filter((r) => r.status === 'rejected').length;
        if (failed > 0) {
          onError?.(`${failed} bank${failed === 1 ? '' : 's'} failed to move.`);
        }
        selection.clear();
        setSelectionMode(false);
      } finally {
        setBulkBusy(false);
      }
    },
    [userId, selection, moveItem, onError]
  );

  const handleBulkDelete = useCallback(async (): Promise<void> => {
    const targets = banks.filter((b) => selection.selectedIds.has(b.id));
    if (targets.length === 0) return;
    setBulkBusy(true);
    try {
      if (await onBulkDeleteBanks?.(targets)) {
        selection.clear();
        setSelectionMode(false);
      }
    } finally {
      setBulkBusy(false);
    }
  }, [banks, selection, onBulkDeleteBanks]);

  // ─── Card content ─────────────────────────────────────────────────────────
  const renderSubtitle = (bank: QuestionBankMetadata): React.ReactNode => (
    <span>
      {plural(bank.questionCount, 'question')} ·{' '}
      {plural(bank.targetIds?.length ?? 0, 'target')} · updated{' '}
      {new Date(bank.updatedAt || bank.createdAt).toLocaleDateString()}
    </span>
  );

  const folderNameById = useMemo(
    () => new Map(folderState.folders.map((f) => [f.id, f.name])),
    [folderState.folders]
  );
  const buildBadges = (bank: QuestionBankMetadata): LibraryBadge[] => {
    const badges: LibraryBadge[] = (bank.sync?.plcIds ?? []).map((plcId) => ({
      label: `Shared · ${plcNameById.get(plcId) ?? 'PLC'}`,
      tone: 'info' as const,
    }));
    const folderId = libraryFolders?.folderOf(bank);
    const folderName = folderId ? folderNameById.get(folderId) : undefined;
    if (folderName) badges.push({ label: folderName, tone: 'neutral' });
    return badges;
  };

  const buildSecondaryActions = (
    bank: QuestionBankMetadata
  ): LibraryMenuAction[] =>
    buildActions(bank, () => setFolderPickerTarget(bank));

  const renderSharedRow = (
    source: BankSource,
    key: string
  ): React.ReactElement => {
    const chip = sourceFolders.placedChip(key);
    const actions: LibraryMenuAction[] = [
      buildMoveToFolderAction({
        onOpenPicker: () =>
          setSharedPickerTarget({
            key,
            title: source.title,
            folderId: chip ? folderIdOf(key) : null,
          }),
        disabled: !userId,
      }),
    ];
    if (chip) {
      actions.push({
        id: 'remove-from-folder',
        label: 'Remove from folder',
        icon: FolderMinus,
        onClick: () => void fileTeammateBank(key, null),
      });
    }
    return (
      <LibraryItemCard<BankSource>
        key={key}
        id={key}
        title={source.title}
        subtitle={
          <span>
            {plural(source.questionCount, 'question')} · Shared by{' '}
            {source.sharedByName?.trim() ? source.sharedByName : 'a teammate'}
            {source.plcName ? ` · ${source.plcName}` : ''}
          </span>
        }
        badges={chip ? [{ label: chip, tone: 'neutral' }] : undefined}
        primaryAction={
          onPreviewBank
            ? {
                label: 'Preview',
                icon: Eye,
                onClick: () => onPreviewBank(source),
                anchor: tourFieldAttr('quiz-banks.shared-preview', 'quiz', key),
              }
            : undefined
        }
        secondaryActions={actions}
        onClick={
          onPreviewBank && !source.unavailable
            ? () => onPreviewBank(source)
            : undefined
        }
        viewMode="list"
        sortable={false}
        meta={source}
      />
    );
  };

  const renderDistrictRow = (source: BankSource): React.ReactElement => (
    <LibraryItemCard<BankSource>
      key={source.key}
      id={source.key}
      title={source.title}
      subtitle={
        <span>
          {plural(source.questionCount, 'question')} · Read-only
          {source.unavailable ? ' · No longer shared with you' : ''}
        </span>
      }
      badges={[{ label: 'District library', tone: 'info' }]}
      primaryAction={
        onPreviewBank && !source.unavailable
          ? {
              label: 'Preview',
              icon: Eye,
              onClick: () => onPreviewBank(source),
              anchor: tourFieldAttr(
                'quiz-banks.district-preview',
                'quiz',
                source.key
              ),
            }
          : undefined
      }
      onClick={
        onPreviewBank && !source.unavailable
          ? () => onPreviewBank(source)
          : undefined
      }
      secondaryActions={
        onRemoveDistrictBank
          ? [
              {
                id: 'remove-district-bank',
                label: 'Remove from my banks',
                icon: FolderMinus,
                onClick: () =>
                  void Promise.resolve(onRemoveDistrictBank(source)).catch(() =>
                    onError?.('Could not remove that bank. Try again.')
                  ),
              },
            ]
          : []
      }
      viewMode="list"
      sortable={false}
      meta={source}
    />
  );

  const renderCard = (
    bank: QuestionBankMetadata,
    overlay = false,
    index?: number
  ): React.ReactElement => (
    <LibraryItemCard<QuestionBankMetadata>
      key={bank.id}
      id={bank.id}
      title={bank.title}
      thumbnail={libraryFolders ? <LibraryKindIcon kind="bank" /> : undefined}
      subtitle={renderSubtitle(bank)}
      badges={buildBadges(bank)}
      primaryAction={{
        label: 'Edit',
        icon: Edit2,
        onClick: () => onEditBank(bank),
      }}
      secondaryActions={buildSecondaryActions(bank)}
      onClick={() => onEditBank(bank)}
      viewMode="list"
      sortable={!overlay && enableCardDrag}
      isDragOverlay={overlay}
      meta={bank}
      selectionMode={!overlay && selectionMode}
      selected={!overlay && selection.isSelected(bank.id)}
      onSelectionToggle={() => selection.toggle(bank.id)}
      tourIndex={index}
      tourWidgetType="quiz"
    />
  );

  const enableCardDrag =
    Boolean(userId) && (!selectionMode || libraryView.folderView != null);
  const orderedIds = reorder.orderedItems.map(GET_ID);

  // ─── Shell slots ──────────────────────────────────────────────────────────
  const folderSidebarSlot = libraryFolders ? (
    libraryFolders.sidebar
  ) : userId ? (
    <FolderSidebar
      widget="question_bank"
      folders={sourceFolders.folders}
      loading={folderState.loading}
      error={folderState.error}
      selectedFolderId={libraryView.selectedFolderId}
      onSelectFolder={libraryView.onSelectFolder}
      folderView={libraryView.folderView}
      itemCounts={folderItemCounts}
      onCreateFolder={folderState.createFolder}
      onRenameFolder={folderState.renameFolder}
      onMoveFolder={folderState.moveFolder}
      onDeleteFolder={folderState.deleteFolder}
      {...folderView}
      enableDrop
      anchors={{
        newFolder: tourTypeAttr('quiz-banks.folder-new', 'quiz'),
        root: tourTypeAttr('quiz-banks.folder-root', 'quiz'),
        newFolderInput: tourTypeAttr('quiz-banks.folder-name', 'quiz'),
      }}
    />
  ) : undefined;

  const toolbar = (
    <LibraryToolbar
      {...libraryView.toolbarProps}
      searchPlaceholder="Search banks…"
      sortOptions={SORT_OPTIONS}
      widgetType="quiz"
      rightSlot={
        userId ? (
          <button
            type="button"
            {...tourTypeAttr('quiz-banks.select-mode', 'quiz')}
            onClick={() => {
              if (selectionMode) {
                selection.clear();
                setSelectionMode(false);
              } else {
                setSelectionMode(true);
              }
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold uppercase tracking-wider transition-colors ${
              selectionMode
                ? 'bg-brand-blue-primary text-white hover:bg-brand-blue-dark'
                : 'bg-white/70 text-slate-600 hover:bg-white hover:text-slate-800'
            }`}
            aria-pressed={selectionMode}
            title={
              selectionMode ? 'Exit selection mode' : 'Enter selection mode'
            }
          >
            <CheckSquare className="h-3.5 w-3.5" />
            {selectionMode ? 'Cancel' : 'Select'}
          </button>
        ) : undefined
      }
    />
  );

  const emptyState =
    banks.length === 0 ? (
      <ScaledEmptyState
        icon={Library}
        title="No Question Banks Yet"
        subtitle="Build a bank of tagged questions, then draw from it in any quiz."
        iconClassName="text-brand-blue-primary"
        titleClassName="text-brand-blue-primary"
        subtitleClassName="text-brand-blue-primary/60"
        action={
          <Button
            type="button"
            {...tourTypeAttr('quiz-banks.empty-new-bank', 'quiz')}
            onClick={onNewBank}
            textCase="sentence"
            shape="xl"
          >
            <Plus className="w-4 h-4" />
            New bank
          </Button>
        }
      />
    ) : (
      <div className="text-sm font-medium text-slate-500 py-8 text-center">
        No banks match your search.
      </div>
    );

  // Without the folder view (hosted in the quiz library), teammates' banks list below the library.
  const showSharedBanks = !libraryView.folderView;
  const sharedRows = visibleTeammateBanks(
    teammateBanks.map((t) => ({ ...t, title: t.source.title })),
    libraryView.folderView,
    libraryView.state.search,
    folderIdOf
  ).map(({ source, key }) => renderSharedRow(source, key));
  // District library banks list on the top level and in search, never inside a folder.
  const districtQuery = libraryView.state.search.trim().toLowerCase();
  const districtRows = districtBankSources
    .filter((s) =>
      districtQuery
        ? s.title.toLowerCase().includes(districtQuery)
        : !libraryView.folderView ||
          libraryView.folderView.location.kind === 'all' ||
          (libraryView.folderView.location.kind === 'folder' &&
            libraryView.folderView.location.folderId === null)
    )
    .map(renderDistrictRow);
  const districtFolderRow =
    onOpenDistrictFolder && districtBankSources.length > 0 ? (
      <LibraryItemCard<null>
        key="district-library-folder"
        id="district-library-folder"
        title="District library"
        thumbnail={<Folder className="h-5 w-5 text-slate-400" aria-hidden />}
        subtitle={<span>{plural(districtBankSources.length, 'bank')}</span>}
        primaryAction={{
          label: 'Open',
          icon: FolderOpen,
          onClick: onOpenDistrictFolder,
          anchor: tourTypeAttr('quiz-library.district-folder', 'quiz'),
        }}
        onClick={onOpenDistrictFolder}
        viewMode="list"
        sortable={false}
        meta={null}
      />
    ) : null;
  const districtTrailing =
    onOpenDistrictFolder && !districtQuery
      ? districtFolderRow
        ? [districtFolderRow]
        : []
      : districtRows;

  const body = loading ? (
    <div className="flex flex-col items-center justify-center h-full text-brand-blue-primary gap-3 py-10">
      <Spinner size="lg" />
      <span className="text-sm font-medium">Loading banks…</span>
    </div>
  ) : (
    <div className="flex flex-col gap-5">
      {selectionMode && selection.count > 0 && (
        <BulkActionBar
          count={selection.count}
          onClear={() => selection.clear()}
          actions={
            onBulkShareBanksWithPlc
              ? [
                  {
                    id: 'share-plc',
                    label: 'Share with PLC',
                    icon: Users2,
                    onClick: () =>
                      onBulkShareBanksWithPlc(
                        banks.filter((b) => selection.selectedIds.has(b.id))
                      ),
                    anchor: tourTypeAttr('quiz-banks.bulk-share-plc', 'quiz'),
                  },
                ]
              : []
          }
          folders={folderState.folders}
          onMove={handleBulkMove}
          onDelete={handleBulkDelete}
          busy={bulkBusy}
        />
      )}
      <LibraryGrid<QuestionBankMetadata>
        items={reorder.orderedItems}
        getId={GET_ID}
        dragDisabled={!enableCardDrag}
        reorderLocked={enableCardDrag ? false : libraryView.reorderLocked}
        reorderLockedReason={
          enableCardDrag ? undefined : libraryView.reorderLockedReason
        }
        layout="list"
        emptyState={emptyState}
        trailingRows={[...sharedRows, ...districtTrailing]}
        useExternalDndContext={enableCardDrag}
        renderCard={(bank, index) => renderCard(bank, false, index)}
      />
      {sharedBankSources.length > 0 && showSharedBanks && (
        <section
          aria-label="Banks shared with me"
          className="flex flex-col gap-2"
        >
          <SectionLabel as="h4" size="xs" tracking="wider" space="none">
            Shared with me ({sharedBankSources.length})
          </SectionLabel>
          <ul className="flex flex-col divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {sharedBankSources.map((source) => (
              <li
                key={source.key}
                className="flex items-center gap-3 px-3 py-2.5"
              >
                <Library
                  className="h-4 w-4 shrink-0 text-brand-blue-primary"
                  aria-hidden="true"
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-semibold text-slate-800">
                    {source.title}
                  </span>
                  <span className="truncate text-xs text-slate-500">
                    {plural(source.questionCount, 'question')} · Shared by{' '}
                    {source.sharedByName?.trim()
                      ? source.sharedByName
                      : 'a teammate'}
                    {source.plcName ? ` · ${source.plcName}` : ''}
                  </span>
                </span>
                {onPreviewBank && (
                  <Button
                    type="button"
                    {...tourFieldAttr(
                      'quiz-banks.shared-preview',
                      'quiz',
                      source.key
                    )}
                    onClick={() => onPreviewBank(source)}
                    variant="outline"
                    textCase="sentence"
                    size="xs"
                    className="shrink-0"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    Preview
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );

  const shellEl = (
    <LibraryShell
      {...shell}
      widgetType="quiz"
      primaryAction={
        headerAction ?? { label: 'New bank', icon: Plus, onClick: onNewBank }
      }
      secondaryActions={
        onImportBank && !headerAction
          ? [{ label: 'Import', icon: FileUp, onClick: onImportBank }]
          : undefined
      }
      toolbarSlot={toolbar}
      filterSidebarSlot={folderSidebarSlot}
      folderView={libraryView.folderView}
      folderViewMode="list"
    >
      {body}
    </LibraryShell>
  );

  return (
    <>
      {userId ? (
        <LibraryDndContext
          folderView={libraryView.folderView}
          selectedIds={selection.selectedIds}
          folderActions={folderState}
          itemIds={orderedIds}
          onReorder={onReorderBanks ? handleReorderDrop : undefined}
          onDropOnFolder={handleDropOnFolder}
          renderOverlay={(activeId) => {
            const bank = reorder.orderedItems.find((b) => b.id === activeId);
            return bank ? renderCard(bank, true) : null;
          }}
        >
          {shellEl}
        </LibraryDndContext>
      ) : (
        shellEl
      )}
      {sharedPickerTarget && (
        <FolderPickerPopover
          variant="dialog"
          folders={folderState.folders}
          selectedFolderId={sharedPickerTarget.folderId}
          onSelect={(folderId) => {
            void fileTeammateBank(sharedPickerTarget.key, folderId);
          }}
          onClose={() => setSharedPickerTarget(null)}
          title={`Move "${sharedPickerTarget.title}" to…`}
          rootAnchor={tourTypeAttr('quiz-banks.folder-picker-root', 'quiz')}
          rowAnchor={(id) =>
            tourFieldAttr('quiz-banks.folder-picker-folder', 'quiz', id)
          }
        />
      )}
      {folderPickerTarget && (
        <FolderPickerPopover
          variant="dialog"
          folders={folderState.folders}
          selectedFolderId={
            libraryFolders
              ? libraryFolders.folderOf(folderPickerTarget)
              : (folderPickerTarget.folderId ?? null)
          }
          onSelect={(folderId) => {
            void handleDropOnFolder(folderPickerTarget.id, folderId);
          }}
          onClose={() => setFolderPickerTarget(null)}
          title={`Move "${folderPickerTarget.title}" to…`}
          rootAnchor={tourTypeAttr('quiz-banks.folder-picker-root', 'quiz')}
          rowAnchor={(id) =>
            tourFieldAttr('quiz-banks.folder-picker-folder', 'quiz', id)
          }
        />
      )}
    </>
  );
};
