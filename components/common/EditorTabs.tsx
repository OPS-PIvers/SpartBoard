// The tab strip across the top of an editor's left pane, like the Quiz editor's Questions, Stimuli and Languages.
import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export interface EditorTab<K extends string> {
  key: K;
  label: string;
  anchor: TourAnchorAttrs;
  disabled?: boolean;
  /** Tooltip, such as why the tab is disabled. */
  title?: string;
}

export function EditorTabs<K extends string>({
  tabs,
  value,
  onChange,
  ariaLabel,
}: {
  tabs: readonly EditorTab<K>[];
  value: K;
  onChange: (key: K) => void;
  ariaLabel: string;
}): React.ReactElement {
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const open = tabs.filter((t) => !t.disabled);
    const at = open.findIndex((t) => t.key === value);
    if (open.length === 0) return;
    e.preventDefault();
    const step = e.key === 'ArrowRight' ? 1 : -1;
    const next = open[(at + step + open.length) % open.length];
    onChange(next.key);
    e.currentTarget
      .querySelector<HTMLButtonElement>(`[data-tab-key="${next.key}"]`)
      ?.focus();
  };
  // With no tab selected, the first open tab takes keyboard focus.
  const focusKey = tabs.some((t) => t.key === value)
    ? value
    : tabs.find((t) => !t.disabled)?.key;
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className="flex shrink-0 gap-1 border-b border-slate-200 bg-white px-4 pt-3"
    >
      {tabs.map(({ key, label, anchor, disabled, title }) => {
        const selected = key === value;
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={key === focusKey ? 0 : -1}
            data-tab-key={key}
            disabled={disabled}
            title={title}
            onClick={() => onChange(key)}
            className={`rounded-t-lg px-3 py-2 text-xs font-black uppercase tracking-wider transition-colors ${
              disabled
                ? 'cursor-not-allowed text-slate-300'
                : selected
                  ? 'bg-brand-blue-primary text-white'
                  : 'text-slate-500 hover:bg-brand-blue-lighter/30 hover:text-brand-blue-primary'
            }`}
            {...anchor}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
