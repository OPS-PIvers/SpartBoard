// Path bar, search scope and folder rows above the library list (docs/plans/shipped/LIBRARY_FOLDERS.md D3, D4, D7).
import { isImeComposing } from '@/utils/imeComposing';
import React, { useContext, useRef, useState } from 'react';
import { ChevronRight, Folder } from 'lucide-react';
import { useDroppable } from '@dnd-kit/core';
import { tourAttr } from '@/config/tourAnchors';
import { useLibraryDrag } from './LibraryDragContext';
import { LibraryGridLockContext } from './LibraryGridLockContext';
import { crumbDroppableId, folderRowDroppableId } from './folderDropTargets';
import type { LibraryViewMode } from './types';
import { folderColorSwatch } from './folderColors';
import {
  LibraryRowWidthContext,
  useCompactListRow,
} from './LibraryRowWidthContext';
import { useLibraryPageChrome } from './LibraryPageChromeContext';
import {
  breadcrumbEntries,
  folderPath,
  folderPathLabel,
  type LibraryLocation,
} from './folderView';
import type {
  FolderRowReorder,
  LibraryFolderRow,
  LibraryFolderViewModel,
} from './LibraryFolderViewContext';
import { isSourceFolderId } from './sourceFolders';

export const LIBRARY_ROOT_LABEL = 'Library';

const textStyle: React.CSSProperties = {
  fontSize: 'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))',
};
const iconStyle: React.CSSProperties = {
  width: 'min(14px, 4cqmin)',
  height: 'min(14px, 4cqmin)',
  flexShrink: 0,
};

// A parent level in the path bar is also a drop target, to move items up (D12).
const CrumbButton: React.FC<{
  folderId: string | null;
  label: string;
  onClick: () => void;
}> = ({ folderId, label, onClick }) => {
  const { enabled } = useLibraryDrag();
  const { setNodeRef, isOver } = useDroppable({
    id: crumbDroppableId(folderId),
    data: { type: 'folder', folderId },
    disabled: !enabled,
  });
  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onClick}
      {...tourAttr('library-shell.folder-crumb')}
      className={`rounded px-0.5 wrap-break-word focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40 ${
        isOver
          ? 'bg-brand-blue-lighter text-brand-blue-primary ring-2 ring-brand-blue-primary'
          : 'hover:text-brand-blue-primary hover:underline'
      }`}
    >
      {label}
    </button>
  );
};

