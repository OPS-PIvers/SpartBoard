// The AI action button with the wand, on Button: `xs` in list toolbars, `md` in editor footers, `solid` submits.
import React from 'react';
import { Loader2, Wand2 } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';

export const AiActionButton: React.FC<{
  onClick: () => void;
  anchor: TourAnchorAttrs;
  children?: React.ReactNode;
  size?: 'xs' | 'sm' | 'md';
  variant?: 'outline' | 'solid';
  busy?: boolean;
  disabled?: boolean;
  title?: string;
}> = ({
  onClick,
  anchor,
  children = 'Draft with AI',
  size = 'xs',
  variant = 'outline',
  busy = false,
  disabled,
  title,
}) => {
  const iconClass = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';
  return (
    <Button
      type="button"
      variant={variant === 'solid' ? 'primary' : 'outline'}
      textCase="sentence"
      size={size}
      shape={size === 'md' ? 'xl' : 'default'}
      className="shrink-0"
      onClick={onClick}
      disabled={(disabled ?? false) || busy}
      aria-busy={busy || undefined}
      title={title}
      icon={
        busy ? (
          <Loader2 className={`${iconClass} animate-spin`} aria-hidden />
        ) : (
          <Wand2 className={iconClass} aria-hidden />
        )
      }
      {...anchor}
    >
      {children}
    </Button>
  );
};
