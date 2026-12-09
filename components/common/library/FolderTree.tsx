/**
 * FolderTree — recursive folder tree renderer used inside `FolderSidebar`.
 *
 * Wave 3-B UI: renders a keyboard-navigable tree with expand/collapse per
 * branch, per-folder item counts, inline rename, and a context-menu-style
 * overflow button for Rename / Delete / Move-to-Root. The tree is pure —
 * all state (selection, expansion, rename modes) is owned by the parent
 * `FolderSidebar`, which wires up the CRUD callbacks coming from
 * `useFolders`.
 *
 * Kept separate from `FolderSidebar` so Wave 3-B can unit-test the
 * recursive rendering + expand/collapse behavior in isolation.
 */

import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';

// Folder rows share one pseudo type so a tour step can follow the folder picked earlier.
const FOLDER_TOUR_TYPE = 'folders';
import {
  Folder,
  FolderOpen,
  ChevronRight,
  ChevronDown,
  MoreHorizontal,
  Users2,
} from 'lucide-react';
import { useDroppable } from '@dnd-kit/core';
import type { LibraryFolder, LibraryFolderColor } from '@/types';
import { useClickOutside } from '@/hooks/useClickOutside';
import { isEscapeFromWidgetInput } from '@/utils/domHelpers';
import { folderDroppableId, type FolderDropData } from './folderDropTargets';
import { useFolderPanelMode } from './LibraryFolderPanelContext';
import { folderColorSwatch } from './folderColors';
import { FolderColorPicker } from './FolderColorPicker';
import { FolderNameInput } from './FolderNameInput';
import { isSourceFolderId } from './sourceFolders';
import { useLibraryPageChrome } from './LibraryPageChromeContext';
import {
  buildFolderIndex,
  folderDropIndex,
  type FolderDropHint,
} from './folderView';

export interface FolderTreeProps {
  /** Flat folder list — the tree shape is derived from `parentId`. */
  folders: LibraryFolder[];
  /** Which subtree to render. `null` = start from root-level folders. */
  parentId?: string | null;
  /** Current depth — used for indentation. Defaults to 0 at the root. */
  depth?: number;

  /** Currently-selected folder id (`null` = root). */
  selectedFolderId: string | null;
  onSelectFolder: (folderId: string | null) => void;

  /** Expand/collapse state, keyed by folder id. */
  expanded: Record<string, boolean>;
  onToggleExpanded: (folderId: string) => void;

  /** Optional item count per folder id, rendered as a trailing badge. */
  itemCounts?: Record<string, number>;

  /** Which folder id currently has its overflow menu open. */
  openMenuId: string | null;
  onOpenMenu: (folderId: string | null) => void;

  /** Which folder id is in inline-rename mode. */
  renamingId: string | null;
  onStartRename: (folderId: string) => void;
  onCommitRename: (folderId: string, nextName: string) => void;
  onCancelRename: () => void;

  /** Triggers the delete flow in the parent sidebar. */
  onRequestDelete: (folder: LibraryFolder) => void;
  /** Create a child folder under this folder. */
  onCreateChild: (parentId: string) => void;
  /** Move a folder up to the root (null parent). */
  onMoveToRoot: (folderId: string) => void;
  /** Set or clear a folder's colour; omit to hide the colour row in the menu. */
  onSetColor?: (folderId: string, color: LibraryFolderColor | null) => void;
  /** Move a folder to a slot among its movable siblings; omit to hide Move up, Move down and drag. */
  onReorder?: (folderId: string, toIndex: number) => void;
  /** Opens Share with PLC for a folder; omit to hide it. */
  onShare?: (folder: LibraryFolder) => void;
  /** Copies a link that adds a copy of the folder to someone's library; omit to hide it. */
  onCopyLink?: (folder: LibraryFolder) => void;

  /**
   * When true, each folder row becomes a `useDroppable` target. Must be
   * rendered inside a `DndContext` (see `LibraryDndContext`). Drops fire via
   * the parent context's `onDropOnFolder` callback, not through this prop.
   */
  enableDrop?: boolean;
}

const INDENT_PX = 14;

interface FolderDragState {
  draggingId: string | null;
  setDraggingId: (id: string | null) => void;
  hint: FolderDropHint | null;
  setHint: (hint: FolderDropHint | null) => void;
}

