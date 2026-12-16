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
  /** Id of a visible label, when there is no ariaLabel. */
  ariaLabelledBy?: string;
  role?: 'tablist' | 'radiogroup';
  /** Stretches to the container with equal-width, taller options. */
  fullWidth?: boolean;
  anchor?: TourAnchorAttrs;
  /** `xxs` is the small uppercase look for dense panels; `sm` is smaller text for narrow panels; `touch` is a 44px tap target. */
  size?: 'default' | 'sm' | 'xxs' | 'touch';
  /** `onDark` for a brand-blue header, `dark` for a slate-800 student theme. */
  tone?: 'light' | 'onDark' | 'dark';
  /** One row that scrolls sideways when the options don't fit. */
  scrollable?: boolean;
  /** DOM id for each tab (tablist only), so its panel can name it. */
  tabId?: (value: T) => string;
  /** DOM id of the panel each tab controls (tablist only). */
  panelId?: (value: T) => string;
  /** Layout only: margins, alignment. */
  className?: string;
}) => React.ReactElement = ({
  value,
  onChange,
  options,
  ariaLabel,
  ariaLabelledBy,
  role = 'tablist',
  fullWidth = false,
  anchor,
  size = 'default',
  tone = 'light',
  scrollable = false,
  tabId,
  panelId,
  className = '',
}) => {
  const itemRole = role === 'radiogroup' ? 'radio' : 'tab';
  const dark = tone === 'onDark';
  const slate = tone === 'dark';
  // With no option selected, the first open one takes keyboard focus.
  const focusValue = options.some((o) => o.value === value)
    ? value
    : options.find((o) => !o.disabled)?.value;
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
        size,
        tone,
      })}
      {...anchor}
      role={role}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      onKeyDown={onKeyDown}
      className={`${fullWidth ? 'grid grid-flow-col auto-cols-fr w-full' : 'inline-flex'} ${
        scrollable ? 'max-w-full overflow-x-auto' : ''
      } p-1 ${dark ? 'bg-white/15' : slate ? 'bg-slate-800' : 'bg-slate-100'} rounded-lg ${className}`}
    >
      {options.map((opt) => {
        const selected = value === opt.value;
        const Icon = opt.icon;
        const small = size === 'xxs';
        return (
          <button
            {...opt.anchor}
            key={opt.value}
            type="button"
            role={itemRole}
            id={itemRole === 'tab' ? tabId?.(opt.value) : undefined}
            aria-controls={
              itemRole === 'tab' ? panelId?.(opt.value) : undefined
            }
            tabIndex={opt.value === focusValue ? 0 : -1}
            aria-selected={itemRole === 'tab' ? selected : undefined}
            aria-checked={itemRole === 'radio' ? selected : undefined}
            aria-disabled={opt.disabled ? true : undefined}
            title={opt.title}
            onClick={() => {
              if (!opt.disabled) onChange(opt.value);
            }}
            className={`${
              small
                ? `${fullWidth ? 'flex items-center justify-center gap-2' : 'inline-flex items-center gap-1.5'} h-7 px-3 text-xxs font-black uppercase tracking-widest`
                : size === 'touch'
                  ? 'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 text-sm [-webkit-tap-highlight-color:transparent]'
                  : size === 'sm'
                    ? `${fullWidth ? 'flex justify-center' : 'inline-flex'} items-center gap-1 h-7 px-2 text-xs whitespace-nowrap`
                    : fullWidth
                      ? 'flex items-center justify-center gap-2 h-9 px-3 text-sm'
                      : `${opt.badge || Icon ? 'inline-flex items-center gap-1.5 ' : ''}h-8 px-3 text-xs`
            } ${scrollable ? 'shrink-0 whitespace-nowrap' : ''} rounded-md ${small ? '' : size === 'touch' ? 'font-bold' : 'font-semibold'} transition-all focus-visible:outline-hidden focus-visible:ring-2 ${
              dark
                ? 'focus-visible:ring-white/70'
                : 'focus-visible:ring-brand-blue-primary/40'
            } ${
              opt.disabled
                ? dark
                  ? 'cursor-not-allowed text-white/40'
                  : 'cursor-not-allowed text-slate-400'
                : selected
                  ? dark
                    ? 'bg-white text-brand-blue-dark shadow-xs'
                    : slate
                      ? 'bg-slate-600 text-white shadow-xs'
                      : 'bg-white text-slate-900 shadow-xs'
                  : dark
                    ? 'text-white/85 hover:bg-white/15'
                    : slate
                      ? 'text-slate-300 hover:text-white'
                      : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            {Icon && <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />}
            {scrollable ? (
              <span className="max-w-[14rem] truncate">{opt.label}</span>
            ) : (
              opt.label
            )}
            {opt.badge}
          </button>
        );
      })}
    </div>
  );
};
