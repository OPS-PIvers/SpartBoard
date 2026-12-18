import React, { useEffect, useRef } from 'react';
import { isImeComposing } from '@/utils/imeComposing';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

interface FolderNameInputProps {
  initial: string;
  placeholder?: string;
  onCommit: (name: string) => void;
  onCancel: () => void;
  anchor?: TourAnchorAttrs;
  className?: string;
}

const DEFAULT_CLASS =
  'flex-1 min-w-0 bg-white border border-brand-blue-primary/40 rounded-sm px-1.5 py-0.5 text-sm text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40';

export const FolderNameInput: React.FC<FolderNameInputProps> = ({
  initial,
  placeholder,
  onCommit,
  onCancel,
  anchor,
  className = DEFAULT_CLASS,
}) => {
  const ref = useRef<HTMLInputElement>(null);
  const isCancellingRef = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const settle = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed && trimmed !== initial) onCommit(trimmed);
    else onCancel();
  };

  return (
    <input
      ref={ref}
      {...anchor}
      type="text"
      defaultValue={initial}
      placeholder={placeholder}
      onBlur={(e) => {
        if (!e.currentTarget?.isConnected) return;
        if (isCancellingRef.current) {
          isCancellingRef.current = false;
          return;
        }
        settle(e.currentTarget.value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          if (isImeComposing(e)) return e.stopPropagation();
          e.preventDefault();
          isCancellingRef.current = true;
          settle(e.currentTarget.value);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          isCancellingRef.current = true;
          onCancel();
        }
        e.stopPropagation();
      }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className={className}
    />
  );
};
