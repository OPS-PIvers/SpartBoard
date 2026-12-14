import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

import type { LucideIcon } from 'lucide-react';
import { Spinner } from '@/components/common/Spinner';

interface ActionButtonProps {
  variant: 'primary' | 'secondary' | 'danger';
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  disabledReason?: string;
  /** Show a spinner in place of the icon while an async operation is in flight. */
  loading?: boolean;
  /** Toggle "on" state — applies a glanceable amber treatment (e.g. for the
   *  live-scoreboard toggle). Overrides the variant colors while active. */
  active?: boolean;
  /** Collapse to icon-only (tooltip shows the label). */
  labelHidden?: boolean;
  anchor?: TourAnchorAttrs;
}

const VARIANT: Record<ActionButtonProps['variant'], string> = {
  primary: 'bg-brand-blue-primary hover:bg-brand-blue-dark text-white',
  secondary:
    'bg-white/70 backdrop-blur-xs hover:bg-brand-blue-lighter/40 text-brand-blue-primary border border-brand-blue-primary/20',
  danger: 'bg-brand-red-primary hover:bg-brand-red-dark text-white',
};

/**
 * Action button matching the library header buttons. Primary/secondary mirror
 * LibraryShell; danger adds the brand-red destructive variant for End-session.
 */
export const ActionButton: React.FC<ActionButtonProps> = ({
  variant,
  label,
  icon: Icon,
  onClick,
  disabled = false,
  disabledReason,
  loading = false,
  active,
  labelHidden = false,
  anchor,
}) => (
  <button
    {...anchor}
    type="button"
    onClick={onClick}
    disabled={disabled || loading}
    title={disabled ? disabledReason : labelHidden ? label : undefined}
    aria-label={label}
    aria-pressed={active}
    className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl font-bold transition-all shadow-xs active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary focus-visible:ring-offset-1 ${
      active
        ? 'bg-amber-100 text-amber-700 ring-2 ring-amber-400 hover:bg-amber-200'
        : VARIANT[variant]
    }`}
    style={{
      paddingInline: labelHidden ? '0' : 'min(14px, 3cqmin)',
      paddingBlock: 'min(8px, 1.8cqmin)',
      fontSize: 'calc(min(14px, 4cqmin) * var(--widget-text-scale, 1))',
      minWidth: labelHidden ? 'min(36px, 10cqmin)' : undefined,
      height: labelHidden ? 'min(36px, 10cqmin)' : undefined,
    }}
  >
    {loading ? (
      <Spinner
        size="ml"
        style={{ width: 'min(16px, 4.5cqmin)', height: 'min(16px, 4.5cqmin)' }}
        className="shrink-0"
      />
    ) : (
      Icon && (
        <Icon
          style={{
            width: 'min(16px, 4.5cqmin)',
            height: 'min(16px, 4.5cqmin)',
          }}
          className="shrink-0"
        />
      )
    )}
    {!labelHidden && <span className="truncate">{label}</span>}
  </button>
);
