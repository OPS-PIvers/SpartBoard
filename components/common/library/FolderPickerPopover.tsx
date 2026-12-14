/**
 * FolderPickerPopover — lightweight single-select folder picker.
 *
 * Used by:
 *   1. Row "Move to folder" kebab action (see `folderMenuAction.ts`)
 *   2. `FolderSelectField` in editor modals
 *   3. Bulk-action bar's "Move to folder" button
 *
 * Renders a flat list of all folders (indented by depth to convey hierarchy)
 * plus a top "All items" entry that maps to `folderId = null` (root). Keeps
 * it dumb: fully controlled, no Firestore access. Callers pass the current
 * folders from `useFolders()` and handle the move/commit themselves.
 */

import React, { useId, useMemo, type RefObject } from 'react';
import { Folder as FolderIcon, Check, Inbox } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { AnchoredPanel } from '@/components/common/Popover';
import type { LibraryFolder } from '@/types';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { flattenTree } from '@/utils/folderTree';
import { folderColorSwatch } from './folderColors';

export interface FolderPickerPopoverProps {
  folders: LibraryFolder[];
  /** Currently-selected folder id (`null` = root / "All items"); undefined checks nothing. */
  selectedFolderId: string | null | undefined;
  onSelect: (folderId: string | null) => void;
  /** Called when the user dismisses the popover (click outside, Esc). */
  onClose: () => void;
  /** Header copy, e.g. "Move quiz to…". */
  title?: string;
  /**
   * Layout mode:
   *   - `'popover'` (default): the shared AnchoredPanel hung from `anchorRef`.
   *   - `'dialog'`: fixed-position centered modal with a backdrop, suitable
   *     for use from a row action without a stable anchor.
   */
  variant?: 'popover' | 'dialog';
  /**
   * Anchor element for the `'popover'` variant; without one it opens as a dialog.
   */
  anchorRef?: RefObject<HTMLElement | null>;
  rootAnchor?: TourAnchorAttrs;
  rowAnchor?: (folderId: string) => TourAnchorAttrs;
  /** Label for the null choice; defaults to "All items (no folder)". */
  rootLabel?: string;
}

const POPOVER_WIDTH = 256;
const POPOVER_MAX_HEIGHT = 288;

export const FolderPickerPopover: React.FC<FolderPickerPopoverProps> = ({
  folders,
  selectedFolderId,
  onSelect,
  onClose,
  title = 'Move to folder',
  variant = 'popover',
  anchorRef,
  rootAnchor,
  rowAnchor,
  rootLabel,
}) => {
  const headerId = useId();
  const asDialog = variant === 'dialog' || !anchorRef;

  const flat = useMemo(
    () => flattenTree(folders, (f) => f.parentId),
    [folders]
  );

  const renderRow = (
    id: string | null,
    name: string,
    depth: number,
    icon: React.ReactNode
  ): React.ReactElement => {
    const selected = selectedFolderId === id;
    return (
      <button
        {...(id === null ? rootAnchor : rowAnchor?.(id))}
        key={id ?? 'root'}
        type="button"
        onClick={() => {
          onSelect(id);
          onClose();
        }}
        className={`flex w-full items-center gap-2 rounded-md text-left transition-colors ${
          selected
            ? 'bg-brand-blue-primary/10 text-brand-blue-primary'
            : 'text-slate-700 hover:bg-slate-100'
        }`}
        style={{
          paddingInline: 'min(10px, 2.5cqmin)',
          paddingBlock: 'min(6px, 1.5cqmin)',
          paddingLeft: `calc(min(10px, 2.5cqmin) + ${depth * 14}px)`,
          fontSize: 'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        <span className="shrink-0 text-slate-400">{icon}</span>
        <span className="flex-1 truncate">{name}</span>
        {selected && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
      </button>
    );
  };

  const content = (
    <>
      <header
        id={headerId}
        className="border-b border-slate-200 font-semibold text-slate-500"
        style={{
          paddingInline: 'min(12px, 3cqmin)',
          paddingBlock: 'min(8px, 2cqmin)',
          fontSize: 'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
        }}
      >
        {title}
      </header>
      <div
        className="flex-1 overflow-y-auto"
        style={{
          paddingInline: 'min(6px, 1.5cqmin)',
          paddingBlock: 'min(6px, 1.5cqmin)',
        }}
      >
        {renderRow(
          null,
          rootLabel ?? 'All items (no folder)',
          0,
          <Inbox className="h-4 w-4" aria-hidden="true" />
        )}
        {flat.length === 0 ? (
          <p
            className="text-slate-400"
            style={{
              paddingInline: 'min(10px, 2.5cqmin)',
              paddingBlock: 'min(8px, 2cqmin)',
              fontSize:
                'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            No folders yet. Create one from the sidebar.
          </p>
        ) : (
          flat.map(({ node, depth }) =>
            renderRow(
              node.id,
              node.name,
              depth,
              <FolderIcon
                className={`h-4 w-4 ${folderColorSwatch(node.color)?.icon ?? ''}`}
                aria-hidden="true"
              />
            )
          )
        )}
      </div>
    </>
  );

  if (asDialog) {
    return (
      <Modal
        isOpen
        onClose={onClose}
        variant="bare"
        zIndex="z-dialog"
        maxWidth="max-w-xs"
        captureEscape
        ariaLabelledby={headerId}
      >
        <div className="relative flex max-h-[80vh] w-full flex-col rounded-xl border border-slate-200 bg-white/95 shadow-2xl backdrop-blur-md">
          {content}
        </div>
      </Modal>
    );
  }

  return (
    <AnchoredPanel
      labelledBy={headerId}
      anchorRef={anchorRef}
      onClose={onClose}
      align="start"
      width={POPOVER_WIDTH}
      maxHeight={POPOVER_MAX_HEIGHT}
      padding="none"
      className="flex flex-col"
      captureEscape
    >
      {content}
    </AnchoredPanel>
  );
};
