import React, { useCallback } from 'react';
import { tourFieldAttr, type TourAnchorId } from '@/config/tourAnchors';

export interface SegmentedTab<K extends string = string> {
  key: K;
  label: string;
  icon?: React.ComponentType<{
    style?: React.CSSProperties;
    className?: string;
  }>;
  count?: number;
}

interface SegmentedTabsProps<K extends string = string> {
  tabs: SegmentedTab<K>[];
  value: K;
  onChange: (key: K) => void;
  /** Collapse labels to icon-only (the caller measures width). */
  labelsHidden?: boolean;
  /** Accessible name for the tablist — required so multiple tab controls on a
   *  page are distinguishable (WCAG 4.1.2). */
  ariaLabel: string;
  /**
   * When set, each tab gets `id="{panelIdPrefix}-tab-{key}"` +
   * `aria-controls="{panelIdPrefix}-panel-{key}"`. The caller must render the
   * active panel with `id="{panelIdPrefix}-panel-{value}"` +
   * `aria-labelledby="{panelIdPrefix}-tab-{value}"` to complete the ARIA tabs
   * linkage. Use a per-instance prefix (e.g. React `useId()`).
   */
  panelIdPrefix?: string;
  /** Render for a dark (brand-blue) header surface instead of the light one. */
  onDark?: boolean;
  /** Colours the selected tab's text and count badge instead of brand blue. */
  accentColor?: string;
  /** Registered anchor id to tag each tab button with, keyed by tab key. */
  tourId?: TourAnchorId;
  /** Widget type / pseudo-type scope for `tourId`. Required to tag when `tourId` is set. */
  tourScope?: string;
}

/**
 * Segmented-pill tab control extracted from LibraryShell so the library and the
 * Quiz/VA results views share one tab component. Fully container-query scaled.
 */
export function SegmentedTabs<K extends string = string>({
  tabs,
  value,
  onChange,
  labelsHidden = false,
  ariaLabel,
  panelIdPrefix,
  onDark = false,
  accentColor,
  tourId,
  tourScope,
}: SegmentedTabsProps<K>): React.ReactElement {
  // WAI-ARIA 1.2 § 3.23 tablist keyboard pattern — select-follows-focus model:
  // arrow keys move focus AND selection simultaneously so tabIndex=0 always
  // tracks the active tab. Event delegation on <nav> avoids per-tab handlers.
  const onNavKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>) => {
      if (
        e.key !== 'ArrowRight' &&
        e.key !== 'ArrowLeft' &&
        e.key !== 'Home' &&
        e.key !== 'End'
      )
        return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const nodes = Array.from(
        e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      );
      if (nodes.length === 0) return;
      e.preventDefault();
      const idx = nodes.indexOf(document.activeElement as HTMLButtonElement);
      // Clamp -1 (focus outside list) to 0 so ArrowLeft wraps to last tab
      // rather than second-to-last. Practically unreachable with roving tabIndex.
      const safeIdx = idx < 0 ? 0 : idx;
      let nextIdx: number;
      if (e.key === 'Home') {
        nextIdx = 0;
      } else if (e.key === 'End') {
        nextIdx = nodes.length - 1;
      } else if (e.key === 'ArrowRight') {
        nextIdx = (safeIdx + 1) % nodes.length;
      } else {
        nextIdx = (safeIdx - 1 + nodes.length) % nodes.length;
      }
      // Guard: `nodes` (live DOM role="tab" query) can contain more elements
      // than `tabs` (stray tabs, or `tabs` changing between render and keydown),
      // so nextIdx may be out of range for `tabs` — bail rather than crash on
      // `.key` of undefined.
      const nextTab = tabs[nextIdx];
      if (!nextTab) return;
      nodes[nextIdx].focus();
      onChange(nextTab.key);
    },
    [onChange, tabs]
  );

  return (
    <nav
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onNavKeyDown}
      className={`flex items-center rounded-xl min-w-0 ${onDark ? 'bg-white/15' : 'bg-slate-200/50'}`}
      style={{ padding: 'min(3px, 0.8cqmin)', gap: 'min(2px, 0.5cqmin)' }}
    >
      {tabs.map(({ key, label, icon: Icon, count }) => {
        const selected = value === key;
        return (
          <button
            key={key}
            type="button"
            role="tab"
            tabIndex={selected ? 0 : -1}
            id={panelIdPrefix ? `${panelIdPrefix}-tab-${key}` : undefined}
            aria-selected={selected}
            aria-controls={
              panelIdPrefix ? `${panelIdPrefix}-panel-${key}` : undefined
            }
            aria-label={labelsHidden ? label : undefined}
            title={labelsHidden ? label : undefined}
            onClick={() => onChange(key)}
            {...(tourId && tourScope
              ? tourFieldAttr(tourId, tourScope, key)
              : {})}
            className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-lg font-bold transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-offset-1 ${
              onDark
                ? 'focus-visible:ring-white'
                : 'focus-visible:ring-brand-blue-primary'
            } ${
              selected
                ? 'bg-white text-brand-blue-dark shadow-xs'
                : onDark
                  ? 'text-white/80 hover:text-white'
                  : 'text-slate-500 hover:text-slate-800'
            }`}
            style={{
              ...(selected && accentColor ? { color: accentColor } : {}),
              gap: 'min(6px, 1.5cqmin)',
              paddingInline: 'min(12px, 2.8cqmin)',
              paddingBlock: 'min(6px, 1.5cqmin)',
              fontSize:
                'calc(min(13px, 3.8cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {Icon && (
              <Icon
                style={{
                  width: 'min(14px, 4cqmin)',
                  height: 'min(14px, 4cqmin)',
                }}
                className="shrink-0"
              />
            )}
            {!labelsHidden && <span>{label}</span>}
            {count != null && count > 0 && (
              <span
                aria-hidden="true"
                className={`inline-flex items-center justify-center rounded-full font-bold leading-none ${
                  selected
                    ? 'bg-brand-blue-primary text-white'
                    : onDark
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200/70 text-slate-600'
                }`}
                style={{
                  ...(selected && accentColor
                    ? { backgroundColor: accentColor }
                    : {}),
                  paddingInline: 'min(7px, 1.8cqmin)',
                  paddingBlock: 'min(2px, 0.5cqmin)',
                  fontSize:
                    'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                {count}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
