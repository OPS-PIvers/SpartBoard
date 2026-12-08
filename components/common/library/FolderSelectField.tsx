/**
 * FolderSelectField — labeled folder chooser for editor modals.
 *
 * Presents the current folder as an inline button. Clicking opens a
 * `FolderPickerPopover` (dialog variant) so the teacher can reassign the
 * item while editing — no need to save, close, open the kebab, and move.
 *
 * Controlled: caller owns the `value` and handles `onChange`. Pairs with
 * `useFolders()` on the manager side to persist.
 */

import React, { useMemo, useRef, useState } from 'react';
import { Folder as FolderIcon, Inbox, ChevronDown } from 'lucide-react';
import type { LibraryFolder } from '@/types';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { FolderPickerPopover } from './FolderPickerPopover';
import { SectionLabel } from '@/components/common/SectionLabel';

export interface FolderSelectFieldProps {
  /** All folders for this (user, widget) pair. */
  folders: LibraryFolder[];
  /** Currently-selected folder id (`null` = root / unfoldered). */
  value: string | null;
  onChange: (folderId: string | null) => void;
  /** Field label, e.g. "Folder". Defaults to "Folder". */
  label?: string;
  /** Disables the field and tooltips with `disabledReason`. */
  disabled?: boolean;
  disabledReason?: string;
  /** `header` drops the visible label for a compact button in an editor header. */
  variant?: 'field' | 'header';
  anchor?: TourAnchorAttrs;
}

export const FolderSelectField: React.FC<FolderSelectFieldProps> = ({
  folders,
  value,
  onChange,
  label = 'Folder',
  disabled = false,
  disabledReason,
  variant = 'field',
  anchor,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const currentFolder = useMemo(
    () =>
      value == null ? null : (folders.find((f) => f.id === value) ?? null),
    [folders, value]
  );

  const displayName =
    value == null
      ? 'No folder'
      : currentFolder
        ? currentFolder.name
        : 'Folder not found';

  const isHeader = variant === 'header';

  return (
    <div className={isHeader ? 'min-w-0' : 'flex flex-col gap-1.5'}>
      {!isHeader && (
        <SectionLabel size="xs" block={false}>
          {label}
        </SectionLabel>
      )}
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={() => setPickerOpen(true)}
        title={disabled ? disabledReason : isHeader ? label : undefined}
        aria-label={isHeader ? `${label}: ${displayName}` : undefined}
        aria-haspopup="dialog"
        aria-expanded={pickerOpen}
        {...anchor}
        className={`inline-flex items-center gap-2 border border-slate-300 bg-white text-left text-sm font-medium text-slate-700 transition-colors hover:border-brand-blue-primary/40 hover:bg-brand-blue-lighter/10 disabled:cursor-not-allowed disabled:opacity-60 ${
          isHeader
            ? 'w-full max-w-[16rem] rounded-lg px-2.5 py-1.5'
            : 'rounded-xl px-3 py-2'
        }`}
      >
        {value == null ? (
          <Inbox className="h-4 w-4 shrink-0 text-slate-400" />
        ) : (
          <FolderIcon className="h-4 w-4 shrink-0 text-slate-400" />
        )}
        <span className="flex-1 truncate">{displayName}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
      </button>

      {pickerOpen && (
        <FolderPickerPopover
          variant="popover"
          anchorRef={buttonRef}
          folders={folders}
          selectedFolderId={value}
          onSelect={onChange}
          onClose={() => setPickerOpen(false)}
          title={`Select ${label.toLowerCase()}`}
        />
      )}
    </div>
  );
};
