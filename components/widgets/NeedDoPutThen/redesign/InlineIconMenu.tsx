import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLucideIconMap } from '@/utils/lucideIconMap';
import { COMMON_INSTRUCTIONAL_ICONS } from '@/config/instructionalIcons';
import { Z_INDEX } from '@/config/zIndex';
import { TILE_COLORS } from './columnHelpers';

interface InlineIconMenuProps {
  anchor: DOMRect;
  current: string;
  color?: string;
  onSelect: (icon: string) => void;
  onColor?: (color: string) => void;
  onClose: () => void;
}

const MENU_WIDTH = 248;

export const InlineIconMenu: React.FC<InlineIconMenuProps> = ({
  anchor,
  current,
  color,
  onSelect,
  onColor,
  onClose,
}) => {
  const iconMap = useLucideIconMap();
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const left = Math.max(
    8,
    Math.min(anchor.left, window.innerWidth - MENU_WIDTH - 8)
  );
  const below = anchor.bottom + 6;
  const height = onColor ? 262 : 220;
  const top =
    below + height > window.innerHeight ? anchor.top - height - 6 : below;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Icons"
      data-click-outside-ignore="true"
      data-widget-portal=""
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed rounded-2xl border border-slate-200 bg-white p-2 shadow-xl"
      style={{
        left,
        top: Math.max(8, top),
        width: MENU_WIDTH,
        zIndex: Z_INDEX.popover,
      }}
    >
      {onColor && (
        <div className="mb-2 flex justify-between border-b border-slate-100 pb-2">
          {TILE_COLORS.map(({ name, hex }) => (
            // no-tour-anchor: one of many colors; tours stop at the column
            <button
              key={hex}
              type="button"
              role="menuitemradio"
              aria-checked={hex === color}
              aria-label={name}
              onClick={() => onColor(hex)}
              className={`h-5 w-5 rounded-full border border-black/10 ${
                hex === color
                  ? 'ring-2 ring-slate-800 ring-offset-1'
                  : 'hover:scale-110'
              }`}
              style={{ background: hex }}
            />
          ))}
        </div>
      )}
      <div className="grid max-h-52 grid-cols-6 gap-1 overflow-y-auto pb-1">
        {COMMON_INSTRUCTIONAL_ICONS.map((name) => {
          const Icon = iconMap[name];
          if (!Icon) return null;
          const selected = name === current;
          return (
            // no-tour-anchor: one of many icon choices; tours stop at the column
            <button
              key={name}
              type="button"
              role="menuitemradio"
              aria-checked={selected}
              aria-label={name}
              onClick={() => {
                onSelect(name);
                onClose();
              }}
              className={`flex aspect-square items-center justify-center rounded-lg transition-colors ${
                selected
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon size={18} />
            </button>
          );
        })}
      </div>
    </div>,
    document.body
  );
};