// Owned by the top-level tree so nested subtrees share one drag.
const FolderDragContext = createContext<FolderDragState | null>(null);

interface FolderRowProps {
  folder: LibraryFolder;
  depth: number;
  hasChildren: boolean;
  isExpanded: boolean;
  isSelected: boolean;
  isMenuOpen: boolean;
  isRenaming: boolean;
  count: number;
  enableDrop: boolean;
  onSelectFolder: (folderId: string | null) => void;
  onToggleExpanded: (folderId: string) => void;
  onOpenMenu: (folderId: string | null) => void;
  onStartRename: (folderId: string) => void;
  onCommitRename: (folderId: string, nextName: string) => void;
  onCancelRename: () => void;
  onRequestDelete: (folder: LibraryFolder) => void;
  onCreateChild: (parentId: string) => void;
  onMoveToRoot: (folderId: string) => void;
  onSetColor?: (folderId: string, color: LibraryFolderColor | null) => void;
  onShare?: (folder: LibraryFolder) => void;
  onCopyLink?: (folder: LibraryFolder) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  /** Sibling ids this row can be dragged among; omit to make the row not draggable. */
  dragSiblings?: readonly string[];
  onDropFolder?: (folderId: string, toIndex: number) => void;
}

/**
 * Single folder row. Extracted into a component so we can call the
 * `useDroppable` hook per-row without violating the Rules of Hooks.
 */
