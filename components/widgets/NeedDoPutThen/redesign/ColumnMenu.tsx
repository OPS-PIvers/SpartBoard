import React, { useEffect, useEffectEvent, useRef } from 'react';
import { SettingsRow } from '@/components/common/SettingsRow';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import type { NeedDoPutThenSectionId } from '@/types';
import { Z_INDEX } from '@/config/zIndex';
import {
  DEFAULT_SECTION_TITLES,
  MAX_TITLE_LENGTH,
  SECTION_ACCENTS,
  type ResolvedSectionStyle,
} from './sections';

const COLUMN_COLORS = [
  { name: 'Green', hex: '#047857' },
  { name: 'Blue', hex: '#1d4ed8' },
  { name: 'Orange', hex: '#b45309' },
  { name: 'Purple', hex: '#6d28d9' },
  { name: 'Red', hex: '#b91c1c' },
  { name: 'Pink', hex: '#be185d' },
  { name: 'Teal', hex: '#0f766e' },
  { name: 'Charcoal', hex: '#334155' },
];

interface ColumnMenuProps {
  anchor: DOMRect;
  sectionId: NeedDoPutThenSectionId;
  style: ResolvedSectionStyle;
  onTitle: (title: string | undefined) => void;
  onShowTitle: (show: boolean) => void;
  onColor: (hex: string | undefined) => void;
  onClose: () => void;
}

const MENU_WIDTH = 252;

export const ColumnMenu: React.FC<ColumnMenuProps> = ({
  anchor,
  sectionId,
  style,
  onTitle,
  onShowTitle,
  onColor,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useEffectEvent(() => {
    if (style.rawTitle !== undefined && !style.rawTitle.trim()) {
      onTitle(undefined);
    }
    onClose();
  });

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const left = Math.max(
    8,
    Math.min(anchor.left - 12, window.innerWidth - MENU_WIDTH - 8)
  );
  const height = 196;
  const below = anchor.bottom + 6;
  const top =
    below + height > window.innerHeight ? anchor.top - height - 6 : below;
  const defaultHex = SECTION_ACCENTS[sectionId];
  const swatches = [
    { name: 'Default', hex: defaultHex, value: undefined },
    ...COLUMN_COLORS.filter((c) => c.hex !== defaultHex).map((c) => ({
      ...c,
      value: c.hex,
    })),
  ];

  return createPortal(
    <div
      ref={menuRef}
      role="dialog"
      aria-label={`${style.title} column`}
      data-click-outside-ignore="true"
      data-widget-portal=""
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="fixed flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl"
      style={{
        left,
        top: Math.max(8, top),
        width: MENU_WIDTH,
        zIndex: Z_INDEX.popover,
      }}
    >
      <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
        Title
        <input
          // no-tour-anchor: tours stop at the column's edit button
          value={style.rawTitle ?? style.title}
          onChange={(e) => onTitle(e.target.value)}
          onBlur={(e) => {
            if (!e.target.value.trim()) onTitle(undefined);
          }}
          placeholder={DEFAULT_SECTION_TITLES[sectionId]}
          maxLength={MAX_TITLE_LENGTH}
          className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm font-semibold text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary"
        />
      </label>
      <SettingsRow
        labelClassName="text-xs font-semibold text-slate-600"
        label="Show title"
        toggle={{ checked: style.showTitle, onChange: onShowTitle }}
      />
      <div
        role="radiogroup"
        aria-label="Color"
        className="flex justify-between border-t border-slate-100 pt-3"
      >
        {swatches.map(({ name, hex, value }) => {
          const selected = value === style.color;
          return (
            // no-tour-anchor: one of many colors; tours stop at the edit button
            <button
              key={name}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={name}
              title={name}
              onClick={() => onColor(value)}
              className={`flex h-6 w-6 items-center justify-center rounded-full border border-black/10 text-white ${
                selected
                  ? 'ring-2 ring-slate-800 ring-offset-1'
                  : 'hover:scale-110'
              }`}
              style={{ background: hex }}
            >
              {selected && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
            </button>
          );
        })}
      </div>
    </div>,
    document.body
  );
};
