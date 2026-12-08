import React, { ReactNode, createElement } from 'react';
import { LucideIcon } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { pieceMarker } from '@/utils/pieceMarker';

export type SectionLabelSize =
  'inherit' | 'micro' | 'mini' | 'xxs' | 'xs' | 'sm';
export type SectionLabelWeight = 'semibold' | 'bold' | 'black';
export type SectionLabelTracking = 'wide' | 'wider' | 'widest';
export type SectionLabelTone =
  | 'muted'
  | 'strong'
  | 'faint'
  | 'secondary'
  | 'ink'
  | 'inherit'
  | 'onDark'
  | 'onDarkStrong'
  | 'onDarkMid'
  | 'onDarkDim'
  | 'onDarkFaint'
  | 'onDarkSlate'
  | 'onDarkBright'
  | 'onDarkCyan'
  | 'rose'
  | 'white'
  | 'brand'
  | 'brandSoft'
  | 'brandDark'
  | 'gray'
  | 'brandRed'
  | 'success'
  | 'warn'
  | 'danger';
export type SectionLabelSpace = 'none' | 'xs' | 'sm' | 'md' | 'lg' | 'xl';

// Full class strings so Tailwind sees every one.
const SIZE: Record<SectionLabelSize, string> = {
  inherit: '',
  micro: 'text-[10px]',
  mini: 'text-[11px]',
  xxs: 'text-xxs',
  xs: 'text-xs',
  sm: 'text-sm',
};
const WEIGHT: Record<SectionLabelWeight, string> = {
  semibold: 'font-semibold',
  bold: 'font-bold',
  black: 'font-black',
};
const TRACKING: Record<SectionLabelTracking, string> = {
  wide: 'tracking-wide',
  wider: 'tracking-wider',
  widest: 'tracking-widest',
};
const TONE: Record<SectionLabelTone, string> = {
  muted: 'text-slate-500',
  strong: 'text-slate-700',
  faint: 'text-slate-400',
  secondary: 'text-slate-600',
  ink: 'text-slate-800',
  inherit: '',
  onDark: 'text-white/60',
  onDarkStrong: 'text-white/80',
  onDarkMid: 'text-white/70',
  onDarkDim: 'text-white/50',
  onDarkFaint: 'text-white/40',
  onDarkSlate: 'text-slate-300',
  onDarkBright: 'text-slate-200',
  onDarkCyan: 'text-cyan-200',
  rose: 'text-rose-700',
  white: 'text-white',
  brand: 'text-brand-blue-primary',
  brandSoft: 'text-brand-blue-primary/60',
  brandDark: 'text-brand-blue-dark',
  gray: 'text-brand-gray-primary',
  brandRed: 'text-brand-red-primary',
  success: 'text-emerald-700',
  warn: 'text-amber-700',
  danger: 'text-red-600',
};
const SPACE: Record<SectionLabelSpace, string> = {
  none: '',
  xs: 'mb-1',
  sm: 'mb-1.5',
  md: 'mb-2',
  lg: 'mb-3',
  xl: 'mb-4',
};

export interface SectionLabelProps extends Omit<
  React.HTMLAttributes<HTMLElement>,
  'className' | 'children'
> {
  children: ReactNode;
  /** 'label' for a form control, 'span' for a group of controls, 'h3'/'h4' for a section heading. */
  as?:
    | 'label'
    | 'span'
    | 'p'
    | 'div'
    | 'h2'
    | 'h3'
    | 'h4'
    | 'h5'
    | 'dt'
    | 'legend';
  htmlFor?: string;
  id?: string;
  size?: SectionLabelSize;
  weight?: SectionLabelWeight;
  tracking?: SectionLabelTracking;
  tone?: SectionLabelTone;
  icon?: LucideIcon | React.ElementType;
  iconClassName?: string;
  /** Own line with space below (default). `false` keeps it inline with no margin. */
  block?: boolean;
  /** Space below when block. */
  space?: SectionLabelSpace;
  /** Layout only: flex-1, ml-1, shrink-0. Never colour or size. */
  className?: string;
  anchor?: TourAnchorAttrs;
}

/** The small uppercase label above a field, group or section. */
export const SectionLabel: React.FC<SectionLabelProps> = ({
  children,
  as = 'label',
  htmlFor,
  id,
  size = 'xxs',
  weight = 'bold',
  tracking = 'widest',
  tone = 'muted',
  icon: Icon,
  iconClassName,
  block = true,
  space = 'sm',
  className = '',
  anchor,
  ...rest
}) => {
  const marker = pieceMarker(
    'SectionLabel',
    {
      children: typeof children === 'string' ? children : undefined,
      size,
      weight,
      tracking,
      tone,
      space,
    },
    'children'
  );
  const classes = [
    SIZE[size],
    WEIGHT[weight],
    TONE[tone],
    'uppercase',
    TRACKING[tracking],
    block && !Icon ? 'block' : '',
    block ? SPACE[space] : '',
    Icon ? 'flex items-center gap-2' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return createElement(
    as,
    {
      ...rest,
      ...marker,
      ...anchor,
      id,
      className: classes,
      ...(as === 'label' ? { htmlFor } : {}),
    },
    Icon && (
      <Icon
        className={`${size === 'sm' ? 'w-4 h-4' : 'w-3 h-3'} ${iconClassName ?? ''}`.trim()}
      />
    ),
    children
  );
};
