import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { useClickOutside } from '@/hooks/useClickOutside';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { isEscapeFromWidgetInput } from '@/utils/domHelpers';
import { MenuPanel, MenuRow } from './MenuPanel';

export interface SplitButtonItem {
  key: string;
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  anchor: TourAnchorAttrs;
  disabled?: boolean;
  hint?: string;
}

const brandHalf =
  'flex items-center bg-brand-blue-primary text-white transition-colors hover:bg-brand-blue-dark';
const accentHalf =
  'flex items-center text-white transition-[filter] hover:brightness-90';

export const SplitButton: React.FC<{
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  anchor: TourAnchorAttrs;
  items?: readonly SplitButtonItem[];
  menuLabel?: string;
  menuAnchor?: TourAnchorAttrs;
  defaultOpen?: boolean;
  accent?: string;
}> = ({
  label,
  icon: Icon,
  onClick,
  anchor,
  items,
  menuLabel = 'More options',
  menuAnchor,
  defaultOpen = false,
  accent,
}) => {
  const half = accent ? accentHalf : brandHalf;
  const tint = accent ? { backgroundColor: accent } : undefined;
  const [open, setOpen] = useState(defaultOpen);
  const ref = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  useClickOutside(ref, () => setOpen(false));
  useEffect(() => {
    if (!open) return undefined;
    const doc = ref.current?.ownerDocument ?? document;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isEscapeFromWidgetInput(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      menuButtonRef.current?.focus();
    };
    doc.addEventListener('keydown', onKeyDown);
    return () => doc.removeEventListener('keydown', onKeyDown);
  }, [open]);
  const main = (
    <>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {label}
    </>
  );
  if (!items || items.length === 0) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${half} gap-1 rounded-lg px-2.5 py-1 text-xs font-bold`}
        style={tint}
        {...anchor}
      >
        {main}
      </button>
    );
  }
  return (
    <div ref={ref} className="relative flex items-stretch">
      <button
        type="button"
        onClick={onClick}
        className={`${half} gap-1 rounded-l-lg py-1 pl-2.5 pr-2 text-xs font-bold`}
        style={tint}
        {...anchor}
      >
        {main}
      </button>
      <button
        ref={menuButtonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={menuLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`${half} rounded-r-lg border-l border-white/25 px-1.5`}
        style={tint}
        {...menuAnchor}
      >
        <ChevronDown className="h-3.5 w-3.5" aria-hidden />
      </button>
      {open && (
        <MenuPanel className="absolute right-0 top-full z-20 mt-1 w-56">
          {items.map(
            ({
              key,
              label: itemLabel,
              icon: ItemIcon,
              onClick: run,
              anchor: itemAnchor,
              disabled,
              hint,
            }) => (
              <MenuRow
                key={key}
                label={itemLabel}
                icon={ItemIcon}
                description={hint}
                disabled={disabled}
                onClick={() => {
                  setOpen(false);
                  run();
                }}
                className="disabled:cursor-not-allowed disabled:opacity-60"
                {...itemAnchor}
              />
            )
          )}
        </MenuPanel>
      )}
    </div>
  );
};
