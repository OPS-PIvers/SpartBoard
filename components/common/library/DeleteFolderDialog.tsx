import { Button } from '@/components/common/Button';
import React, { useId, useState } from 'react';
import { Folder, Lock } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { ModalHeader } from '@/components/common/ModalHeader';
import type { LibraryFolder } from '@/types';
import { tourAttr, type TourAnchorAttrs } from '@/config/tourAnchors';
import { BusyLabel } from '@/components/common/BusyLabel';

export type DeleteFolderChoice = 'keep' | 'delete-everything';

export interface LibraryItemNoun {
  one: string;
  many: string;
}

export interface DeleteFolderDialogProps {
  folder: LibraryFolder;
  parentName: string;
  subfolderCount: number;
  itemCount: number;
  noun: LibraryItemNoun;
  blockedCount?: number;
  blockedReason?: string;
  notes?: (choice: DeleteFolderChoice) => React.ReactNode[];
  canDeleteItems?: boolean;
  onCancel: () => void;
  onConfirm: (choice: DeleteFolderChoice) => Promise<void>;
}

const countOf = (n: number, noun: LibraryItemNoun): string =>
  `${n} ${n === 1 ? noun.one : noun.many}`;

const FOLDER_NOUN: LibraryItemNoun = { one: 'folder', many: 'folders' };

const joinCounts = (parts: string[], sep: string): string =>
  parts.filter(Boolean).join(sep);

export const DeleteFolderDialog: React.FC<DeleteFolderDialogProps> = ({
  folder,
  parentName,
  subfolderCount,
  itemCount,
  noun,
  blockedCount = 0,
  blockedReason,
  notes,
  canDeleteItems = true,
  onCancel,
  onConfirm,
}) => {
  const titleId = useId();
  const [choice, setChoice] = useState<DeleteFolderChoice>('keep');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const subfolders =
    subfolderCount > 0 ? countOf(subfolderCount, FOLDER_NOUN) : '';
  const items = itemCount > 0 ? countOf(itemCount, noun) : '';
  const deletableCount = Math.max(0, itemCount - blockedCount);
  const deleting = choice === 'delete-everything';

  const confirm = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm(choice);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  const option = (
    value: DeleteFolderChoice,
    title: string,
    detail: React.ReactNode,
    anchor: TourAnchorAttrs
  ): React.ReactNode => {
    const selected = choice === value;
    const danger = value === 'delete-everything';
    return (
      <label
        {...anchor}
        className={`flex items-start gap-2.5 rounded-xl border-2 px-3 py-2.5 text-sm cursor-pointer transition-colors ${
          selected
            ? danger
              ? 'border-brand-red-primary bg-brand-red-lighter/40'
              : 'border-brand-blue-primary bg-brand-blue-lighter'
            : 'border-slate-200 hover:border-slate-300'
        }`}
      >
        <input
          type="radio"
          name={`${titleId}-choice`}
          value={value}
          checked={selected}
          onChange={() => setChoice(value)}
          disabled={busy}
          className={`mt-0.5 shrink-0 ${danger ? 'accent-brand-red-primary' : 'accent-brand-blue-primary'}`}
        />
        <span>
          <span className="block font-semibold text-slate-800">{title}</span>
          <span className="block text-xs text-slate-500 mt-0.5">{detail}</span>
        </span>
      </label>
    );
  };

  const header = (
    <ModalHeader
      leading={
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15">
          <Folder className="h-5 w-5" aria-hidden="true" />
        </div>
      }
      titleId={titleId}
      title={`Delete “${folder.name}”?`}
      subtitle={`${joinCounts([subfolders, items], ' · ')} inside`}
      onClose={onCancel}
      closeAttrs={tourAttr('library-shell.folder-dialog-close')}
    />
  );

  const footer = (
    <div className="flex justify-end gap-2">
      <Button
        type="button"
        onClick={onCancel}
        disabled={busy}
        {...tourAttr('library-shell.folder-dialog-cancel')}
        variant="outline"
        textCase="sentence"
        shape="xl"
      >
        Cancel
      </Button>
      <button
        type="button"
        onClick={() => void confirm()}
        disabled={busy}
        {...tourAttr('library-shell.folder-dialog-confirm')}
        className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-semibold text-white disabled:opacity-60 ${
          deleting
            ? 'bg-brand-red-primary hover:bg-brand-red-dark'
            : 'bg-brand-blue-primary hover:bg-brand-blue-dark'
        }`}
      >
        <BusyLabel busy={busy}>
          {deleting && deletableCount > 0
            ? `Delete ${countOf(deletableCount, noun)}`
            : 'Delete folder'}
        </BusyLabel>
      </button>
    </div>
  );

  return (
    <Modal
      isOpen
      onClose={busy ? () => undefined : onCancel}
      maxWidth="max-w-md"
      customHeader={header}
      ariaLabelledby={titleId}
      contentClassName="px-5 pt-3 pb-1 space-y-2"
      footer={footer}
      footerClassName="px-5 pb-5 pt-3"
      captureEscape
    >
      <p className="text-sm text-slate-600 pb-1">
        What should happen to what’s inside?
      </p>
      <div role="radiogroup" aria-labelledby={titleId} className="space-y-2">
        {option(
          'keep',
          'Keep everything',
          <>
            Move the {joinCounts([subfolders, items], ' and ')} to{' '}
            <b className="font-semibold">{parentName}</b>. Only the folder goes
            away.
          </>,
          tourAttr('library-shell.folder-dialog-move-contents')
        )}
        {canDeleteItems &&
          option(
            'delete-everything',
            'Delete the folder and everything in it',
            `Deletes ${joinCounts(
              [
                countOf(subfolderCount + 1, FOLDER_NOUN),
                deletableCount > 0 ? countOf(deletableCount, noun) : '',
              ],
              ' and '
            )}. You can’t undo this.`,
            tourAttr('library-shell.folder-dialog-delete-all')
          )}
      </div>
      {deleting && blockedCount > 0 && blockedReason && (
        <p className="flex gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <Lock
            className="w-3.5 h-3.5 shrink-0 mt-px text-amber-700"
            aria-hidden="true"
          />
          <span>
            {blockedReason}, so {blockedCount === 1 ? 'it' : 'they'}’ll be kept
            and moved to <b className="font-semibold">{parentName}</b>.
          </span>
        </p>
      )}
      {(notes?.(choice) ?? []).map((note, i) => (
        <p
          key={i}
          className="flex gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600"
        >
          {note}
        </p>
      ))}
      {error && (
        <p role="alert" className="text-xs text-brand-red-primary">
          {error}
        </p>
      )}
    </Modal>
  );
};
