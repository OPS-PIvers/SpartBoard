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

/** The Materials widget's selection tray, floating under the window as one scrolling row. */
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
    className="flex gap-1.5 overflow-x-auto rounded-2xl bg-white/95 p-1.5 shadow-lg ring-1 ring-black/5 backdrop-blur no-scrollbar"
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
          title={item.label}
          className={`relative flex h-14 min-w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border-2 px-2.5 transition-colors [-webkit-tap-highlight-color:transparent] ${
            active
              ? 'border-blue-500 bg-white text-slate-800'
              : 'border-transparent bg-slate-100 text-slate-500 hover:bg-slate-200/70'
          }`}
        >
          <Icon
            className={active ? 'text-blue-600' : 'opacity-60'}
            style={{ width: 22, height: 22 }}
          />
          <span className="whitespace-nowrap text-[11px] font-bold uppercase leading-none">
            {item.label}
          </span>
          {active && (
            <span className="absolute right-1 top-1 h-2 w-2 rounded-full border border-white bg-blue-500" />
          )}
        </button>
      );
    })}
  </div>
);
