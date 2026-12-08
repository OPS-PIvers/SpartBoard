// The app's shared ways to add a file: choose from the computer, choose from Drive, paste a link, paste or drop an image.
import { Button } from '@/components/common/Button';
import React, { useRef, useState } from 'react';
import { CloudDownload, Link2, Loader2, Monitor } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export const fileAddButtonClass =
  'inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-brand-blue-primary hover:text-brand-blue-primary disabled:opacity-40';

const fileAddInputClass =
  'w-full bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 focus:border-brand-blue-primary px-3 py-2 text-sm';

/** Hidden file input plus "Choose file" and "Choose from Drive" buttons. */
export const FileSourceButtons: React.FC<{
  onFiles: (files: File[]) => void;
  onDrive: () => void;
  busy: boolean;
  accept: string;
  multiple?: boolean;
  compact?: boolean;
  anchors?: { file?: TourAnchorAttrs; drive?: TourAnchorAttrs };
  inputTestId?: string;
}> = ({
  onFiles,
  onDrive,
  busy,
  accept,
  multiple = true,
  compact = false,
  anchors,
  inputTestId,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <>
      {/* no-tour-anchor: hidden file input; the add-file button opens it */}
      <input
        ref={inputRef}
        type="file"
        multiple={multiple}
        accept={accept}
        className="hidden"
        data-testid={inputTestId}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
      <Button
        {...anchors?.file}
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        variant="outline"
        textCase="sentence"
        size="sm"
      >
        <Monitor className="h-3.5 w-3.5" aria-hidden />
        Choose file
      </Button>
      <Button
        {...anchors?.drive}
        type="button"
        onClick={onDrive}
        disabled={busy}
        variant="outline"
        textCase="sentence"
        size="sm"
      >
        <CloudDownload className="h-3.5 w-3.5" aria-hidden />
        {compact ? 'Drive' : 'Choose from Drive'}
      </Button>
    </>
  );
};

/** "Paste a link" field with its Add button; `onAdd` resolving false keeps the link. */
export const UrlAddRow: React.FC<{
  onAdd: (url: string) => Promise<unknown>;
  busy: boolean;
  anchors?: { input?: TourAnchorAttrs; add?: TourAnchorAttrs };
  autoFocus?: boolean;
  placeholder?: string;
  addLabel?: string;
  /** Labels the field when no visible label names it. */
  ariaLabel?: string;
}> = ({
  onAdd,
  busy,
  anchors,
  autoFocus = false,
  placeholder = 'Paste a link',
  addLabel = 'Add',
  ariaLabel,
}) => {
  const [url, setUrl] = useState('');
  const submit = async () => {
    if (!url.trim()) return;
    // false means nothing was added, so the link stays to fix or retry.
    if ((await onAdd(url)) !== false) setUrl('');
  };
  return (
    <div className="flex gap-2">
      <input
        {...anchors?.input}
        type="url"
        autoFocus={autoFocus}
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void submit();
          }
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={fileAddInputClass}
        disabled={busy}
      />
      <Button
        {...anchors?.add}
        type="button"
        onClick={() => void submit()}
        disabled={busy || !url.trim()}
        textCase="sentence"
        size="sm"
        className="shrink-0"
      >
        {busy ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <Link2 className="w-3.5 h-3.5" />
        )}
        {addLabel}
      </Button>
    </div>
  );
};