const Breadcrumb: React.FC<{ model: LibraryFolderViewModel }> = ({ model }) => {
  const { location, navigate, index } = model;
  if (location.kind !== 'folder') return null;
  const entries = breadcrumbEntries(folderPath(location.folderId, index));
  const go = (next: LibraryLocation) => () => navigate(next);
  return (
    <nav aria-label="Folder path" className="min-w-0">
      <ol
        className="flex flex-wrap items-center text-slate-500"
        style={{ ...textStyle, gap: 'min(4px, 1cqmin)' }}
      >
        {entries.map((entry, i) => {
          const last = i === entries.length - 1;
          const key =
            entry.kind === 'folder' ? entry.folder.id : `${entry.kind}-${i}`;
          let content: React.ReactNode;
          if (entry.kind === 'gap') {
            content = (
              <span
                title={folderPathLabel(entry.hidden)}
                aria-label="More folders"
              >
                …
              </span>
            );
          } else {
            const label =
              entry.kind === 'root' ? LIBRARY_ROOT_LABEL : entry.folder.name;
            const target: LibraryLocation = {
              kind: 'folder',
              folderId: entry.kind === 'root' ? null : entry.folder.id,
            };
            content = last ? (
              <span
                className="font-semibold text-brand-blue-dark wrap-break-word"
                aria-current="location"
              >
                {label}
              </span>
            ) : (
              <CrumbButton
                folderId={target.folderId}
                label={label}
                onClick={go(target)}
              />
            );
          }
          return (
            <li
              key={key}
              className="flex min-w-0 items-center"
              style={{ gap: 'min(4px, 1cqmin)' }}
            >
              {i > 0 && (
                <ChevronRight
                  aria-hidden
                  className="text-slate-400"
                  style={iconStyle}
                />
              )}
              {content}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};

const NameField: React.FC<{
  folderId: string;
  initial: string;
  fontSize: string;
}> = ({ folderId, initial, fontSize }) => {
  const { finishRename } = useLibraryDrag();
  const [value, setValue] = useState(initial);
  // Enter or Escape settles the name; a blur fired as the field unmounts must not save again.
  const settled = useRef(false);
  const settle = (name: string | null) => {
    if (settled.current) return;
    settled.current = true;
    finishRename(folderId, name);
  };
  return (
    <input
      // Focus and select the new folder's name so typing replaces it (D14).
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      aria-label="Folder name"
      {...tourAttr('library-shell.folder-name')}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !isImeComposing(e)) settle(value);
        if (e.key === 'Escape') {
          e.stopPropagation();
          settle(null);
        }
      }}
      onBlur={() => settle(value)}
      className="min-w-0 flex-1 rounded-md border border-brand-blue-primary bg-white px-2 py-1 font-bold text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/30"
      style={{ fontSize }}
    />
  );
};

export const FolderRowButton: React.FC<{
  row: LibraryFolderRow;
  viewMode: LibraryViewMode;
  onOpen: () => void;
  /** Drag this row among its sibling folder rows to reorder them. */
  reorder?: FolderRowReorder | null;
}> = ({ row, viewMode, onOpen, reorder }) => {
  const isList = viewMode === 'list';
  const swatch = folderColorSwatch(row.folder.color);
  const drag = useLibraryDrag();
  const lock = useContext(LibraryGridLockContext);
  const compactRow = useCompactListRow(isList);
  // Item rows drop their grip under 640px on the Library page; folder rows match.
  const rowWidth = useContext(LibraryRowWidthContext);
  const pageNarrow =
    useLibraryPageChrome() != null && rowWidth != null && rowWidth < 640;
  const { setNodeRef, isOver } = useDroppable({
    id: folderRowDroppableId(row.folder.id),
    data: { type: 'folder', folderId: row.folder.id },
    disabled: !drag.enabled,
  });
  const renaming = drag.renamingFolderId === row.folder.id;
  const folderId = row.folder.id;
  const canDrag = reorder != null && !renaming && !isSourceFolderId(folderId);
  const hintPlace =
    reorder?.draggingId != null &&
    reorder.draggingId !== folderId &&
    reorder.hint?.folderId === folderId
      ? reorder.hint.place
      : null;
  const reorderProps: React.HTMLAttributes<HTMLElement> & {
    draggable?: boolean;
  } = canDrag
    ? {
        draggable: true,
        onDragStart: (e) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', row.folder.name);
          reorder.start(folderId);
        },
        onDragEnd: () => reorder.end(),
        onDragOver: (e) => {
          if (reorder.draggingId == null || reorder.draggingId === folderId)
            return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          const rect = e.currentTarget.getBoundingClientRect();
          const before = isList
            ? e.clientY < rect.top + rect.height / 2
            : e.clientX < rect.left + rect.width / 2;
          reorder.over({ folderId, place: before ? 'before' : 'after' });
        },
        onDragLeave: (e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          reorder.leave(folderId);
        },
        onDrop: (e) => {
          if (reorder.draggingId == null) return;
          e.preventDefault();
          reorder.drop();
        },
      }
    : {};
  const hintLine = hintPlace ? (
    <span
      aria-hidden
      className={`pointer-events-none absolute rounded-full bg-brand-blue-primary ${
        isList
          ? `inset-x-0 h-0.5 ${hintPlace === 'before' ? 'top-0' : 'bottom-0'}`
          : `inset-y-0 w-0.5 ${hintPlace === 'before' ? '-left-1.5' : '-right-1.5'}`
      }`}
    />
  ) : null;
  const nameSize = isList ? 'min(14px, 4.5cqmin)' : 'min(15px, 4.8cqmin)';
  const className = `relative flex w-full items-center text-left transition-colors ${
    reorder?.draggingId === row.folder.id ? 'opacity-50' : ''
  } focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-blue-primary/40 ${
    isOver
      ? 'bg-brand-blue-lighter/40 ring-2 ring-inset ring-brand-blue-primary'
      : isList
        ? 'bg-white hover:bg-amber-50'
        : `rounded-2xl border hover:brightness-95 ${swatch?.row ?? 'border-amber-200 bg-amber-50'}`
  }`;
  const content = (
    <>
      {hintLine}
      {/* Lines the folder icon up with item rows, which keep room for a drag grip. */}
      {isList && !lock.dragDisabled && !compactRow && !pageNarrow && (
        <span aria-hidden className="h-8 w-6 shrink-0" />
      )}
      <span
        className={`flex shrink-0 items-center justify-center rounded-lg ${
          swatch
            ? `${swatch.row.split(' ')[0]} ${swatch.icon}`
            : 'bg-amber-100 text-amber-700'
        }`}
        style={
          isList
            ? { width: 'min(48px, 13cqmin)', height: 'min(48px, 13cqmin)' }
            : { width: 'min(36px, 10cqmin)', height: 'min(36px, 10cqmin)' }
        }
        aria-hidden
      >
        <Folder
          style={{ width: 'min(22px, 6cqmin)', height: 'min(22px, 6cqmin)' }}
        />
      </span>
      {renaming ? (
        <NameField
          folderId={row.folder.id}
          initial={row.folder.name}
          fontSize={nameSize}
        />
      ) : (
        <span
          className="min-w-0 flex-1 wrap-break-word font-bold text-slate-800"
          style={{ fontSize: nameSize }}
        >
          {row.folder.name}
        </span>
      )}
      {isOver ? (
        <span
          className="shrink-0 rounded-full bg-brand-blue-primary font-bold text-white"
          style={{
            fontSize: 'calc(min(12px, 3.8cqmin) * var(--widget-text-scale, 1))',
            paddingInline: 'min(10px, 3cqmin)',
            paddingBlock: 'min(4px, 1.2cqmin)',
          }}
        >
          Move into {row.folder.name}
        </span>
      ) : (
        <span
          className="shrink-0 font-medium text-slate-500"
          style={{
            fontSize: 'calc(min(12px, 3.8cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {row.label}
        </span>
      )}
    </>
  );
  const style: React.CSSProperties = {
    gap: 'min(10px, 2.5cqmin)',
    padding: isList
      ? 'min(8px, 2cqmin) min(10px, 2.5cqmin)'
      : 'min(12px, 3cqmin)',
  };
  if (renaming) {
    return (
      <div
        ref={setNodeRef}
        data-testid="library-folder-row"
        className={className}
        style={style}
      >
        {content}
      </div>
    );
  }
  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onOpen}
      {...reorderProps}
      {...tourAttr('library-shell.folder-row')}
      data-testid="library-folder-row"
      className={className}
      style={style}
    >
      {content}
    </button>
  );
};

export const FolderViewHeader: React.FC<{
  model: LibraryFolderViewModel;
  viewMode: LibraryViewMode;
  /** False when `LibraryGrid` draws the folder rows inside its own list. */
  includeRows?: boolean;
}> = ({ model, viewMode, includeRows = true }) => {
  const { location, searchActive, searchScope, index } = model;
  const folderRows = includeRows ? model.folderRows : [];
  const openFolder =
    location.kind === 'folder' && location.folderId != null
      ? index.byId.get(location.folderId)
      : undefined;
  // At the top level, All items and Recent, the side panel already says where you are.
  const showPathBar = openFolder != null;
  const showScope = searchActive && openFolder != null;
  if (!showPathBar && folderRows.length === 0) return null;
  const isList = viewMode === 'list';
  return (
    <div
      className="flex flex-col"
      style={{
        gap: 'min(8px, 2cqmin)',
        marginBottom:
          folderRows.length > 0 ? 'min(8px, 2cqmin)' : 'min(10px, 2.5cqmin)',
      }}
    >
      {showPathBar && (
        <div
          className="flex flex-wrap items-center justify-between"
          style={{ gap: 'min(8px, 2cqmin)' }}
        >
          <Breadcrumb model={model} />
          {showScope && (
            <button
              type="button"
              onClick={() =>
                model.setSearchScope(
                  searchScope === 'folder' ? 'all' : 'folder'
                )
              }
              {...tourAttr('library-shell.folder-search-scope')}
              className="rounded-lg font-semibold text-brand-blue-primary hover:bg-brand-blue-lighter/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40"
              style={{
                ...textStyle,
                paddingInline: 'min(8px, 2cqmin)',
                paddingBlock: 'min(2px, 0.6cqmin)',
              }}
            >
              {searchScope === 'folder'
                ? `Search all of ${LIBRARY_ROOT_LABEL}`
                : `Search only ${openFolder.name}`}
            </button>
          )}
        </div>
      )}
      {folderRows.length > 0 && (
        <div
          className={
            isList
              ? 'flex flex-col divide-y divide-slate-200 border-y border-slate-200'
              : 'grid gap-3'
          }
          style={
            isList
              ? undefined
              : {
                  gridTemplateColumns:
                    'repeat(auto-fill, minmax(min(240px, 80cqmin), 1fr))',
                }
          }
          data-testid="library-folder-rows"
        >
          {folderRows.map((row) => (
            <FolderRowButton
              key={row.folder.id}
              row={row}
              viewMode={viewMode}
              reorder={model.folderReorder}
              onOpen={() =>
                model.navigate({ kind: 'folder', folderId: row.folder.id })
              }
            />
          ))}
        </div>
      )}
    </div>
  );
};
