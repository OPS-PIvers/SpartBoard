// A small brand button with a chevron half that opens more ways to do it, like the Quiz editor's "+ Add".
import React, { useRef, useState } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { useClickOutside } from '@/hooks/useClickOutside';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export interface SplitButtonItem {
  key: string;
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  anchor: TourAnchorAttrs;
  disabled?: boolean;
  /** A second, plain line under the label, such as why it is disabled. */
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
  /** Without items it is one plain button. */
  items?: readonly SplitButtonItem[];
  menuLabel?: string;
  menuAnchor?: TourAnchorAttrs;
  /** Shows the menu open, for the Playground. */
  defaultOpen?: boolean;
  /** A library color (hex) in place of brand blue, as the Video Activity editor's red. */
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
  useClickOutside(ref, () => setOpen(false));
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
        <div
          role="menu"
          className="absolute right-0 top-full z-20 mt-1 w-56 rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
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
              <button
                key={key}
                type="button"
                role="menuitem"
                disabled={disabled}
                onClick={() => {
                  setOpen(false);
                  run();
                }}
                className="flex w-full items-start gap-2 px-3 py-1.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-white"
                {...itemAnchor}
              >
                <ItemIcon className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
                <span>
                  {itemLabel}
                  {hint && (
                    <span className="block font-normal text-slate-500">
                      {hint}
                    </span>
                  )}
                </span>
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
};
