import React from 'react';
import { Package } from 'lucide-react';
import type { NeedDoPutThenTile } from '@/types';
import { getNamedLucideIcon } from '@/utils/lucideIconMap';
import { tourAttr } from '@/config/tourAnchors';

interface MaterialsTrayProps {
  widgetId: string;
  widgetType: string;
  items: NeedDoPutThenTile[];
  activeIds: ReadonlySet<string>;
  onToggle: (id: string) => void;
}

/** The Materials widget's selection tray, sized for the Need column. */
export const MaterialsTray: React.FC<MaterialsTrayProps> = ({
  widgetId,
  widgetType,
  items,
  activeIds,
  onToggle,
}) => (
  <div
    {...tourAttr('need-do-put-then.add-need', widgetId, widgetType)}
    role="group"
    aria-label="Materials"
    className="flex shrink-0 overflow-x-auto rounded-2xl bg-slate-100/80 no-scrollbar"
    style={{
      padding: '0.3em',
      gap: '0.3em',
    }}
  >
    {items.map((item) => {
      const Icon = getNamedLucideIcon(item.icon, Package);
      const active = activeIds.has(item.id);
      return (
        <button
          key={item.id}
          type="button"
          // no-tour-anchor: one of many materials; tours point at the tray
          onClick={() => onToggle(item.id)}
          aria-pressed={active}
          className={`relative flex shrink-0 flex-col items-center justify-center rounded-xl border-2 transition-all ${
            active
              ? 'border-blue-500 bg-white shadow-xs'
              : 'border-transparent bg-white/40 text-slate-400'
          }`}
          style={{
            width: 'clamp(40px, 3em, 52px)',
            height: 'clamp(40px, 3em, 52px)',
            gap: '0.1em',
            padding: '0 0.15em',
          }}
        >
          <Icon
            className={active ? 'text-blue-600' : 'opacity-40'}
            style={{
              width: 'clamp(18px, 1.3em, 26px)',
              height: 'clamp(18px, 1.3em, 26px)',
            }}
          />
          <span
            className="w-full truncate text-center font-bold uppercase"
            style={{ fontSize: 'clamp(8px, 0.5em, 10px)' }}
          >
            {item.label}
          </span>
          {active && (
            <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full border border-white bg-blue-500 shadow-xs" />
          )}
        </button>
      );
    })}
  </div>
);
