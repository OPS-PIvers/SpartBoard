import React, { useState, useCallback, useEffect, useRef } from 'react';
import { FileText, X, HardDrive, AlertCircle } from 'lucide-react';
import { useGooglePicker, PickedFile } from '@/hooks/useGooglePicker';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

import { clipText } from '@/utils/clipText';
import { Spinner } from '@/components/common/Spinner';

const FILE_TEXT_LIMIT = 30_000;

interface DriveFileAttachmentProps {
  /** Called with extracted text content (or null when file is removed). */
  onFileContent: (content: string | null, fileName: string | null) => void;
  /** Disable the attachment button (e.g. while generating). */
  disabled?: boolean;
  /** Notified when extraction starts/stops so callers can gate Generate. */
  onExtractingChange?: (extracting: boolean) => void;
  className?: string;
  /** Button label. Defaults to "Attach file from Drive". */
  label?: string;
  /**
   * Color palette. `'light'` (default) is slate-on-white for light
   * containers; `'dark'` is slate-on-transparent for dark overlays.
   */
  variant?: 'light' | 'dark';
  anchor?: TourAnchorAttrs;
  removeAnchor?: TourAnchorAttrs;
}

/**
 * Reusable component that lets users pick a file from Google Drive
 * and extracts its text content for use as AI context.
 *
 * No file data is stored in Firestore — text is extracted client-side
 * and passed to the parent via callback.
 */
export const DriveFileAttachment: React.FC<DriveFileAttachmentProps> = ({
  onFileContent,
  disabled = false,
  onExtractingChange,
  className = '',
  label = 'Attach file from Drive',
  variant = 'light',
  anchor,
  removeAnchor,
}) => {
  const { openPicker, isConnected } = useGooglePicker();
  const { getDriveFileTextContent } = useGoogleDrive();
  const [selectedFile, setSelectedFile] = useState<PickedFile | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasFileRef = useRef(false);
  const onFileContentRef = useRef(onFileContent);

  const hasFile = selectedFile !== null && !isExtracting;

  // Track whether a file is currently attached so the cleanup effect
  // can clear parent state on unmount if the overlay closes while a
  // file is still selected. Ref assignments belong in the render body —
  // no extra render pass needed.
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in unmount cleanup
  hasFileRef.current = hasFile;
  // Keep callback ref fresh to avoid stale closure in cleanup.
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in unmount cleanup
  onFileContentRef.current = onFileContent;

  useEffect(() => {
    return () => {
      if (hasFileRef.current) {
        onFileContentRef.current(null, null);
      }
    };
  }, []);

  const handlePick = useCallback(
    async (e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      if (disabled || isExtracting) return;
      setError(null);

      try {
        const file = await openPicker({ mode: 'docs' });
        if (!file) return; // User cancelled

        setSelectedFile(file);
        setIsExtracting(true);
        onExtractingChange?.(true);

        const text = await getDriveFileTextContent(file.id);
        if (!text) {
          setError(
            'Could not extract text from this file. Try a Google Doc, Sheet, Slides, or text file.'
          );
          setSelectedFile(null);
          onFileContent(null, null);
          return;
        }

        const trimmed = clipText(text, FILE_TEXT_LIMIT);
        onFileContent(trimmed, file.name);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to read file';
        setError(message);
        setSelectedFile(null);
        onFileContent(null, null);
      } finally {
        setIsExtracting(false);
        onExtractingChange?.(false);
      }
    },
    [
      disabled,
      isExtracting,
      openPicker,
      getDriveFileTextContent,
      onFileContent,
      onExtractingChange,
    ]
  );

  const handleRemove = useCallback(() => {
    setSelectedFile(null);
    setError(null);
    onFileContent(null, null);
  }, [onFileContent]);

  if (!isConnected) {
    return null; // Don't show anything if Drive is not connected
  }

  const isDark = variant === 'dark';

  const pillClasses = isDark
    ? 'flex items-center gap-2 px-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs'
    : 'flex items-center gap-2 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs';

  const iconClasses = isDark
    ? 'w-3.5 h-3.5 text-slate-300 shrink-0'
    : 'w-3.5 h-3.5 text-slate-400 shrink-0';

  const fileNameClasses = isDark
    ? 'text-slate-200 font-medium truncate flex-1'
    : 'text-slate-700 font-medium truncate flex-1';

  const removeButtonClasses = isDark
    ? 'p-0.5 hover:bg-white/10 rounded-sm text-slate-400 hover:text-slate-200 transition-colors'
    : 'p-0.5 hover:bg-slate-100 rounded-sm text-slate-400 hover:text-slate-600 transition-colors';

  const extractingPillClasses = isDark
    ? 'flex items-center gap-2 px-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs text-slate-300'
    : 'flex items-center gap-2 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-500';

  const pickButtonClasses = isDark
    ? 'flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-200 hover:text-white bg-white/5 hover:bg-white/10 border border-dashed border-white/10 hover:border-white/20 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
    : 'self-start flex items-center gap-1.5 py-1 text-xs font-bold text-slate-600 hover:text-brand-blue-primary transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {selectedFile && !isExtracting ? (
        <div className={pillClasses}>
          <FileText className={iconClasses} />
          <span className={fileNameClasses}>{selectedFile.name}</span>
          <button
            type="button"
            onClick={handleRemove}
            disabled={disabled}
            className={removeButtonClasses}
            aria-label="Remove attached file"
            {...removeAnchor}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : isExtracting ? (
        <div className={extractingPillClasses}>
          <Spinner size="xs" className="shrink-0" />
          <span className="font-medium truncate">
            Reading {selectedFile?.name}...
          </span>
        </div>
      ) : (
        <button
          type="button"
          onClick={handlePick}
          disabled={disabled}
          className={pickButtonClasses}
          {...anchor}
        >
          <HardDrive className="w-3.5 h-3.5" />
          {label}
        </button>
      )}
      {error && (
        <div className="flex items-center gap-1.5 text-xs text-red-400 animate-in slide-in-from-top-1">
          <AlertCircle className="w-3 h-3 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
};
