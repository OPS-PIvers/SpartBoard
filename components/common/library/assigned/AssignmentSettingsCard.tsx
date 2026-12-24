import React from 'react';
import { ChevronDown } from 'lucide-react';
import { tourTypeAttr } from '@/config/tourAnchors';
import { scrollIntoReach } from './useAssignmentSettingsOpen';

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

export const AssignmentSettingsToggle: React.FC<{
  cardId: string;
  open: boolean;
  onToggle: () => void;
  tourWidgetType: string;
}> = ({ cardId, open, onToggle, tourWidgetType }) => (
  <button
    type="button"
    aria-expanded={open}
    aria-controls={open ? cardId : undefined}
    onClick={onToggle}
    {...tourTypeAttr('library-shell.assigned-settings', tourWidgetType)}
    className="flex shrink-0 items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700"
    style={{
      ...SMALL,
      gap: 'min(4px, 1cqmin)',
      padding: 'min(6px, 1.4cqmin) min(6px, 1.4cqmin)',
    }}
  >
    <span className="font-semibold">Details</span>
    <ChevronDown
      aria-hidden="true"
      className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
      style={{ width: 'min(14px, 3.8cqmin)', height: 'min(14px, 3.8cqmin)' }}
    />
  </button>
);

export const AssignmentSettingsCard: React.FC<{
  id: string;
  items: readonly SettingItem[];
  reveal?: boolean;
}> = ({ id, items, reveal = false }) => (
  <div
    id={id}
    ref={reveal ? scrollIntoReach : undefined}
    className="scroll-my-3 [container:aset/inline-size] [@container(max-width:640px)]:order-last"
    style={{ marginTop: 'min(6px, 1.4cqmin)' }}
  >
    <dl
      className="grid [grid-template-columns:max-content_minmax(0,1fr)] [@container_aset_(max-width:300px)]:[grid-template-columns:minmax(0,1fr)]"
      style={{
        columnGap: 'min(12px, 2.6cqmin)',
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
);
