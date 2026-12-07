/**
 * FolderSidebar — left-rail folder navigation for library-style widgets.
 *
 * Renders "All items" (root) + the recursive FolderTree, plus inline
 * new-folder / rename UI and a delete-confirmation modal for non-empty
 * folders. All CRUD is delegated to `useFolders`; this component owns
 * transient UI state only (selection echo, which folder is renaming,
 * which overflow menu is open, etc.).
 *
 * Intended slot: `LibraryShellProps.filterSidebarSlot`.
 */

import React, { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { useLibraryPageChrome } from './LibraryPageChromeContext';
import {
  FolderPlus,
  Inbox,
  Home,
  List,
  Clock,
  type LucideIcon,
} from 'lucide-react';
import { useDroppable } from '@dnd-kit/core';
import type {
  LibraryFolder,
  LibraryFolderColor,
  LibraryFolderWidget,
} from '@/types';
import type { FolderDeleteUndo } from '@/hooks/useFolderTree';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { FolderTree } from './FolderTree';
import { tourAttr, type TourAnchorId } from '@/config/tourAnchors';
import { folderDroppableId, type FolderDropData } from './folderDropTargets';
import { useFolderPanelMode } from './LibraryFolderPanelContext';
import {
  DeleteFolderDialog,
  type DeleteFolderChoice,
  type LibraryItemNoun,
} from './DeleteFolderDialog';
import { FolderNameInput } from './FolderNameInput';
import type { LibraryFolderViewModel } from './LibraryFolderViewContext';
import { LIBRARY_ROOT_LABEL } from './FolderViewHeader';
import {
  buildFolderIndex,
  descendantFolderIds,
  folderPath,
  sameLocation,
  type LibraryLocation,
} from './folderView';
import { SOURCE_LABELS, SOURCE_ORDER, isSourceFolderId } from './sourceFolders';
import type { PlacedItem } from './useSourceFolders';

export type FolderDeleteMode = 'move-to-parent' | 'delete-all';

/** Turns on the folder-view delete dialog (LIBRARY_FOLDERS D17-D20). */
export interface FolderDeleteConfig {
  noun: LibraryItemNoun;
  /** Every item the teacher owns, with its folder; drives the counts and "delete everything". */
  items: { id: string; folderId?: string | null }[];
  /** True when the widget won't delete this item yet (e.g. a live assignment). */
  isBlocked?: (id: string) => boolean;
  /** Names why blocked items are kept, e.g. "2 quizzes have live assignments". */
  blockedReason?: (count: number) => string;
  /** The widget's own delete path, run without its per-item confirm; omit to offer only "Keep everything". */
  deleteItems?: (ids: string[]) => Promise<void>;
  /** Items the teacher doesn't own, filed in their folders; they go back to their source folder (D19). */
  placed?: PlacedItem[];
  /** Reports a finished delete, with an undo when the folder's contents were kept. */
  onDeleted?: (message: string, undo?: FolderDeleteUndo) => void;
}

/** A widget's own delete path for "Delete the folder and everything in it", passed down from its Widget. */
export type FolderDeleteActions = Pick<
  FolderDeleteConfig,
  'deleteItems' | 'isBlocked' | 'blockedReason'
>;

export interface FolderSidebarExtraNav {
  id: string;
  icon: LucideIcon;
  label: string;
  count?: number;
  /** When set, nothing else in the sidebar shows as selected. */
  selected?: boolean;
  onClick: () => void;
  anchor?: TourAnchorAttrs;
}

export interface FolderSidebarProps {
  /** Which widget's folder tree to render. Reserved for future use. */
  widget: LibraryFolderWidget;
  folders: LibraryFolder[];
  /** `null` = "All items" (no folder filter — every item is shown). */
  selectedFolderId: string | null;
  onSelectFolder: (folderId: string | null) => void;

  /**
   * Per-folder item counts, keyed by `folder.id` plus `ROOT_FOLDER_COUNT_KEY`
   * ("root") for unfoldered items. The "All items" row's badge is the sum of
   * every bucket here (it shows every item, not just unfoldered ones).
   */
  itemCounts?: Record<string, number>;

  /** Hook-level CRUD. Passing a handler enables that affordance in the UI. */
  onCreateFolder?: (name: string, parentId: string | null) => Promise<string>;
  onRenameFolder?: (folderId: string, nextName: string) => Promise<void>;
  onMoveFolder?: (
    folderId: string,
    nextParentId: string | null
  ) => Promise<void>;
  onDeleteFolder?: (
    folderId: string,
    mode: FolderDeleteMode
  ) => Promise<FolderDeleteUndo | undefined | void>;
  /** Shows the colour row in each folder's menu. */
  onSetFolderColor?: (
    folderId: string,
    color: LibraryFolderColor | null
  ) => Promise<void>;
  /** Saves a new sibling order; enables Move up and Move down in each folder's menu. */
  onReorderSiblings?: (
    parentId: string | null,
    orderedIds: string[]
  ) => Promise<void>;
  /** Uses the folder-view delete dialog instead of the legacy one. */
  folderDelete?: FolderDeleteConfig;

  loading?: boolean;
  error?: string | null;

  /**
   * When true, folder rows (and the "All items" root) become drop targets via
   * `useDroppable`. Must be rendered inside a `LibraryDndContext`. The parent
   * context is responsible for routing drops to `useFolders.moveItem(...)`.
   */
  enableDrop?: boolean;

  /** Folder view model; when set the panel navigates places instead of filtering. */
  folderView?: LibraryFolderViewModel | null;

  /** Links to another library (e.g. Quiz to Question banks), below a divider. */
  extraNav?: FolderSidebarExtraNav[];
  anchors?: {
    newFolder?: TourAnchorAttrs;
    root?: TourAnchorAttrs;
    newFolderInput?: TourAnchorAttrs;
  };
}

// Matches no folder, so the tree highlights nothing while All items or Recent is open.
const NO_FOLDER_SELECTED = '\u0000none';

export const FolderSidebar: React.FC<FolderSidebarProps> = ({
  folders,
  selectedFolderId,
  onSelectFolder,
  itemCounts,
  onCreateFolder,
  onRenameFolder,
  onMoveFolder,
  onDeleteFolder,
  onSetFolderColor,
  onReorderSiblings,
  folderDelete,
  loading = false,
  error = null,
  enableDrop = false,
  folderView = null,
  extraNav,
  anchors,
}) => {
  const rootDropData = useMemo<FolderDropData>(
    () => ({ type: 'folder', folderId: null }),
    []
  );
  const rootDroppable = useDroppable({
    id: folderDroppableId(null),
    data: rootDropData,
    disabled: !enableDrop,
  });
  const isRootOver = enableDrop && rootDroppable.isOver;
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [creatingUnder, setCreatingUnder] = useState<string | null | undefined>(
    undefined
  );
  const [confirmDelete, setConfirmDelete] = useState<LibraryFolder | null>(
    null
  );
  const [commitError, setCommitError] = useState<string | null>(null);

  // Opening a folder from the main list reveals it in the tree.
  const openFolderId =
    folderView?.location.kind === 'folder'
      ? folderView.location.folderId
      : null;
  const [revealedFolderId, setRevealedFolderId] = useState<string | null>(null);
  if (folderView && openFolderId !== revealedFolderId) {
    setRevealedFolderId(openFolderId);
    const ancestors = folderPath(openFolderId, folderView.index).slice(0, -1);
    if (ancestors.some((f) => !expanded[f.id])) {
      setExpanded((prev) => {
        const next = { ...prev };
        for (const f of ancestors) next[f.id] = true;
        return next;
      });
    }
  }

  // "All items" bypasses folder filtering entirely (selectedFolderId === null
  // means "show everything the caller passed in" — see filterByFolder's
  // contract in folderFilters.ts), so its badge must sum every bucket in
  // itemCounts, not just the root bucket. Reading only itemCounts['root']
  // undercounted whenever any items were actually filed into a folder — e.g.
  // 7 unfoldered + 3 in "Unit 2" showed "7" on a row that opens all 10.
  const totalItemCount = itemCounts
    ? Object.values(itemCounts).reduce((sum, count) => sum + count, 0)
    : 0;

  // Count descendants + direct items for the delete modal.
  const deleteImpact = useMemo(() => {
    if (!confirmDelete) return { itemCount: 0, subfolderCount: 0 };
    const subfolderCount = descendantFolderIds(
      confirmDelete.id,
      folders
    ).length;
    const itemCount = itemCounts?.[confirmDelete.id] ?? 0;
    return { itemCount, subfolderCount };
  }, [confirmDelete, folders, itemCounts]);

  const newFolderAnchor = {
    ...anchors?.newFolderInput,
    ...tourAttr('library-shell.new-folder-input'),
  };

  const handleCreate = async (
    parentId: string | null,
    name: string
  ): Promise<void> => {
    if (!onCreateFolder) return;
    try {
      await onCreateFolder(name, parentId);
      setCreatingUnder(undefined);
      setCommitError(null);
    } catch (err) {
      setCommitError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRenameCommit = async (
    folderId: string,
    nextName: string
  ): Promise<void> => {
    if (!onRenameFolder) return;
    try {
      await onRenameFolder(folderId, nextName);
      setRenamingId(null);
      setCommitError(null);
    } catch (err) {
      setCommitError(err instanceof Error ? err.message : String(err));
    }
  };

  // Folder-view dialog: everything below the folder, at any depth.
  const subtree = useMemo(() => {
    if (!confirmDelete || !folderDelete) return null;
    const subfolderIds = descendantFolderIds(confirmDelete.id, folders);
    const inTree = new Set([confirmDelete.id, ...subfolderIds]);
    const itemIds = folderDelete.items
      .filter((i) => i.folderId != null && inTree.has(i.folderId))
      .map((i) => i.id);
    const blocked = folderDelete.isBlocked
      ? itemIds.filter((id) => folderDelete.isBlocked?.(id))
      : [];
    // Keep leaves subfolders in place, so only the folder's own filed items go back.
    const placedCounts = (choice: DeleteFolderChoice) =>
      SOURCE_ORDER.map(
        (source) =>
          [
            source,
            (folderDelete.placed ?? []).filter(
              (p) =>
                p.source === source &&
                (choice === 'keep'
                  ? p.folderId === confirmDelete.id
                  : inTree.has(p.folderId))
            ).length,
          ] as const
      ).filter(([, count]) => count > 0);
    return {
      subfolderCount: subfolderIds.length,
      itemIds,
      blocked,
      placedCounts,
    };
  }, [confirmDelete, folderDelete, folders]);

  const parentNameOf = (folder: LibraryFolder): string =>
    folders.find((f) => f.id === folder.parentId)?.name ?? 'Library';

  const deleteEmptyFolder = async (target: LibraryFolder): Promise<void> => {
    if (!onDeleteFolder) return;
    try {
      const undo = await onDeleteFolder(target.id, 'move-to-parent');
      folderDelete?.onDeleted?.(`Deleted “${target.name}”`, undo ?? undefined);
      setCommitError(null);
    } catch (err) {
      setCommitError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDialogConfirm = async (
    choice: DeleteFolderChoice
  ): Promise<void> => {
    if (!onDeleteFolder || !confirmDelete || !folderDelete || !subtree) return;
    const target = confirmDelete;
    if (choice === 'keep') {
      const undo = await onDeleteFolder(target.id, 'move-to-parent');
      folderDelete.onDeleted?.(`Deleted “${target.name}”`, undo ?? undefined);
    } else {
      const blocked = new Set(subtree.blocked);
      const doomed = subtree.itemIds.filter((id) => !blocked.has(id));
      if (doomed.length > 0) await folderDelete.deleteItems?.(doomed);
      // Blocked items are still filed in the tree; 'delete-all' moves them to the parent.
      await onDeleteFolder(target.id, 'delete-all');
      folderDelete.onDeleted?.(
        doomed.length > 0
          ? `Deleted “${target.name}” and ${doomed.length} ${
              doomed.length === 1
                ? folderDelete.noun.one
                : folderDelete.noun.many
            }`
          : `Deleted “${target.name}”`
      );
    }
    if (selectedFolderId === target.id) {
      const parentExists = folders.some((f) => f.id === target.parentId);
      onSelectFolder(parentExists ? target.parentId : null);
    }
    setConfirmDelete(null);
    setCommitError(null);
  };

  const requestDelete = (folderId: string): void => {
    const target = folders.find((f) => f.id === folderId);
    if (!target) return;
    const hasChildren = folders.some((f) => f.parentId === folderId);
    const itemCount = folderDelete
      ? folderDelete.items.filter((i) => i.folderId === folderId).length
      : (itemCounts?.[folderId] ?? 0);
    if (itemCount === 0 && !hasChildren) {
      // Empty folder — delete immediately without the modal.
      if (folderDelete) void deleteEmptyFolder(target);
      else void (onDeleteFolder && onDeleteFolder(folderId, 'move-to-parent'));
      if (selectedFolderId === folderId) onSelectFolder(null);
      return;
    }
    setConfirmDelete(target);
  };

  const panelMode = useFolderPanelMode();
  const isRail = panelMode === 'rail';

  const treeCounts = useMemo(() => {
    if (!folderView) return itemCounts;
    const out: Record<string, number> = {};
    for (const [id, t] of folderView.totals) out[id] = t.items;
    return out;
  }, [folderView, itemCounts]);
  const extraSelected = extraNav?.some((nav) => nav.selected) ?? false;
  const isAt = (target: LibraryLocation): boolean =>
    !extraSelected &&
    folderView != null &&
    sameLocation(folderView.location, target);
  const treeSelectedId = extraSelected
    ? NO_FOLDER_SELECTED
    : folderView
      ? folderView.location.kind === 'folder'
        ? folderView.location.folderId
        : NO_FOLDER_SELECTED
      : selectedFolderId;
  const selectFolder = (folderId: string | null): void => {
    if (folderView) folderView.navigate({ kind: 'folder', folderId });
    else onSelectFolder(folderId);
  };
  const pageChrome = useLibraryPageChrome();
  const selectRoot = useEffectEvent(() => selectFolder(null));
  const setRootHandler = pageChrome?.setRootHandler;
  useEffect(() => {
    if (!setRootHandler) return undefined;
    setRootHandler(() => selectRoot());
    return () => setRootHandler(null);
  }, [setRootHandler]);

  return (
    <div
      className={`flex w-full flex-col ${pageChrome ? 'gap-px py-1' : 'gap-1'}`}
      style={
        pageChrome
          ? undefined
          : { padding: isRail ? 'min(4px, 1cqmin)' : 'min(8px, 2cqmin)' }
      }
    >
      {!isRail && !pageChrome && (
        <header
          className="flex items-center justify-between"
          style={{
            paddingInline: 'min(8px, 2cqmin)',
            paddingTop: 'min(4px, 1cqmin)',
            paddingBottom: 'min(8px, 2cqmin)',
          }}
        >
          <span
            className="font-bold text-brand-blue-dark uppercase tracking-widest"
            style={{
              fontSize:
                'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            Folders
          </span>
          {onCreateFolder && (
            <button
              {...anchors?.newFolder}
              type="button"
              onClick={() => {
                setCreatingUnder(null);
              }}
              className="p-1 rounded-lg hover:bg-white text-brand-blue-primary transition-colors"
              title="New folder"
              aria-label="New folder"
              {...tourAttr('library-shell.new-folder')}
            >
              <FolderPlus
                style={{
                  width: 'min(16px, 4.5cqmin)',
                  height: 'min(16px, 4.5cqmin)',
                }}
              />
            </button>
          )}
        </header>
      )}

      {/* Root entry: "Library" in the folder view, "All items" otherwise; the Library page's own menu entry stands in for it */}
      {!pageChrome && (
        <SidebarNavButton
          anchor={anchors?.root}
          dropRef={enableDrop ? rootDroppable.setNodeRef : undefined}
          isOver={isRootOver}
          isRail={isRail}
          icon={folderView ? Home : Inbox}
          label={folderView ? LIBRARY_ROOT_LABEL : 'All items'}
          selected={
            folderView
              ? isAt({ kind: 'folder', folderId: null })
              : !extraSelected && selectedFolderId === null
          }
          count={folderView ? undefined : totalItemCount}
          onClick={() => selectFolder(null)}
          tourId="library-shell.folder-root"
        />
      )}

      {/* Inline new-folder at root */}
      {!isRail && !pageChrome && creatingUnder === null && (
        <FolderNameInput
          initial=""
          placeholder="New folder name"
          anchor={newFolderAnchor}
          className={NEW_FOLDER_INPUT_CLASS}
          onCommit={(name) => void handleCreate(null, name)}
          onCancel={() => setCreatingUnder(undefined)}
        />
      )}

      {!isRail && loading && (
        <p className="text-xxs text-slate-400 italic px-2 py-1">
          Loading folders…
        </p>
      )}
      {!isRail && error && (
        <p className="text-xxs text-brand-red-primary px-2 py-1">{error}</p>
      )}
      {!isRail && commitError && (
        <p className="text-xxs text-brand-red-primary px-2 py-1">
          {commitError}
        </p>
      )}

      {pageChrome && folderView && (
        <>
          <PageNavButton
            icon={List}
            label="All items"
            selected={isAt({ kind: 'all' })}
            count={totalItemCount}
            onClick={() => folderView.navigate({ kind: 'all' })}
            tourId="library-shell.folder-view-all"
          />
          <PageNavButton
            icon={Clock}
            label="Recent"
            selected={isAt({ kind: 'recent' })}
            onClick={() => folderView.navigate({ kind: 'recent' })}
            tourId="library-shell.folder-view-recent"
          />
        </>
      )}
      {pageChrome?.subnav === 'heading' && (
        <div className="mt-3 flex h-7 items-center justify-between pl-6 pr-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Folders
          </span>
          {onCreateFolder && (
            <button
              {...anchors?.newFolder}
              type="button"
              onClick={() => setCreatingUnder(null)}
              className="relative touch-target-expand grid h-6 w-6 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-brand-blue-primary"
              title="New folder"
              aria-label="New folder"
              {...tourAttr('library-shell.new-folder')}
            >
              <FolderPlus className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
      )}
      {pageChrome?.subnav === 'heading' && creatingUnder === null && (
        <FolderNameInput
          initial=""
          placeholder="New folder name"
          anchor={newFolderAnchor}
          className={NEW_FOLDER_INPUT_CLASS}
          onCommit={(name) => void handleCreate(null, name)}
          onCancel={() => setCreatingUnder(undefined)}
        />
      )}

      <FolderTree
        folders={folders}
        parentId={null}
        depth={0}
        enableDrop={enableDrop}
        selectedFolderId={treeSelectedId}
        onSelectFolder={selectFolder}
        expanded={expanded}
        onToggleExpanded={(id) =>
          setExpanded((prev) => ({ ...prev, [id]: !prev[id] }))
        }
        itemCounts={treeCounts}
        openMenuId={openMenuId}
        onOpenMenu={setOpenMenuId}
        renamingId={renamingId}
        onStartRename={setRenamingId}
        onCommitRename={handleRenameCommit}
        onCancelRename={() => setRenamingId(null)}
        onRequestDelete={(folder) => requestDelete(folder.id)}
        onSetColor={
          onSetFolderColor
            ? (folderId, color) => {
                onSetFolderColor(folderId, color).catch((err: unknown) =>
                  setCommitError(
                    err instanceof Error ? err.message : String(err)
                  )
                );
              }
            : undefined
        }
        onCreateChild={(parentId) => {
          setCreatingUnder(parentId);
          // Make sure the new folder's parent is expanded so the input shows.
          setExpanded((prev) => ({ ...prev, [parentId]: true }));
        }}
        onReorder={
          onReorderSiblings
            ? (folderId, toIndex) => {
                const index = buildFolderIndex(folders);
                const folder = index.byId.get(folderId);
                if (!folder) return;
                const parentId =
                  folder.parentId != null && index.byId.has(folder.parentId)
                    ? folder.parentId
                    : null;
                const ids = (index.childrenOf.get(parentId) ?? [])
                  .filter((f) => !isSourceFolderId(f.id))
                  .sort((a, b) => a.order - b.order)
                  .map((f) => f.id);
                const from = ids.indexOf(folderId);
                if (from < 0 || toIndex < 0 || toIndex >= ids.length) return;
                ids.splice(from, 1);
                ids.splice(toIndex, 0, folderId);
                onReorderSiblings(parentId, ids)
                  .then(() => setCommitError(null))
                  .catch((err: unknown) =>
                    setCommitError(
                      err instanceof Error ? err.message : String(err)
                    )
                  );
              }
            : undefined
        }
        onMoveToRoot={async (folderId) => {
          if (!onMoveFolder) return;
          try {
            await onMoveFolder(folderId, null);
            setCommitError(null);
          } catch (err) {
            setCommitError(err instanceof Error ? err.message : String(err));
          }
        }}
      />

      {/* Inline new-folder rendered below the subtree it targets */}
      {!isRail && creatingUnder && creatingUnder !== null && (
        <div className="ml-6">
          <FolderNameInput
            initial=""
            placeholder="New folder name"
            anchor={newFolderAnchor}
            className={NEW_FOLDER_INPUT_CLASS}
            onCommit={(name) => void handleCreate(creatingUnder, name)}
            onCancel={() => setCreatingUnder(undefined)}
          />
        </div>
      )}

      {folderView && !pageChrome && (
        <>
          <div
            className="border-t border-brand-gray-lightest"
            style={{ marginBlock: 'min(6px, 1.5cqmin)' }}
            role="separator"
          />
          <SidebarNavButton
            isRail={isRail}
            icon={List}
            label="All items"
            selected={isAt({ kind: 'all' })}
            count={totalItemCount}
            onClick={() => folderView.navigate({ kind: 'all' })}
            tourId="library-shell.folder-view-all"
          />
          <SidebarNavButton
            isRail={isRail}
            icon={Clock}
            label="Recent"
            selected={isAt({ kind: 'recent' })}
            onClick={() => folderView.navigate({ kind: 'recent' })}
            tourId="library-shell.folder-view-recent"
          />
        </>
      )}

      {pageChrome &&
        pageChrome.subnav !== 'heading' &&
        creatingUnder === null && (
          <FolderNameInput
            initial=""
            placeholder="New folder name"
            anchor={newFolderAnchor}
            className={NEW_FOLDER_INPUT_CLASS}
            onCommit={(name) => void handleCreate(null, name)}
            onCancel={() => setCreatingUnder(undefined)}
          />
        )}
      {pageChrome &&
        pageChrome.subnav !== 'heading' &&
        onCreateFolder &&
        creatingUnder === undefined && (
          <PageNavButton
            anchor={anchors?.newFolder}
            icon={FolderPlus}
            label="New folder"
            muted
            selected={false}
            onClick={() => setCreatingUnder(null)}
            tourId="library-shell.new-folder"
          />
        )}

      {!pageChrome && extraNav && extraNav.length > 0 && (
        <>
          <div
            className="border-t border-brand-gray-lightest"
            style={{ marginBlock: 'min(6px, 1.5cqmin)' }}
            role="separator"
          />
          {extraNav.map((nav) => (
            <SidebarNavButton
              key={nav.id}
              anchor={nav.anchor}
              isRail={isRail}
              icon={nav.icon}
              label={nav.label}
              selected={nav.selected ?? false}
              count={nav.count}
              onClick={nav.onClick}
            />
          ))}
        </>
      )}

      {confirmDelete && folderDelete && subtree && (
        <DeleteFolderDialog
          folder={confirmDelete}
          parentName={parentNameOf(confirmDelete)}
          subfolderCount={subtree.subfolderCount}
          itemCount={subtree.itemIds.length}
          noun={folderDelete.noun}
          blockedCount={subtree.blocked.length}
          blockedReason={
            subtree.blocked.length > 0
              ? folderDelete.blockedReason?.(subtree.blocked.length)
              : undefined
          }
          notes={(choice) =>
            subtree.placedCounts(choice).map(([source, count]) => (
              <span key={source}>
                {count}{' '}
                {count === 1 ? folderDelete.noun.one : folderDelete.noun.many}{' '}
                will go back to{' '}
                <b className="font-semibold">{SOURCE_LABELS[source].folder}</b>.
              </span>
            ))
          }
          canDeleteItems={!!folderDelete.deleteItems}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={handleDialogConfirm}
        />
      )}
      {confirmDelete && !folderDelete && (
        <DeleteFolderDialog
          folder={confirmDelete}
          parentName={parentNameOf(confirmDelete)}
          subfolderCount={deleteImpact.subfolderCount}
          itemCount={deleteImpact.itemCount}
          noun={GENERIC_ITEM_NOUN}
          canDeleteItems={false}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={async () => {
            if (!onDeleteFolder) return;
            await onDeleteFolder(confirmDelete.id, 'move-to-parent');
            if (selectedFolderId === confirmDelete.id) onSelectFolder(null);
            setConfirmDelete(null);
            setCommitError(null);
          }}
        />
      )}
    </div>
  );
};

const SidebarNavButton: React.FC<{
  icon: LucideIcon;
  label: string;
  selected: boolean;
  isRail: boolean;
  count?: number;
  isOver?: boolean;
  dropRef?: (node: HTMLElement | null) => void;
  anchor?: TourAnchorAttrs;
  onClick: () => void;
  tourId?: TourAnchorId;
}> = ({
  icon: Icon,
  label,
  selected,
  isRail,
  count,
  isOver,
  dropRef,
  anchor,
  onClick,
  tourId,
}) => (
  <button
    {...anchor}
    ref={dropRef}
    type="button"
    onClick={onClick}
    title={isRail ? label : undefined}
    aria-label={isRail ? label : undefined}
    aria-current={selected ? 'location' : undefined}
    {...(tourId ? tourAttr(tourId) : {})}
    className={`flex items-center rounded-lg font-semibold text-left transition-colors ${
      isRail ? 'justify-center' : ''
    } ${
      selected
        ? 'bg-brand-blue-primary/10 text-brand-blue-dark'
        : 'text-slate-700 hover:bg-slate-100'
    } ${isOver ? 'ring-2 ring-brand-blue-primary/60 bg-brand-blue-lighter/40' : ''}`}
    style={{
      gap: isRail ? '0' : 'min(8px, 2cqmin)',
      paddingInline: isRail ? '0' : 'min(8px, 2cqmin)',
      paddingBlock: 'min(6px, 1.5cqmin)',
      fontSize: 'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))',
    }}
  >
    <Icon
      style={{
        width: 'min(16px, 4.5cqmin)',
        height: 'min(16px, 4.5cqmin)',
        flexShrink: 0,
      }}
    />
    {!isRail && <span className="flex-1 wrap-break-word">{label}</span>}
    {!isRail && count != null && count > 0 && (
      <span
        className={`inline-flex items-center justify-center rounded-full font-bold leading-none ${
          selected
            ? 'bg-brand-blue-primary/20 text-brand-blue-dark'
            : 'bg-slate-200 text-slate-600'
        }`}
        style={{
          paddingInline: 'min(6px, 1.5cqmin)',
          fontSize: 'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {count}
      </span>
    )}
  </button>
);

/** A row in the Library page's folder list; matches the folder rows' indent. */
const PageNavButton: React.FC<{
  icon: LucideIcon;
  label: string;
  selected: boolean;
  count?: number;
  muted?: boolean;
  anchor?: TourAnchorAttrs;
  onClick: () => void;
  tourId: TourAnchorId;
}> = ({
  icon: Icon,
  label,
  selected,
  count,
  muted,
  anchor,
  onClick,
  tourId,
}) => (
  <button
    {...anchor}
    type="button"
    onClick={onClick}
    aria-current={selected ? 'location' : undefined}
    data-closes-sheet={muted ? undefined : true}
    {...tourAttr(tourId)}
    className={`flex h-8 items-center gap-2.5 rounded-md pl-6 pr-2 text-left text-[13px] transition-colors ${
      selected
        ? 'bg-brand-blue-primary/10 font-semibold text-brand-blue-primary'
        : muted
          ? 'font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800'
          : 'font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900'
    }`}
  >
    <Icon
      className={`h-4 w-4 shrink-0 ${selected ? '' : 'text-slate-400'}`}
      aria-hidden
    />
    <span className="min-w-0 flex-1 wrap-break-word">{label}</span>
    {count != null && count > 0 && (
      <span className="text-xs tabular-nums text-slate-400">{count}</span>
    )}
  </button>
);

const GENERIC_ITEM_NOUN = { one: 'item', many: 'items' };

const NEW_FOLDER_INPUT_CLASS =
  'w-full px-2 py-1.5 text-sm rounded-lg border border-brand-blue-primary/40 bg-white focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40';

export default FolderSidebar;
