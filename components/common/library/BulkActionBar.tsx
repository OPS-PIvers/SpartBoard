/**
 * BulkActionBar — floating contextual bar shown above the grid when one or
 * more library items are selected. Surfaces count + per-action buttons +
 * Clear. Rendered by each manager above its LibraryGrid so the shell stays
 * agnostic of selection state.
 *
 * v2 (Phase 4): the `actions: BulkAction[]` prop lets callers compose
 * arbitrary multi-action toolbars (delete, duplicate, move, archive,
 * etc.). The legacy `folders + onMove + onDelete` props remain supported
 * for back-compat — they're synthesized into actions internally.
 */

import React, { useRef, useState } from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { FolderInput, Trash2, X, type LucideIcon } from 'lucide-react';
import type { LibraryFolder } from '@/types';
import { tourAttr } from '@/config/tourAnchors';
import { FolderPickerPopover } from './FolderPickerPopover';

/**
 * A single bulk action surfaced in the toolbar. The toolbar renders these
 * left-to-right between the count and the Clear button. Use `destructive`
 * for the danger styling that delete used to get exclusively.
 */
export interface BulkAction {
  id: string;
  label: string;
  icon?: LucideIcon;
  onClick: () => void | Promise<void>;
  destructive?: boolean;
  /** Disables this individual action (in addition to the toolbar-wide busy). */
  disabled?: boolean;
  anchor?: TourAnchorAttrs;
}

export interface BulkActionBarProps {
  count: number;
  onClear: () => void;
  /**
   * v2 multi-action API. When provided, takes precedence over the legacy
   * folders/onMove/onDelete props; mixing both is allowed and they
   * concatenate (legacy actions append after `actions`).
   */
  actions?: BulkAction[];
  /** Folder picker data. When omitted, the legacy "Move" button is hidden. */
  folders?: LibraryFolder[];
  onMove?: (folderId: string | null) => void | Promise<void>;
  /** Delete handler. When omitted, the legacy "Delete" button is hidden. */
  onDelete?: () => void | Promise<void>;
  /** Optional busy flag that disables actions while a batch is in-flight. */
  busy?: boolean;
  /** Anchors for the bar and its built-in buttons. */
  anchors?: {
    bar?: TourAnchorAttrs;
    move?: TourAnchorAttrs;
    delete?: TourAnchorAttrs;
    clear?: TourAnchorAttrs;
  };
}

