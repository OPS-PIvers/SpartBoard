// The "Draft with AI" button: white, outlined, with the wand. `sm` sits in a list toolbar, `md` in an editor footer.
import React from 'react';
import { Wand2 } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

const SIZE_CLASS = {
  sm: 'gap-1 px-2.5 py-1 rounded-lg border-slate-300 hover:bg-slate-100 text-xs font-bold',
  md: 'h-9 gap-2 px-3 rounded-xl border-slate-200 hover:border-brand-blue-light text-xs font-bold uppercase tracking-wider shadow-xs',
} as const;

export const AiActionButton: React.FC<{
  onClick: () => void;
  anchor: TourAnchorAttrs;
  children?: React.ReactNode;
  size?: keyof typeof SIZE_CLASS;
  disabled?: boolean;
  title?: string;
}> = ({
  onClick,
  anchor,
  children = 'Draft with AI',
  size = 'sm',
  disabled,
  title,
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title={title}
    className={`flex shrink-0 items-center border bg-white text-slate-700 transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${SIZE_CLASS[size]}`}
    {...anchor}
  >
    <Wand2
      className={size === 'sm' ? 'h-3.5 w-3.5 text-slate-500' : 'h-4 w-4'}
      aria-hidden
    />
    {children}
  </button>
);
