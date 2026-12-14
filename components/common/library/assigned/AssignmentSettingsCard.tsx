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

/** The assignment's settings under its title: a grid when open, one line when collapsed. */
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
    <div
      className="rounded-xl border border-slate-200 bg-slate-50/70"
      style={{ marginTop: 'min(8px, 1.8cqmin)' }}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        {...tourTypeAttr('library-shell.assigned-settings', tourWidgetType)}
        className="flex w-full items-center rounded-xl text-left text-slate-500 hover:text-slate-700"
        style={{
          ...SMALL,
          gap: 'min(6px, 1.4cqmin)',
          padding: 'min(8px, 1.8cqmin) min(12px, 2.6cqmin)',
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
          className={`ml-auto shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          style={{
            width: 'min(14px, 3.8cqmin)',
            height: 'min(14px, 3.8cqmin)',
          }}
        />
      </button>
      {open && (
        <dl
          className="grid grid-cols-2 [@container(min-width:820px)]:grid-cols-3"
          style={{
            columnGap: 'min(24px, 5cqmin)',
            rowGap: 'min(8px, 1.8cqmin)',
            padding: '0 min(12px, 2.6cqmin) min(12px, 2.6cqmin)',
          }}
        >
          {items.map((i) => (
            <div key={i.label} className="min-w-0">
              <dt className="text-slate-500" style={SMALL}>
                {i.label}
              </dt>
              <dd
                className="font-semibold text-slate-700 [overflow-wrap:anywhere]"
                style={TEXT}
              >
                {i.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
};
