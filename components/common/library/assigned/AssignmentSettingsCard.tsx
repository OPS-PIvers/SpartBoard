import React from 'react';
import { ChevronDown } from 'lucide-react';
import { tourTypeAttr } from '@/config/tourAnchors';

/** One setting the teacher chose when assigning, as the header card shows it. */
export interface SettingItem {
  label: string;
  value: string;
}

const SMALL: React.CSSProperties = {
  fontSize: 'calc(min(12px, 3.4cqmin) * var(--widget-text-scale, 1))',
};
const TEXT: React.CSSProperties = {
  fontSize: 'calc(min(13px, 3.7cqmin) * var(--widget-text-scale, 1))',
};

/** The Settings button in the assignment's title row, beside its menu. */
export const AssignmentSettingsToggle: React.FC<{
  open: boolean;
  onToggle: () => void;
  tourWidgetType: string;
}> = ({ open, onToggle, tourWidgetType }) => (
  <button
    type="button"
    aria-expanded={open}
    onClick={onToggle}
    {...tourTypeAttr('library-shell.assigned-settings', tourWidgetType)}
    className="flex shrink-0 items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700"
    style={{
      ...SMALL,
      gap: 'min(4px, 1cqmin)',
      padding: 'min(6px, 1.4cqmin) min(6px, 1.4cqmin)',
    }}
  >
    <span className="font-semibold">Settings</span>
    <ChevronDown
      aria-hidden="true"
      className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
      style={{ width: 'min(14px, 3.8cqmin)', height: 'min(14px, 3.8cqmin)' }}
    />
  </button>
);

const half = <T,>(items: readonly T[]): T[][] => {
  const cut = Math.ceil(items.length / 2);
  return [items.slice(0, cut), items.slice(cut)].filter((g) => g.length > 0);
};

/** The assignment's settings under its title: split evenly into two columns, one column with shared label width when narrow. */
export const AssignmentSettingsCard: React.FC<{
  items: readonly SettingItem[];
}> = ({ items }) => (
  // One label and value per line; each column's labels line up on the right.
  <div
    className="[container:aset/inline-size]"
    style={{ marginTop: 'min(6px, 1.4cqmin)' }}
  >
    <div
      className="grid [grid-template-columns:repeat(2,minmax(0,1fr))] [@container_aset_(max-width:600px)]:[grid-template-columns:max-content_minmax(0,1fr)]"
      style={{
        columnGap: 'min(24px, 5cqmin)',
        rowGap: 'min(6px, 1.4cqmin)',
        paddingBottom: 'min(4px, 1cqmin)',
      }}
    >
      {half(items).map((group) => (
        <dl
          key={group[0].label}
          className="grid content-start [grid-template-columns:max-content_minmax(0,1fr)] [@container_aset_(max-width:600px)]:[grid-column:1/-1] [@container_aset_(max-width:600px)]:[grid-template-columns:subgrid]"
          style={{
            columnGap: 'min(12px, 2.6cqmin)',
            rowGap: 'min(6px, 1.4cqmin)',
          }}
        >
          {group.map((i) => (
            <div key={i.label} className="contents">
              <dt className="text-right text-slate-500" style={TEXT}>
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
      ))}
    </div>
  </div>
);
