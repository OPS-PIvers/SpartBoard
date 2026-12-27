import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { handleRadioGroupKeyDown } from './radioGroupKeyNav';
import { pieceMarker } from '@/utils/pieceMarker';

export interface SegmentedControlOption<T extends string> {
  value: T;
  label: string;
  badge?: React.ReactNode;
  icon?: React.ElementType;
  anchor?: TourAnchorAttrs;
  disabled?: boolean;
  title?: string;
}

export const SegmentedControl: <T extends string>(props: {
  value: T;
  onChange: (v: T) => void;
  options: SegmentedControlOption<T>[];
  ariaLabel?: string;
  ariaLabelledBy?: string;
  role?: 'tablist' | 'radiogroup';
  fullWidth?: boolean;
  anchor?: TourAnchorAttrs;
  size?: 'default' | 'sm' | 'xxs' | 'touch';
  tone?: 'light' | 'onDark' | 'dark';
  scrollable?: boolean;
  tabId?: (value: T) => string;
  panelId?: (value: T) => string;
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
