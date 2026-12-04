import React, { useEffect, useRef, useState } from 'react';
import { Check, ClipboardCopy } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import type { Sketch } from '@/types/sketch';
import { sketchHandoffLine } from '@/utils/sketchHandoff';

type CopyState = 'idle' | 'copied' | 'failed';

interface CopyForClaudeButtonProps {
  sketch: Pick<Sketch, 'id' | 'title'>;
  /** Icon only, for a Sketch list row. */
  compact?: boolean;
  className?: string;
}

/** D31: copies one line naming the Sketch for pasting into a chat with Claude. */
export const CopyForClaudeButton: React.FC<CopyForClaudeButtonProps> = ({
  sketch,
  compact = false,
  className,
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
    let next: CopyState = 'copied';
    try {
      await navigator.clipboard.writeText(sketchHandoffLine(sketch));
    } catch {
      next = 'failed';
    }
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
    <Button
      variant="ghost"
      size="sm"
      icon={icon}
      onClick={(e) => void copy(e)}
      className={className}
      aria-live="polite"
    >
      {label}
    </Button>
  );
};
