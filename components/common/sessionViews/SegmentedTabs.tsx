import React, { useCallback } from 'react';
import { tourFieldAttr, type TourAnchorId } from '@/config/tourAnchors';
import { handleRadioGroupKeyDown } from '../radioGroupKeyNav';

export interface SegmentedTab<K extends string = string> {
  key: K;
  label: string;
  icon?: React.ComponentType<{
    style?: React.CSSProperties;
    className?: string;
  }>;
  count?: number | null;
}

interface SegmentedTabsProps<K extends string = string> {
  tabs: SegmentedTab<K>[];
  value: K;
  onChange: (key: K) => void;
  labelsHidden?: boolean;
  ariaLabel: string;
  panelIdPrefix?: string;
  onDark?: boolean;
  accentColor?: string;
  tourId?: TourAnchorId;
  tourScope?: string;
}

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
  const onNavKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>) =>
      handleRadioGroupKeyDown(e, tabs, (tab) => onChange(tab.key)),
    [onChange, tabs]
  );

  return (
    <nav
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onNavKeyDown}
      className={`flex items-center rounded-xl min-w-0 ${onDark ? 'bg-black/15' : 'bg-slate-200/50'}`}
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
            {(count === null || (count !== undefined && count > 0)) && (
              <span
                aria-hidden="true"
                className={`inline-flex items-center justify-center rounded-full font-bold leading-none ${
                  count === null ? 'invisible' : ''
                } ${
                  selected
                    ? 'bg-brand-blue-primary text-white'
                    : onDark
                      ? 'bg-white/10 text-white'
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
                {count ?? 0}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
