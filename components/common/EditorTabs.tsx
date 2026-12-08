// The one tab strip: filled editor tabs, underline page tabs and a vertical side nav, on a light or dark surface.
import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { handleRadioGroupKeyDown } from './radioGroupKeyNav';
import { pieceMarker } from '@/utils/pieceMarker';

export interface EditorTab<K extends string> {
  key: K;
  label: string;
  anchor: TourAnchorAttrs;
  disabled?: boolean;
  /** Tooltip, such as why the tab is disabled. */
  title?: string;
  /** Side nav only. */
  icon?: React.ComponentType<{ className?: string }>;
  /** Side nav only: a heading shows above the first tab of each section. */
  section?: string;
}

export type EditorTabsVariant = 'filled' | 'underline' | 'side';

const TAB_CLASS: Record<
  EditorTabsVariant,
  Record<'light' | 'onDark', { on: string; off: string; ring: string }>
> = {
  filled: {
    light: {
      on: 'bg-brand-blue-primary text-white',
      off: 'text-slate-500 hover:bg-brand-blue-lighter/30 hover:text-brand-blue-primary',
      ring: 'focus-visible:ring-brand-blue-primary/40',
    },
    onDark: {
      on: 'bg-white text-brand-blue-dark',
      off: 'text-white/75 hover:bg-white/10 hover:text-white',
      ring: 'focus-visible:ring-white/70',
    },
  },
  underline: {
    light: {
      on: 'border-brand-blue-primary text-brand-blue-dark',
      off: 'border-transparent text-slate-500 hover:text-slate-800',
      ring: 'focus-visible:ring-brand-blue-primary',
    },
    onDark: {
      on: 'border-white text-white',
      off: 'border-transparent text-white/75 hover:text-white',
      ring: 'focus-visible:ring-white/60',
    },
  },
  side: {
    light: {
      on: 'bg-brand-blue-primary text-white font-semibold shadow-xs',
      off: 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900',
      ring: 'focus-visible:ring-brand-blue-primary/40',
    },
    onDark: {
      on: 'bg-white text-brand-blue-dark font-semibold shadow-xs',
      off: 'text-white/70 hover:bg-white/10 hover:text-white',
      ring: 'focus-visible:ring-white/70',
    },
  },
};

const SHAPE_CLASS: Record<EditorTabsVariant, string> = {
  filled: 'rounded-t-lg px-3 py-2 text-xs font-black uppercase tracking-wider',
  underline:
    '-mb-px min-h-[44px] shrink-0 whitespace-nowrap border-b-2 px-0.5 text-sm font-semibold',
  side: 'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm',
};

const LIST_CLASS: Record<
  EditorTabsVariant,
  Record<'light' | 'onDark', string>
> = {
  filled: {
    light: 'flex shrink-0 gap-1 border-b border-slate-200 bg-white px-4 pt-3',
    onDark: 'flex shrink-0 gap-1 px-4 pt-3',
  },
  underline: {
    light: 'flex gap-4 overflow-x-auto border-b border-slate-200 md:gap-6',
    onDark: 'flex gap-4 overflow-x-auto border-b border-transparent md:gap-6',
  },
  side: { light: 'flex flex-col gap-0.5', onDark: 'flex flex-col gap-0.5' },
};

export function EditorTabs<K extends string>({
  tabs,
  value,
  onChange,
  ariaLabel,
  variant = 'filled',
  tone = 'light',
  tabId,
  panelId,
  collapse = false,
  className = '',
}: {
  tabs: readonly EditorTab<K>[];
  value: K;
  onChange: (key: K) => void;
  ariaLabel: string;
  variant?: EditorTabsVariant;
  /** `onDark` for a brand-blue header or rail. */
  tone?: 'light' | 'onDark';
  /** DOM id for each tab, so its panel can name it with aria-labelledby. */
  tabId?: (key: K) => string;
  /** DOM id of the panel each tab controls. */
  panelId?: (key: K) => string;
  /** Side nav: shows icons only below the lg breakpoint. */
  collapse?: boolean;
  /** Layout only: width, padding, scrolling. */
  className?: string;
}): React.ReactElement {
  const side = variant === 'side';
  const look = TAB_CLASS[variant][tone];
  // With no tab selected, the first open tab takes keyboard focus.
  const focusKey = tabs.some((t) => t.key === value)
    ? value
    : tabs.find((t) => !t.disabled)?.key;
  return (
    <div
      {...pieceMarker('EditorTabs', {
        tabs: tabs.map((t) => t.label).join('\n'),
        value: tabs.find((t) => t.key === value)?.label ?? value,
        variant,
        tone,
      })}
      role="tablist"
      aria-label={ariaLabel}
      aria-orientation={side ? 'vertical' : undefined}
      onKeyDown={(e) =>
        handleRadioGroupKeyDown(e, tabs, (t) => {
          if (!t.disabled) onChange(t.key);
        })
      }
      className={`${LIST_CLASS[variant][tone]} ${className}`}
    >
      {tabs.map((tab, i) => {
        const { key, label, anchor, disabled, title, icon: Icon } = tab;
        const selected = key === value;
        const newSection =
          side && tab.section && tab.section !== tabs[i - 1]?.section;
        return (
          <React.Fragment key={key}>
            {newSection && (
              <div className="px-2 pt-3 pb-1">
                <span
                  className={`${collapse ? 'hidden lg:block' : 'block'} text-[10px] font-bold uppercase tracking-[0.18em] ${
                    tone === 'onDark' ? 'text-white/45' : 'text-slate-400'
                  }`}
                >
                  {tab.section}
                </span>
                {/* Icon-only rail: a hairline keeps sections apart. */}
                {collapse && (
                  <div
                    className={`lg:hidden mx-auto w-7 border-t ${
                      tone === 'onDark' ? 'border-white/10' : 'border-slate-200'
                    }`}
                  />
                )}
              </div>
            )}
            <button
              type="button"
              role="tab"
              id={tabId?.(key)}
              aria-selected={selected}
              aria-controls={panelId?.(key)}
              tabIndex={key === focusKey ? 0 : -1}
              data-tab-key={key}
              disabled={disabled}
              title={side ? (title ?? label) : title}
              onClick={() => onChange(key)}
              className={`${SHAPE_CLASS[variant]} ${
                side && collapse ? 'justify-center lg:justify-start' : ''
              } transition-colors focus-visible:outline-hidden focus-visible:ring-2 ${look.ring} ${
                disabled
                  ? 'cursor-not-allowed text-slate-300'
                  : selected
                    ? look.on
                    : look.off
              }`}
              {...anchor}
            >
              {Icon && <Icon className="w-5 h-5 shrink-0" />}
              {side ? (
                <span
                  className={
                    collapse ? 'hidden lg:inline truncate' : 'truncate'
                  }
                >
                  {label}
                </span>
              ) : (
                label
              )}
            </button>
          </React.Fragment>
        );
      })}
    </div>
  );
}
