import React, { useEffect, useState } from 'react';
import { Package, Plus, X } from 'lucide-react';
import type { NeedDoPutThenSectionId, NeedDoPutThenTile } from '@/types';
import { getNamedLucideIcon } from '@/utils/lucideIconMap';
import { getContrastingTextColor } from '@/components/widgets/MaterialsWidget/constants';
import { TILE_COLORS, addAnchor, newId, useFocusQueue } from './columnHelpers';
import { InlineIconMenu } from './InlineIconMenu';
import { SectionLabel } from '@/components/common/SectionLabel';

interface TileGridProps {
  widgetId: string;
  widgetType: string;
  sectionId: NeedDoPutThenSectionId;
  items: NeedDoPutThenTile[];
  editing: boolean;
  readOnlyItems: boolean;
  maxItems: number;
  multiplier: number;
  onChange: (items: NeedDoPutThenTile[]) => void;
}

/** Columns that give the largest tiles, with tiles about 1.6 times wider than tall. */
const bestColumns = (count: number, w: number, h: number): number => {
  let best = 1;
  let bestSize = 0;
  for (let c = 1; c <= Math.max(1, count); c++) {
    const rows = Math.ceil(count / c);
    const size = Math.min(w / c / 1.6, h / rows);
    if (size > bestSize) {
      bestSize = size;
      best = c;
    }
  }
  return best;
};

export const TileGrid: React.FC<TileGridProps> = ({
  widgetId,
  widgetType,
  sectionId,
  items,
  editing,
  readOnlyItems,
  maxItems,
  multiplier,
  onChange,
}) => {
  const { register, focus } = useFocusQueue();
  const [menu, setMenu] = useState<{ id: string; rect: DOMRect } | null>(null);
  const canEdit = editing && !readOnlyItems;
  const canAdd = canEdit && items.length < maxItems;
  const count = items.length + (canAdd ? 1 : 0);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 1, h: 2 });
  useEffect(() => {
    if (!box) return;
    const measure = () =>
      setSize({ w: box.clientWidth || 1, h: box.clientHeight || 1 });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [box]);
  const cols = bestColumns(count, size.w, size.h);
  // One label size for every tile, set by the longest word so words stay whole.
  const chars = Math.max(
    6,
    ...items.flatMap((t) => t.label.split(/\s+/).map((w) => w.length))
  );
  const fontSize = `min(1em, calc(min(24cqh, ${(88 / (chars * 0.82)).toFixed(2)}cqw) * ${multiplier} * var(--widget-text-scale, 1)))`;

  const update = (id: string, patch: Partial<NeedDoPutThenTile>) =>
    onChange(items.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const insertAfter = (index: number) => {
    if (items.length >= maxItems) return;
    const tile: NeedDoPutThenTile = {
      id: newId(),
      label: '',
      icon: 'Circle',
      color: TILE_COLORS[items.length % TILE_COLORS.length].hex,
    };
    onChange([...items.slice(0, index + 1), tile, ...items.slice(index + 1)]);
    focus(tile.id);
  };
  const remove = (index: number) => {
    const prev = items[index - 1];
    onChange(items.filter((_, i) => i !== index));
    if (prev) focus(prev.id);
  };

  const iconStyle = {
    width: 'min(1.8em, 40cqmin, 36cqh)',
    height: 'min(1.8em, 40cqmin, 36cqh)',
  };

  return (
    <div
      ref={setBox}
      className="grid h-full w-full"
      style={{
        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${Math.ceil(count / cols)}, minmax(0, 1fr))`,
        paddingBottom: 3,
        gap: 'min(8px, 0.5em)',
      }}
    >
      {items.map((item, index) => {
        const Icon = getNamedLucideIcon(item.icon, Package);
        const textColor = getContrastingTextColor(item.color);
        return (
          <div
            key={item.id}
            className="group/tile relative flex flex-col items-center justify-center rounded-xl shadow-md"
            style={{
              containerType: 'size',
              background: item.color,
              color: textColor,
              padding: 'min(6px, 4cqmin)',
              gap: 'min(6px, 3cqmin)',
            }}
          >
            {canEdit ? (
              <button
                type="button"
                // no-tour-anchor: per-tile icon; tours point at the column's Add tile
                onClick={(e) =>
                  setMenu({
                    id: item.id,
                    rect: e.currentTarget.getBoundingClientRect(),
                  })
                }
                aria-label="Change icon and color"
                className="flex items-center justify-center rounded-lg hover:bg-black/10"
              >
                <Icon strokeWidth={2.5} style={iconStyle} />
              </button>
            ) : (
              <Icon aria-hidden strokeWidth={2.5} style={iconStyle} />
            )}
            {canEdit ? (
              // no-tour-anchor: per-tile text; tours point at the column's Add tile
              <textarea
                rows={1}
                ref={register(item.id)}
                value={item.label}
                placeholder="Item"
                aria-label={`Item ${index + 1}`}
                onChange={(e) => update(item.id, { label: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    insertAfter(index);
                  } else if (e.key === 'Backspace' && item.label === '') {
                    e.preventDefault();
                    remove(index);
                  }
                }}
                className="w-full resize-none bg-transparent text-center font-black uppercase leading-tight tracking-wide outline-none placeholder:opacity-60 focus:underline focus:underline-offset-4"
                style={{ fontSize, color: textColor, fieldSizing: 'content' }}
              />
            ) : (
              <SectionLabel
                as="span"
                size="inherit"
                weight="black"
                tracking="wide"
                tone="inherit"
                block={false}
                className="line-clamp-2 w-full text-center leading-tight wrap-break-word"
                style={{ fontSize }}
              >
                {item.label}
              </SectionLabel>
            )}
            {canEdit && (
              <button
                type="button"
                // no-tour-anchor: per-tile remove; tours point at the column
                onClick={() => remove(index)}
                aria-label={`Remove ${item.label || `item ${index + 1}`}`}
                className="touch-target-expand absolute right-1 top-1 rounded-full bg-black/15 opacity-0 transition-opacity group-focus-within/tile:opacity-100 group-hover/tile:opacity-100 touch:opacity-100"
                style={{ padding: '2cqmin', color: textColor }}
              >
                <X style={{ width: '12cqmin', height: '12cqmin' }} />
              </button>
            )}
          </div>
        );
      })}
      {canAdd && (
        <button
          type="button"
          {...addAnchor(sectionId, widgetId, widgetType)}
          onClick={() => insertAfter(items.length - 1)}
          className="flex items-center justify-center rounded-xl border-2 border-dashed border-slate-300 font-semibold text-slate-500 transition-colors hover:border-slate-400 hover:text-slate-700"
          style={{ gap: '0.3em', fontSize: '0.85em' }}
        >
          <Plus style={{ width: '1em', height: '1em' }} />
          Add
        </button>
      )}
      {menu && (
        <InlineIconMenu
          anchor={menu.rect}
          current={items.find((t) => t.id === menu.id)?.icon ?? ''}
          color={items.find((t) => t.id === menu.id)?.color}
          onSelect={(icon) => update(menu.id, { icon })}
          onColor={(color) => update(menu.id, { color })}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
};
