import React, { useContext, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { FolderInput, Trash2, X, type LucideIcon } from 'lucide-react';
import type { LibraryFolder } from '@/types';
import { tourAliasAttr, tourAttr } from '@/config/tourAnchors';
import { FolderPickerPopover } from './FolderPickerPopover';
import { LibraryBulkSlotContext } from './LibraryBulkSlotContext';

export interface BulkAction {
  id: string;
  label: string;
  icon?: LucideIcon;
  onClick: () => void | Promise<void>;
  destructive?: boolean;
  disabled?: boolean;
  anchor?: TourAnchorAttrs;
}

export interface BulkActionBarProps {
  count: number;
  onClear: () => void;
  actions?: BulkAction[];
  folders?: LibraryFolder[];
  onMove?: (folderId: string | null) => void | Promise<void>;
  onDelete?: () => void | Promise<void>;
  busy?: boolean;
  anchors?: {
    bar?: TourAnchorAttrs;
    move?: TourAnchorAttrs;
    delete?: TourAnchorAttrs;
    clear?: TourAnchorAttrs;
  };
}

const sharedAnchor = (
  shared: ReturnType<typeof tourAttr>,
  own: TourAnchorAttrs | undefined
): TourAnchorAttrs =>
  own ? { ...own, ...tourAliasAttr(shared['data-tour'], 'shared') } : shared;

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
  const moveButtonRef = useRef<HTMLButtonElement>(null);
  const slot = useContext(LibraryBulkSlotContext);

  if (count === 0) return null;

  const collapsible = slot ? '@max-[660px]:hidden' : undefined;

  const bar = (
    <div
      {...anchors?.bar}
      role="region"
      aria-label="Bulk actions"
      className="flex flex-wrap items-center rounded-2xl border border-brand-blue-primary/30 bg-brand-blue-lighter/30 shadow-xs backdrop-blur-xs"
      style={{
        gap: 'min(8px, 2cqmin)',
        paddingInline: 'min(12px, 3cqmin)',
        paddingBlock: slot ? 'min(6px, 1.5cqmin)' : 'min(8px, 2cqmin)',
        ...(slot ? {} : { marginBottom: 'min(12px, 3cqmin)' }),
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
          const disabled = Boolean(busy) || Boolean(action.disabled);
          return (
            <button
              key={action.id}
              type="button"
              onClick={() => {
                if (!disabled) void action.onClick();
              }}
              disabled={disabled}
              aria-label={action.label}
              title={action.label}
              {...(action.anchor ?? tourAttr('library-shell.bulk-action'))}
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
              <span className={Icon ? collapsible : undefined}>
                {action.label}
              </span>
            </button>
          );
        })}

        {/* Legacy folders + onMove API. */}
        {folders && onMove && (
          <div className="relative">
            <button
              {...sharedAnchor(
                tourAttr('library-shell.bulk-move'),
                anchors?.move
              )}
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
              aria-label="Move"
              title="Move"
              aria-expanded={showFolderPicker}
            >
              <FolderInput
                style={{
                  width: 'min(14px, 3.5cqmin)',
                  height: 'min(14px, 3.5cqmin)',
                }}
              />
              <span className={collapsible}>Move</span>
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
            {...sharedAnchor(
              tourAttr('library-shell.bulk-delete'),
              anchors?.delete
            )}
            type="button"
            onClick={async () => {
              if (!busy) await onDelete();
            }}
            disabled={busy}
            aria-label="Delete"
            title="Delete"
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
            <span className={collapsible}>Delete</span>
          </button>
        )}

        <button
          {...sharedAnchor(
            tourAttr('library-shell.bulk-clear'),
            anchors?.clear
          )}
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
          title="Clear selection"
        >
          <X
            style={{
              width: 'min(14px, 3.5cqmin)',
              height: 'min(14px, 3.5cqmin)',
            }}
          />
          <span className={collapsible}>Clear</span>
        </button>
      </div>
    </div>
  );

  return slot ? createPortal(bar, slot) : bar;
};
