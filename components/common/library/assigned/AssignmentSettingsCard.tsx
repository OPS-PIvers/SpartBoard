import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { tourTypeAttr } from '@/config/tourAnchors';

/** One setting the teacher chose when assigning, as the header card shows it. */
export interface SettingItem {
  label: string;
  value: string;
}

const OPEN_KEY = 'spart.assignedSettingsOpen.v1';
const readOpen = (): boolean => {
  try {
    return localStorage.getItem(OPEN_KEY) !== 'closed';
  } catch {
    return true;
  }
};
const writeOpen = (open: boolean) => {
  try {
    localStorage.setItem(OPEN_KEY, open ? 'open' : 'closed');
  } catch {
    // Remembering the card is a convenience only.
  }
};

const SMALL: React.CSSProperties = {
  fontSize: 'calc(min(12px, 3.4cqmin) * var(--widget-text-scale, 1))',
};
const TEXT: React.CSSProperties = {
  fontSize: 'calc(min(13px, 3.7cqmin) * var(--widget-text-scale, 1))',
};

/** The assignment's settings under its title: one label and value per line when open, one line when collapsed. */
export const AssignmentSettingsCard: React.FC<{
  items: readonly SettingItem[];
  tourWidgetType: string;
}> = ({ items, tourWidgetType }) => {
  const [open, setOpen] = useState(readOpen);
  const toggle = () => {
    setOpen(!open);
    writeOpen(!open);
  };
  const summary = items
    .slice(0, 3)
    .map((i) => `${i.label} ${i.value}`)
    .join(' · ');
  return (
    <div style={{ marginTop: 'min(6px, 1.4cqmin)' }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        {...tourTypeAttr('library-shell.assigned-settings', tourWidgetType)}
        className="flex w-full items-center text-left text-slate-500 hover:text-slate-700"
        style={{
          ...SMALL,
          gap: 'min(6px, 1.4cqmin)',
          padding: 'min(6px, 1.4cqmin) 0',
        }}
      >
        <span className="font-semibold">Settings</span>
        {!open && (
          <span className="min-w-0 flex-1 truncate text-slate-600">
            {summary}
          </span>
        )}
        <ChevronDown
          aria-hidden="true"
          className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          style={{
            width: 'min(14px, 3.8cqmin)',
            height: 'min(14px, 3.8cqmin)',
          }}
        />
      </button>
      {open && (
        // Label and value side by side, one setting per line; stacked when the pane is very narrow.
        <div className="[container:aset/inline-size]">
          <dl
            className="grid [grid-template-columns:max-content_minmax(0,1fr)] [@container_aset_(max-width:300px)]:[grid-template-columns:minmax(0,1fr)]"
            style={{
              columnGap: 'min(16px, 3.6cqmin)',
              rowGap: 'min(6px, 1.4cqmin)',
              paddingBottom: 'min(4px, 1cqmin)',
            }}
          >
            {items.map((i) => (
              <div key={i.label} className="contents">
                <dt className="text-slate-500" style={TEXT}>
                  {i.label}
                </dt>
                <dd
                  className="font-semibold text-slate-700 [overflow-wrap:anywhere] [@container_aset_(max-width:300px)]:mb-[min(4px,1cqmin)]"
                  style={TEXT}
                >
                  {i.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
};
