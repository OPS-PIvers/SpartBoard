import React from 'react';
import type { LucideIcon } from 'lucide-react';

export type BadgeTone = 'success' | 'warn' | 'info' | 'neutral' | 'danger';

const TONE: Record<
  BadgeTone,
  { bg: string; fg: string; dot: string; solid: string }
> = {
  success: {
    bg: 'bg-emerald-100',
    fg: 'text-emerald-700',
    dot: 'bg-emerald-500',
    solid: 'bg-emerald-600 text-white',
  },
  warn: {
    bg: 'bg-amber-100',
    fg: 'text-amber-700',
    dot: 'bg-amber-500',
    solid: 'bg-amber-600 text-white',
  },
  info: {
    bg: 'bg-blue-100',
    fg: 'text-blue-700',
    dot: 'bg-blue-500',
    solid: 'bg-blue-600 text-white',
  },
  neutral: {
    bg: 'bg-slate-200',
    fg: 'text-slate-700',
    dot: 'bg-slate-400',
    solid: 'bg-slate-600 text-white',
  },
  danger: {
    bg: 'bg-red-100',
    fg: 'text-red-700',
    dot: 'bg-red-500',
    solid: 'bg-red-500 text-white',
  },
};

export interface StatusBadgeProps {
  tone: BadgeTone;
  children: React.ReactNode;
  /** Text size: 10px or 12px. */
  size?: 'xxs' | 'xs';
  /** Rounded pill, or a squarer tag for a type label. */
  shape?: 'pill' | 'tag';
  /** Capital letters with wide tracking. Off gives sentence case. */
  uppercase?: boolean;
  icon?: LucideIcon;
  /** Leading status dot (success dots pulse). */
  dot?: boolean;
  /** Filled colour, for a count that needs attention. */
  solid?: boolean;
  /** Round number badge with tabular digits. */
  count?: boolean;
  /** Reserve a fixed min-width so badges align in a column. */
  fixedWidth?: boolean;
  /** Size from the widget container instead of fixed pixels. */
  scaled?: boolean;
  /** Layout only: margin, position, flex. Never colour or size. */
  className?: string;
  title?: string;
  role?: string;
  'aria-hidden'?: boolean;
  'data-testid'?: string;
}

const SIZE = { xxs: 'text-xxs', xs: 'text-xs' } as const;

/** Tone-based status badge: pill or tag, fixed size or container scaled. */
export const StatusBadge: React.FC<StatusBadgeProps> = ({
  tone,
  children,
  size = 'xxs',
  shape = 'pill',
  uppercase = true,
  icon: Icon,
  dot = false,
  solid = false,
  count = false,
  fixedWidth = false,
  scaled = false,
  className = '',
  title,
  role,
  'aria-hidden': ariaHidden,
  'data-testid': testId = 'status-badge',
}) => {
  const t = TONE[tone];
  const color = solid ? t.solid : `${t.bg} ${t.fg}`;
  const base = `inline-flex items-center justify-center font-bold shrink-0 ${color}`;
  const round = shape === 'tag' && !count ? 'rounded-sm' : 'rounded-full';
  const caps = uppercase && !count ? 'uppercase tracking-wide' : '';
  const digits = count ? 'tabular-nums leading-none' : '';

  if (scaled) {
    return (
      <span
        data-testid={testId}
        aria-hidden={ariaHidden}
        title={title}
        role={role}
        className={`${base} ${round} ${caps} ${digits} ${className}`}
        style={{
          gap: 'min(4px, 1cqmin)',
          minWidth: fixedWidth ? 'min(60px, 14cqmin)' : undefined,
          paddingInline: 'min(8px, 2cqmin)',
          paddingBlock: 'min(2px, 0.6cqmin)',
          fontSize: 'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {dot && (
          <span
            className={`rounded-full ${t.dot} ${tone === 'success' ? 'animate-pulse motion-reduce:animate-none' : ''}`}
            style={{
              width: 'min(6px, 1.8cqmin)',
              height: 'min(6px, 1.8cqmin)',
            }}
          />
        )}
        {Icon && (
          <Icon
            style={{ width: 'min(12px, 4cqmin)', height: 'min(12px, 4cqmin)' }}
          />
        )}
        {children}
      </span>
    );
  }

  const pad = count
    ? 'h-4 min-w-4 px-1'
    : size === 'xs'
      ? 'gap-1 px-2 py-0.5'
      : 'gap-1 px-1.5 py-0.5';
  return (
    <span
      data-testid={testId}
      aria-hidden={ariaHidden}
      title={title}
      role={role}
      className={`${base} ${round} ${caps} ${digits} ${SIZE[size]} ${pad} ${fixedWidth ? 'min-w-15' : ''} ${className}`}
    >
      {dot && (
        <span
          className={`h-1.5 w-1.5 rounded-full ${t.dot} ${tone === 'success' ? 'animate-pulse motion-reduce:animate-none' : ''}`}
        />
      )}
      {Icon && <Icon className="h-3 w-3" aria-hidden />}
      {children}
    </span>
  );
};
