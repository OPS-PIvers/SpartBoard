// The one quiet text button: "Clear", "+ Add day", "Import from Notes". Bare bold text, no fill or border.
import React from 'react';
import type { LucideIcon } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import type { TEXT_LINK_SIZES, TEXT_LINK_TONES } from '@/config/pieceManifest';

export type TextLinkTone = (typeof TEXT_LINK_TONES)[number];
export type TextLinkSize = (typeof TEXT_LINK_SIZES)[number];

const TONE_CLASS: Record<TextLinkTone, string> = {
  neutral: 'text-slate-600 hover:text-brand-blue-primary',
  brand: 'text-brand-blue-primary hover:text-brand-blue-dark',
  quiet: 'text-slate-500 hover:text-slate-800',
  muted: 'text-slate-400 hover:text-slate-700',
  'danger-hover': 'text-slate-400 hover:text-red-500',
  active: 'text-brand-blue-primary',
};
const SIZE_CLASS: Record<TextLinkSize, string> = {
  xxs: 'text-xxs',
  xs: 'text-xs',
  sm: 'text-sm',
};
const ICON_CLASS: Record<TextLinkSize, string> = {
  xxs: 'h-3 w-3',
  xs: 'h-3.5 w-3.5',
  sm: 'h-4 w-4',
};

export const TextLinkButton: React.FC<
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'className'> & {
    onClick: React.MouseEventHandler<HTMLButtonElement>;
    anchor: TourAnchorAttrs | undefined;
    tone?: TextLinkTone;
    size?: TextLinkSize;
    icon?: LucideIcon;
    /** Underline on hover, for a link that sits inline with other text. */
    underline?: boolean;
    /** Fills its row instead of sitting inline with the text around it. */
    block?: boolean;
    className?: string;
    ref?: React.Ref<HTMLButtonElement>;
  }
> = ({
  onClick,
  anchor,
  tone = 'neutral',
  size = 'xs',
  icon: Icon,
  underline,
  block,
  className = '',
  children,
  ...rest
}) => (
  <button
    {...rest}
    type="button"
    onClick={onClick}
    className={`${block ? 'flex' : 'inline-flex'} items-center gap-1 font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${SIZE_CLASS[size]} ${TONE_CLASS[tone]} ${underline ? 'hover:underline' : ''} ${className}`}
    {...anchor}
  >
    {Icon && <Icon className={ICON_CLASS[size]} aria-hidden />}
    {children}
  </button>
);