export const BulkActionBar: React.FC<BulkActionBarProps> = ({
  count,
  onClear,
  actions,
  folders,
  onMove,
  onDelete,
  busy,
  anchors,
}) => {
  const [showFolderPicker, setShowFolderPicker] = useState(false);
  // Anchors the picker so it portals to <body> instead of stacking inside the
  // bar, where the grid rows below paint over it.
  const moveButtonRef = useRef<HTMLButtonElement>(null);

  if (count === 0) return null;

  return (
    <div
      {...anchors?.bar}
      role="region"
      aria-label="Bulk actions"
      className="flex flex-wrap items-center rounded-2xl border border-brand-blue-primary/30 bg-brand-blue-lighter/30 shadow-xs backdrop-blur-xs"
      style={{
        gap: 'min(8px, 2cqmin)',
        paddingInline: 'min(12px, 3cqmin)',
        paddingBlock: 'min(8px, 2cqmin)',
      }}
    >
      <span
        className="font-bold text-brand-blue-dark"
        style={{
          fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {count} selected
      </span>

      <div
        className="ml-auto flex items-center"
        style={{ gap: 'min(8px, 2cqmin)' }}
      >
        {/* New multi-action API: render in declaration order. */}
        {actions?.map((action) => {
          const Icon = action.icon;
          // Either the toolbar-wide `busy` or the action's own `disabled`
          // flag should disable the button. Logical OR (not ??) — both are
          // booleans where `true` should win.
          const disabled = Boolean(busy) || Boolean(action.disabled);
          return (
            <button
              {...action.anchor}
              key={action.id}
              type="button"
              onClick={() => {
                if (!disabled) void action.onClick();
              }}
              disabled={disabled}
              {...tourAttr('library-shell.bulk-action')}
              className={`inline-flex items-center rounded-lg bg-white font-bold uppercase tracking-wider shadow-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                action.destructive
                  ? 'text-brand-red-dark ring-1 ring-brand-red-primary/20 hover:bg-brand-red-lighter/30 hover:ring-brand-red-primary/40'
                  : 'text-brand-blue-dark hover:bg-brand-blue-lighter/40'
              }`}
              style={{
                gap: 'min(6px, 1.5cqmin)',
                paddingInline: 'min(12px, 3cqmin)',
                paddingBlock: 'min(6px, 1.5cqmin)',
                fontSize:
                  'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {Icon && (
                <Icon
                  style={{
                    width: 'min(14px, 3.5cqmin)',
                    height: 'min(14px, 3.5cqmin)',
                  }}
                />
              )}
              {action.label}
            </button>
          );
        })}

        {/* Legacy folders + onMove API. */}
        {folders && onMove && (
          <div className="relative">
            <button
              {...anchors?.move}
              ref={moveButtonRef}
              type="button"
              onClick={() => setShowFolderPicker((v) => !v)}
              disabled={busy}
              className="inline-flex items-center rounded-lg bg-white font-bold uppercase tracking-wider text-brand-blue-dark shadow-xs transition-colors hover:bg-brand-blue-lighter/40 disabled:cursor-not-allowed disabled:opacity-50"
              style={{
                gap: 'min(6px, 1.5cqmin)',
                paddingInline: 'min(12px, 3cqmin)',
                paddingBlock: 'min(6px, 1.5cqmin)',
                fontSize:
                  'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
              }}
              aria-haspopup="dialog"
              {...tourAttr('library-shell.bulk-move')}
              aria-expanded={showFolderPicker}
            >
              <FolderInput
                style={{
                  width: 'min(14px, 3.5cqmin)',
                  height: 'min(14px, 3.5cqmin)',
                }}
              />
              Move
            </button>
            {showFolderPicker && (
              <FolderPickerPopover
                anchorRef={moveButtonRef}
                folders={folders}
                selectedFolderId={null}
                onSelect={async (folderId) => {
                  setShowFolderPicker(false);
                  await onMove(folderId);
                }}
                onClose={() => setShowFolderPicker(false)}
              />
            )}
          </div>
        )}

        {/* Legacy onDelete API. */}
        {onDelete && (
          <button
            {...anchors?.delete}
            type="button"
            onClick={async () => {
              if (!busy) await onDelete();
            }}
            disabled={busy}
            {...tourAttr('library-shell.bulk-delete')}
            className="inline-flex items-center rounded-lg bg-white font-bold uppercase tracking-wider text-brand-red-dark shadow-xs transition-colors hover:bg-brand-red-lighter/30 disabled:cursor-not-allowed disabled:opacity-50"
            style={{
              gap: 'min(6px, 1.5cqmin)',
              paddingInline: 'min(12px, 3cqmin)',
              paddingBlock: 'min(6px, 1.5cqmin)',
              fontSize:
                'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <Trash2
              style={{
                width: 'min(14px, 3.5cqmin)',
                height: 'min(14px, 3.5cqmin)',
              }}
            />
            Delete
          </button>
        )}

        <button
          {...anchors?.clear}
          type="button"
          onClick={onClear}
          disabled={busy}
          className="inline-flex items-center rounded-lg font-semibold text-slate-600 hover:bg-white/60 disabled:cursor-not-allowed disabled:opacity-50"
          style={{
            gap: 'min(6px, 1.5cqmin)',
            paddingInline: 'min(8px, 2cqmin)',
            paddingBlock: 'min(6px, 1.5cqmin)',
            fontSize: 'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
          }}
          aria-label="Clear selection"
          {...tourAttr('library-shell.bulk-clear')}
        >
          <X
            style={{
              width: 'min(14px, 3.5cqmin)',
              height: 'min(14px, 3.5cqmin)',
            }}
          />
          Clear
        </button>
      </div>
    </div>
  );
};
