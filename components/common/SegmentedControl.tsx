import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { handleRadioGroupKeyDown } from './radioGroupKeyNav';
import { pieceMarker } from '@/utils/pieceMarker';

/**
 * Shared segmented (pill) control. A row of mutually-exclusive options
 * rendered as a tablist, with the active option raised on a white surface.
 *
 * Promoted verbatim from `components/admin/Organization/components/primitives.tsx`
 * to `components/common/` so widget settings panels and admin config panels can
 * share a single accessible implementation instead of hand-rolling the
 * `flex bg-slate-100 p-1 rounded-*` pattern per file.
 *
 * Implements the tablist keyboard pattern (select-follows-focus, roving
 * tabIndex) — see `sessionViews/SegmentedTabs.tsx` for the reference
 * implementation this mirrors. Role/tabpanel wiring is a separate, unfinished
 * concern (no consumer here actually navigates into a panel).
 *
 * `role="radiogroup"` renders the same pill as radio buttons for a setting
 * that switches nothing into view; arrow keys still move the selection.
 */
export const SegmentedControl: <T extends string>(props: {
  value: T;
  onChange: (v: T) => void;
  options: {
    value: T;
    label: string;
    badge?: React.ReactNode;
    icon?: React.ElementType;
    anchor?: TourAnchorAttrs;
    /** Shown but not selectable; `title` says why on hover. */
    disabled?: boolean;
    title?: string;
  }[];
  ariaLabel?: string;
  role?: 'tablist' | 'radiogroup';
  /** Stretches to the container with equal-width, taller options. */
  fullWidth?: boolean;
  anchor?: TourAnchorAttrs;
}) => React.ReactElement = ({
  value,
  onChange,
  options,
  ariaLabel,
  role = 'tablist',
  fullWidth = false,
  anchor,
}) => {
  const itemRole = role === 'radiogroup' ? 'radio' : 'tab';
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) =>
    handleRadioGroupKeyDown(e, options, (opt) => {
      if (!opt.disabled) onChange(opt.value);
    });

  return (
    <div
      {...pieceMarker('SegmentedControl', {
        value: options.find((o) => o.value === value)?.label ?? value,
        options: options.map((o) => o.label).join('\n'),
        fullWidth,
      })}
      {...anchor}
      role={role}
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={`${fullWidth ? 'grid grid-flow-col auto-cols-fr w-full' : 'inline-flex'} p-1 bg-slate-100 rounded-lg`}
    >
      {options.map((opt) => {
        const selected = value === opt.value;
        const Icon = opt.icon;
        return (
          <button
            {...opt.anchor}
            key={opt.value}
            type="button"
            role={itemRole}
            tabIndex={selected ? 0 : -1}
            aria-selected={itemRole === 'tab' ? selected : undefined}
            aria-checked={itemRole === 'radio' ? selected : undefined}
            aria-disabled={opt.disabled ? true : undefined}
            title={opt.title}
            onClick={() => {
              if (!opt.disabled) onChange(opt.value);
            }}
            className={`${fullWidth ? 'flex items-center justify-center gap-2 h-9 px-3 text-sm' : `${opt.badge || Icon ? 'inline-flex items-center gap-1.5 ' : ''}h-8 px-3 text-xs`} rounded-md font-semibold transition-all ${
              opt.disabled
                ? 'cursor-not-allowed text-slate-400'
                : selected
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            {Icon && <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />}
            {opt.label}
            {opt.badge}
          </button>
        );
      })}
    </div>
  );
};
