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
  /** Stacked down the side of a tall column, or a row under a wide one. */
  orientation: 'vertical' | 'horizontal';
}

/** The Materials widget's selection tray, sized for the Need column. */
export const MaterialsTray: React.FC<MaterialsTrayProps> = ({
  widgetId,
  widgetType,
  items,
  activeIds,
  onToggle,
  orientation,
}) => {
  // Side tray buttons are icon only, so the tiles beside them keep room.
  const vertical = orientation === 'vertical';
  // Bottom tray buttons grow to fit their whole label; the row scrolls.
  const side = vertical ? 'clamp(30px, 2em, 38px)' : 'clamp(44px, 2.8em, 58px)';
  return (
    <div
      {...tourAttr('need-do-put-then.add-need', widgetId, widgetType)}
      role="group"
      aria-label="Materials"
      className={`flex shrink-0 rounded-2xl bg-slate-100/80 no-scrollbar ${
        orientation === 'vertical'
          ? 'flex-col overflow-y-auto'
          : 'overflow-x-auto'
      }`}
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
            aria-label={item.label}
            title={item.label}
            className={`relative flex shrink-0 flex-col items-center justify-center rounded-xl border-2 transition-all ${
              active
                ? 'border-blue-500 bg-white shadow-xs'
                : 'border-transparent bg-white/40 text-slate-400'
            }`}
            style={{
              ...(vertical ? { width: side } : { minWidth: side }),
              height: side,
              gap: '0.15em',
              padding: vertical ? 0 : '0 0.6em',
            }}
          >
            <Icon
              className={active ? 'text-blue-600' : 'opacity-40'}
              style={{
                width: vertical
                  ? 'clamp(18px, 1.3em, 24px)'
                  : 'clamp(20px, 1.3em, 26px)',
                height: vertical
                  ? 'clamp(18px, 1.3em, 24px)'
                  : 'clamp(20px, 1.3em, 26px)',
              }}
            />
            {!vertical && (
              <span
                className="whitespace-nowrap text-center font-bold uppercase"
                style={{ fontSize: 'clamp(10px, 0.55em, 12px)' }}
              >
                {item.label}
              </span>
            )}
            {active && (
              <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full border border-white bg-blue-500 shadow-xs" />
            )}
          </button>
        );
      })}
    </div>
  );
};
