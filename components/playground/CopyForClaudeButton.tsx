import React, { useEffect, useRef, useState } from 'react';
import { Check, ClipboardCopy } from 'lucide-react';
import { IconButton } from '@/components/common/IconButton';
import type { Sketch } from '@/types/sketch';
import { sketchHandoffLine, sketchHandoffText } from '@/utils/sketchHandoff';
import { copyText } from '@/utils/copyText';

type CopyState = 'idle' | 'copied' | 'failed';

interface CopyForClaudeButtonProps {
  /** With its frames and pieces, the copy also lists what was changed on unpacked widgets. */
  sketch: Pick<Sketch, 'id' | 'title'> &
    Partial<Pick<Sketch, 'frames' | 'pieces'>>;
  /** Icon only, for a Sketch list row. */
  compact?: boolean;
  className?: string;
  /** Classes for the text label, such as hiding it on narrow screens. */
  labelClassName?: string;
}

/** D31: copies a line naming the Sketch, plus every change to unpacked widgets, for pasting into a chat with Claude. */
export const CopyForClaudeButton: React.FC<CopyForClaudeButtonProps> = ({
  sketch,
  compact = false,
  className,
  labelClassName,
}) => {
  const [state, setState] = useState<CopyState>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const copy = async (e: React.MouseEvent) => {
    // A list row opens the Sketch on click; copying must not.
    e.stopPropagation();
    const text =
      sketch.frames && sketch.pieces
        ? sketchHandoffText({
            ...sketch,
            frames: sketch.frames,
            pieces: sketch.pieces,
          })
        : sketchHandoffLine(sketch);
    const next: CopyState = (await copyText(text)) ? 'copied' : 'failed';
    setState(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 2000);
  };

  const label =
    state === 'copied'
      ? 'Copied'
      : state === 'failed'
        ? "Couldn't copy. Try again."
        : 'Copy for Claude';
  const icon =
    state === 'copied' ? (
      <Check className="w-4 h-4" aria-hidden />
    ) : (
      <ClipboardCopy className="w-4 h-4" aria-hidden />
    );

  if (compact) {
    return (
      // no-tour-anchor: admin-only Playground tool; no live tour walks there
      <IconButton
        icon={icon}
        label={label}
        title={label}
        size="sm"
        onClick={(e) => void copy(e)}
        className={className}
        aria-live="polite"
      />
    );
  }
  return (
    // no-tour-anchor: admin-only Playground tool; no live tour walks there
    <button
      type="button"
      onClick={(e) => void copy(e)}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-sm font-semibold ${className ?? 'rounded-md border border-slate-300 text-slate-700 hover:bg-slate-50'}`}
      aria-label={label}
      title={label}
      aria-live="polite"
    >
      {icon}
      <span className={labelClassName}>{label}</span>
    </button>
  );
};