const FolderRow: React.FC<FolderRowProps> = ({
  folder,
  depth,
  hasChildren,
  isExpanded,
  isSelected,
  isMenuOpen,
  isRenaming,
  count,
  enableDrop,
  onSelectFolder,
  onToggleExpanded,
  onOpenMenu,
  onStartRename,
  onCommitRename,
  onCancelRename,
  onRequestDelete,
  onCreateChild,
  onMoveToRoot,
  onSetColor,
  onShare,
  onCopyLink,
  onMoveUp,
  onMoveDown,
  dragSiblings,
  onDropFolder,
}) => {
  const panelMode = useFolderPanelMode();
  const drag = useContext(FolderDragContext);
  const isRail = panelMode === 'rail';
  const onPage = useLibraryPageChrome() != null;
  const iconTint =
    folderColorSwatch(folder.color)?.icon ??
    (onPage
      ? isSelected
        ? 'text-brand-blue-primary'
        : 'text-slate-400'
      : undefined);
  const folderIconSize = onPage ? 16 : 14;
  // Source folders can't be renamed, recoloured, nested into or deleted (D21).
  const locked = isSourceFolderId(folder.id);
  const dropData = useMemo<FolderDropData>(
    () => ({ type: 'folder', folderId: folder.id }),
    [folder.id]
  );
  const droppable = useDroppable({
    id: folderDroppableId(folder.id),
    data: dropData,
    disabled: !enableDrop,
  });
  const isOver = enableDrop && droppable.isOver;

  // The overflow popover has no backdrop, so a click anywhere else on the
  // page (another folder row, the item grid, a different widget) must
  // dismiss it — every other kebab/overflow menu in this codebase does this
  // (e.g. SidebarPlcs's PlcRow). `menuRef` is only attached while the popover
  // is rendered, so `useClickOutside` is a no-op (ref.current is null) when
  // the menu is closed.
  const menuRef = useRef<HTMLDivElement>(null);
  const kebabRef = useRef<HTMLButtonElement>(null);
  useClickOutside(menuRef, () => onOpenMenu(null), [kebabRef]);
  useEffect(() => {
    if (!isMenuOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isEscapeFromWidgetInput(e)) return;
      // Prevent DashboardView's global Escape handler from minimizing the focused widget (see #2266).
      e.stopPropagation();
      onOpenMenu(null);
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isMenuOpen, onOpenMenu]);

  const draggable = !isRail && !isRenaming && dragSiblings != null && !!drag;
  const draggingSibling =
    drag?.draggingId != null &&
    drag.draggingId !== folder.id &&
    (dragSiblings?.includes(drag.draggingId) ?? false);
  const hintPlace =
    draggingSibling && drag?.hint?.folderId === folder.id
      ? drag.hint.place
      : null;
  // dragend never reaches a row that unmounts or loses draggable mid-drag, so clear on that.
  const setDraggingId = drag?.setDraggingId;
  const setDragHint = drag?.setHint;
  const dragActive = draggable && drag?.draggingId === folder.id;
  useEffect(() => {
    if (!dragActive) return undefined;
    return () => {
      setDraggingId?.(null);
      setDragHint?.(null);
    };
  }, [dragActive, setDraggingId, setDragHint]);
  const dragHandlers: React.HTMLAttributes<HTMLDivElement> = draggable
    ? {
        draggable: true,
        onDragStart: (e) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', folder.name);
          onOpenMenu(null);
          drag.setDraggingId(folder.id);
        },
        onDragEnd: () => {
          drag.setDraggingId(null);
          drag.setHint(null);
        },
      }
    : {};
  const dropHandlers: React.HTMLAttributes<HTMLDivElement> = draggingSibling
    ? {
        onDragOver: (e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          const rect = e.currentTarget.getBoundingClientRect();
          const place =
            e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
          if (hintPlace !== place) drag.setHint({ folderId: folder.id, place });
        },
        onDragLeave: (e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          if (drag.hint?.folderId === folder.id) drag.setHint(null);
        },
        onDrop: (e) => {
          e.preventDefault();
          const fromId = drag.draggingId;
          const hint = drag.hint;
          drag.setDraggingId(null);
          drag.setHint(null);
          if (!fromId || !hint || !dragSiblings || !onDropFolder) return;
          const to = folderDropIndex(dragSiblings, fromId, hint);
          if (to != null) onDropFolder(fromId, to);
        },
      }
    : {};

  // Rail mode: render a single icon button per folder so the tiny rail is
  // still navigable. Nesting/rename/menu affordances are suppressed; the
  // user can expand the panel to access them.
  if (isRail) {
    return (
      <div
        ref={enableDrop ? droppable.setNodeRef : undefined}
        className={`flex items-center justify-center rounded-lg transition-colors ${
          isSelected
            ? 'bg-brand-blue-primary/15 text-brand-blue-dark'
            : 'text-slate-500 hover:bg-slate-100'
        } ${
          isOver
            ? 'ring-2 ring-brand-blue-primary/60 bg-brand-blue-lighter/40'
            : ''
        }`}
        style={{ paddingBlock: 'min(6px, 1.5cqmin)' }}
      >
        <button
          type="button"
          onClick={() => onSelectFolder(folder.id)}
          title={`${folder.name}${count > 0 ? ` (${count})` : ''}`}
          aria-label={`${folder.name}, ${count} items`}
          {...tourFieldAttr(
            'library-shell.folder-tree-item',
            FOLDER_TOUR_TYPE,
            folder.id
          )}
          className="flex items-center justify-center"
          style={{
            width: 'min(32px, 9cqmin)',
            height: 'min(32px, 9cqmin)',
          }}
        >
          <Folder
            className={iconTint}
            style={{
              width: 'min(16px, 4.5cqmin)',
              height: 'min(16px, 4.5cqmin)',
            }}
          />
        </button>
      </div>
    );
  }

  return (
    <div
      ref={enableDrop ? droppable.setNodeRef : undefined}
      {...dragHandlers}
      {...dropHandlers}
      data-testid={draggable ? 'folder-drag-row' : undefined}
      className={`group relative flex items-center select-none transition-colors ${
        onPage ? 'min-h-8 rounded-md' : 'font-medium rounded-lg'
      } ${drag?.draggingId === folder.id ? 'opacity-50' : ''} ${
        isSelected
          ? onPage
            ? 'bg-brand-blue-primary/10 font-semibold text-brand-blue-primary'
            : 'bg-brand-blue-primary/10 text-brand-blue-dark'
          : onPage
            ? 'font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            : 'text-slate-700 hover:bg-slate-100'
      } ${
        isOver
          ? 'ring-2 ring-brand-blue-primary/60 bg-brand-blue-lighter/40'
          : ''
      }`}
      style={{
        paddingLeft: depth * INDENT_PX + 4,
        gap: onPage ? 4 : 'min(4px, 1cqmin)',
        fontSize: onPage
          ? 13
          : 'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      {hintPlace && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-1 h-0.5 rounded-full bg-brand-blue-primary ${
            hintPlace === 'before' ? '-top-px' : '-bottom-px'
          }`}
        />
      )}
      {/* Expand/collapse chevron. */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (hasChildren) onToggleExpanded(folder.id);
        }}
        className="shrink-0 w-4 h-5 flex items-center justify-center text-slate-400"
        aria-label={isExpanded ? 'Collapse' : 'Expand'}
        {...tourAttr('library-shell.folder-tree-expand')}
        tabIndex={-1}
      >
        {hasChildren ? (
          isExpanded ? (
            <ChevronDown size={12} />
          ) : (
            <ChevronRight size={12} />
          )
        ) : null}
      </button>

      {/* Primary select action — a real <button> wrapping the folder icon +
          name. Kept distinct from the outer container so the chevron and
          overflow menu buttons aren't nested inside another interactive
          element (HTML spec + screen-reader clarity). During inline rename
          we render the input in its place to avoid nesting an <input> inside
          a <button>, which is invalid HTML. */}
      {isRenaming ? (
        <span className="flex-1 min-w-0 flex items-center gap-1 py-1">
          <span
            className={`shrink-0 ${iconTint ?? 'text-brand-blue-primary/80'}`}
          >
            {isExpanded && hasChildren ? (
              <FolderOpen size={folderIconSize} />
            ) : (
              <Folder size={folderIconSize} />
            )}
          </span>
          <FolderNameInput
            initial={folder.name}
            onCommit={(next) => onCommitRename(folder.id, next)}
            onCancel={onCancelRename}
            anchor={tourAttr('library-shell.folder-rename-input')}
          />
        </span>
      ) : (
        <button
          type="button"
          onClick={() => onSelectFolder(folder.id)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' && hasChildren && !isExpanded) {
              e.preventDefault();
              onToggleExpanded(folder.id);
            } else if (e.key === 'ArrowLeft' && hasChildren && isExpanded) {
              e.preventDefault();
              onToggleExpanded(folder.id);
            } else if (e.key === 'F2' && !locked) {
              e.preventDefault();
              onStartRename(folder.id);
            }
          }}
          className={`flex-1 min-w-0 flex items-center py-1 text-left cursor-pointer ${
            onPage ? 'gap-2.5' : 'gap-1'
          }`}
          aria-label={`${folder.name}, ${count} items`}
          aria-pressed={isSelected}
          data-closes-sheet={onPage || undefined}
          {...tourFieldAttr(
            'library-shell.folder-tree-item',
            FOLDER_TOUR_TYPE,
            folder.id
          )}
        >
          <span
            className={`shrink-0 ${iconTint ?? 'text-brand-blue-primary/80'}`}
          >
            {isExpanded && hasChildren ? (
              <FolderOpen size={folderIconSize} />
            ) : (
              <Folder size={folderIconSize} />
            )}
          </span>
          <span className="flex-1 min-w-0 wrap-break-word">{folder.name}</span>
          {onShare && (folder.plcSync?.length ?? 0) > 0 && (
            <span title="Syncs with a PLC" className="shrink-0 text-slate-400">
              <Users2 aria-label="Syncs with a PLC" size={folderIconSize - 2} />
            </span>
          )}
        </button>
      )}

      {/* Trailing slot — count badge and overflow trigger SHARE one
          fixed-width slot instead of sitting side by side. At rest the
          count shows; on hover/focus/selection it cross-fades to the kebab. This
          reclaims ~22px of name width per row (the old kebab was
          opacity-0 but still occupied layout) without any layout jump. */}
      {!isRenaming && (
        <span
          className="relative shrink-0 inline-flex items-center justify-center"
          style={{
            width: 'min(26px, 7cqw)',
            height: 'min(22px, 6cqw)',
            marginRight: 'min(2px, 0.5cqw)',
          }}
        >
          {count > 0 && (
            <span
              aria-hidden="true"
              className={`inline-flex items-center justify-center leading-none transition-opacity ${
                onPage
                  ? 'text-xs tabular-nums text-slate-400'
                  : isSelected
                    ? 'rounded-full font-bold bg-brand-blue-primary/20 text-brand-blue-dark'
                    : 'rounded-full font-bold bg-slate-200 text-slate-600'
              } ${
                locked
                  ? ''
                  : isMenuOpen || isSelected
                    ? 'opacity-0'
                    : 'group-hover:opacity-0 group-focus-within:opacity-0'
              }`}
              data-tour-reveal-swap={
                locked ? undefined : 'library-shell.folder-menu'
              }
              style={{
                paddingInline: 'min(6px, 1.5cqmin)',
                fontSize: onPage
                  ? 12
                  : 'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {count}
            </span>
          )}
          {!locked && (
            <button
              ref={kebabRef}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenMenu(isMenuOpen ? null : folder.id);
              }}
              aria-label={`Actions for ${folder.name}`}
              aria-haspopup="menu"
              aria-expanded={isMenuOpen}
              {...tourFieldAttr(
                'library-shell.folder-menu',
                FOLDER_TOUR_TYPE,
                folder.id
              )}
              className={`absolute inset-0 flex items-center justify-center rounded-md text-slate-400 hover:text-brand-blue-dark hover:bg-white/60 transition-opacity ${
                isMenuOpen || isSelected
                  ? 'opacity-100'
                  : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
              }`}
              tabIndex={-1}
            >
              <MoreHorizontal size={14} />
            </button>
          )}
        </span>
      )}

      {/* Overflow menu popover. */}
      {isMenuOpen && !locked && (
        <div
          ref={menuRef}
          role="menu"
          onClick={(e) => e.stopPropagation()}
          className="absolute right-1 top-full mt-1 z-20 min-w-[160px] rounded-xl bg-white shadow-xl border border-slate-200 p-1 text-sm"
        >
          <button
            type="button"
            role="menuitem"
            className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-slate-100 text-slate-700"
            {...tourAttr('library-shell.folder-menu-rename')}
            onClick={() => {
              onOpenMenu(null);
              onStartRename(folder.id);
            }}
          >
            Rename
          </button>
          <button
            type="button"
            role="menuitem"
            className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-slate-100 text-slate-700"
            {...tourAttr('library-shell.folder-menu-new-subfolder')}
            onClick={() => {
              onOpenMenu(null);
              onCreateChild(folder.id);
            }}
          >
            New subfolder
          </button>
          {onShare && (
            <button
              type="button"
              role="menuitem"
              className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-slate-100 text-slate-700"
              {...tourAttr('library-shell.folder-menu-share-plc')}
              onClick={() => {
                onOpenMenu(null);
                onShare(folder);
              }}
            >
              Share with PLC
            </button>
          )}
          {onCopyLink && (
            <button
              type="button"
              role="menuitem"
              className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-slate-100 text-slate-700"
              {...tourAttr('library-shell.folder-menu-copy-link')}
              onClick={() => {
                onOpenMenu(null);
                onCopyLink(folder);
              }}
            >
              Copy folder link
            </button>
          )}
          {folder.parentId != null && (
            <button
              type="button"
              role="menuitem"
              className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-slate-100 text-slate-700"
              {...tourAttr('library-shell.folder-menu-move-to-root')}
              onClick={() => {
                onOpenMenu(null);
                onMoveToRoot(folder.id);
              }}
            >
              Move to root
            </button>
          )}
          {onMoveUp && (
            <button
              type="button"
              role="menuitem"
              className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-slate-100 text-slate-700"
              {...tourAttr('library-shell.folder-menu-move-up')}
              onClick={() => {
                onOpenMenu(null);
                onMoveUp();
              }}
            >
              Move up
            </button>
          )}
          {onMoveDown && (
            <button
              type="button"
              role="menuitem"
              className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-slate-100 text-slate-700"
              {...tourAttr('library-shell.folder-menu-move-down')}
              onClick={() => {
                onOpenMenu(null);
                onMoveDown();
              }}
            >
              Move down
            </button>
          )}
          {onSetColor && (
            <div className="border-y border-slate-100 my-1">
              <FolderColorPicker
                value={folder.color}
                onChange={(color) => {
                  onOpenMenu(null);
                  onSetColor(folder.id, color);
                }}
              />
            </div>
          )}
          <button
            type="button"
            role="menuitem"
            className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-brand-red-lighter/40 text-brand-red-dark"
            {...tourAttr('library-shell.folder-menu-delete')}
            onClick={() => {
              onOpenMenu(null);
              onRequestDelete(folder);
            }}
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
};

export const FolderTree: React.FC<FolderTreeProps> = ({
  folders,
  parentId = null,
  depth = 0,
  selectedFolderId,
  onSelectFolder,
  expanded,
  onToggleExpanded,
  itemCounts,
  openMenuId,
  onOpenMenu,
  renamingId,
  onStartRename,
  onCommitRename,
  onCancelRename,
  onRequestDelete,
  onCreateChild,
  onMoveToRoot,
  onSetColor,
  onReorder,
  onShare,
  onCopyLink,
  enableDrop = false,
}) => {
  const parentDrag = useContext(FolderDragContext);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [hint, setHint] = useState<FolderDropHint | null>(null);
  const ownDrag = useMemo<FolderDragState>(
    () => ({ draggingId, setDraggingId, hint, setHint }),
    [draggingId, hint]
  );
  // Group children by parentId once per render. Sorted input is expected
  // (the hook orders by `order` asc); still, sort defensively.
  const children = useMemo(
    () =>
      [...(buildFolderIndex(folders).childrenOf.get(parentId) ?? [])].sort(
        (a, b) => a.order - b.order
      ),
    [folders, parentId]
  );

  if (children.length === 0) return null;
  // Source folders keep their fixed slots (D21), so only teacher folders move.
  const movable = children.filter((f) => !isSourceFolderId(f.id));
  const movableIds = movable.map((f) => f.id);

  const list = (
    <ul role="group" className="flex flex-col">
      {children.map((folder) => {
        const hasChildren = folders.some((f) => f.parentId === folder.id);
        const isExpanded = expanded[folder.id] ?? true;
        const isSelected = selectedFolderId === folder.id;
        const isMenuOpen = openMenuId === folder.id;
        const isRenaming = renamingId === folder.id;
        const count = itemCounts?.[folder.id] ?? 0;
        const slot = movable.indexOf(folder);

        return (
          <li
            key={folder.id}
            role="treeitem"
            aria-expanded={hasChildren ? isExpanded : undefined}
          >
            <FolderRow
              folder={folder}
              depth={depth}
              hasChildren={hasChildren}
              isExpanded={isExpanded}
              isSelected={isSelected}
              isMenuOpen={isMenuOpen}
              isRenaming={isRenaming}
              count={count}
              enableDrop={enableDrop}
              onSelectFolder={onSelectFolder}
              onToggleExpanded={onToggleExpanded}
              onOpenMenu={onOpenMenu}
              onStartRename={onStartRename}
              onCommitRename={onCommitRename}
              onCancelRename={onCancelRename}
              onRequestDelete={onRequestDelete}
              onCreateChild={onCreateChild}
              onMoveToRoot={onMoveToRoot}
              onSetColor={onSetColor}
              onShare={onShare}
              onCopyLink={onCopyLink}
              onMoveUp={
                onReorder && slot > 0
                  ? () => onReorder(folder.id, slot - 1)
                  : undefined
              }
              onMoveDown={
                onReorder && slot >= 0 && slot < movable.length - 1
                  ? () => onReorder(folder.id, slot + 1)
                  : undefined
              }
              dragSiblings={
                onReorder && slot >= 0 && movable.length > 1
                  ? movableIds
                  : undefined
              }
              onDropFolder={onReorder}
            />
            {/* Recurse into children when expanded. */}
            {isExpanded && hasChildren && (
              <FolderTree
                folders={folders}
                parentId={folder.id}
                depth={depth + 1}
                selectedFolderId={selectedFolderId}
                onSelectFolder={onSelectFolder}
                expanded={expanded}
                onToggleExpanded={onToggleExpanded}
                itemCounts={itemCounts}
                openMenuId={openMenuId}
                onOpenMenu={onOpenMenu}
                renamingId={renamingId}
                onStartRename={onStartRename}
                onCommitRename={onCommitRename}
                onCancelRename={onCancelRename}
                onRequestDelete={onRequestDelete}
                onCreateChild={onCreateChild}
                onMoveToRoot={onMoveToRoot}
                onSetColor={onSetColor}
                onReorder={onReorder}
                onShare={onShare}
                onCopyLink={onCopyLink}
                enableDrop={enableDrop}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
  return parentDrag ? (
    list
  ) : (
    <FolderDragContext.Provider value={ownDrag}>
      {list}
    </FolderDragContext.Provider>
  );
};

export default FolderTree;
