// Copy image: puts one Piece or Frame on the clipboard as a PNG for Canva or Slides.
import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import {
  copyElementImage,
  type CopyImageOptions,
} from '@/utils/copyElementImage';

type CopyState = 'idle' | 'copying' | 'copied' | 'failed';

interface Props {
  getElement: () => HTMLElement | null;
  options?: CopyImageOptions;
  /** Icon only, beside a gallery tile's name. */
  compact?: boolean;
  className?: string;
  anchor?: Record<string, string>;
  /** Replaces the copy glyph, e.g. where a Duplicate button sits beside it. */
  icon?: React.ComponentType<{ className?: string }>;
}

const LABEL: Record<CopyState, string> = {
  idle: 'Copy image',
  copying: 'Copying',
  copied: 'Copied',
  failed: "Couldn't copy. Try again.",
};

export const CopyImageButton: React.FC<Props> = ({
  getElement,
  options,
  compact = false,
  className,
  anchor,
  icon: Glyph = Copy,
}) => {
  const [state, setState] = useState<CopyState>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const copy = async (e: React.SyntheticEvent) => {
    // On a gallery tile a click adds the piece; copying must not.
    e.stopPropagation();
    e.preventDefault();
    const el = getElement();
    if (!el || state === 'copying') return;
    setState('copying');
    const next: CopyState = (await copyElementImage(el, options))
      ? 'copied'
      : 'failed';
    setState(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 2000);
  };

  const label = LABEL[state];
  const icon =
    state === 'copied' ? (
      <Check className="h-4 w-4" aria-hidden />
    ) : (
      <Glyph className="h-4 w-4" aria-hidden />
    );
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <button
      {...anchor}
      type="button"
      draggable={false}
      onClick={(e) => void copy(e)}
      onPointerDown={stop}
      onKeyDown={stop}
      onDragStart={(e) => e.preventDefault()}
      aria-label={label}
      title={label}
      aria-live="polite"
      aria-busy={state === 'copying' || undefined}
      className={
        compact
          ? `touch-target-expand relative inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-brand-blue-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary ${className ?? ''}`
          : `inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 ${className ?? ''}`
      }
    >
      {icon}
      {!compact && <span>{label}</span>}
    </button>
  );
};
