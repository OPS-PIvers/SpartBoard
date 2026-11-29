import React, { useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { useClickOutside } from '@/hooks/useClickOutside';
import { focusRing } from '@/components/common/lightChrome';
import type { TourShellStepMenuItem } from './types';

/** A step row's ⋯ menu: move, add, duplicate and delete without opening the step. */
export const TourStepMenu: React.FC<{
  label: string;
  items: readonly TourShellStepMenuItem[];
}> = ({ label, items }) => {
  const [open, setOpen] = useState(false);
  // The outline scrolls and clips, so a menu near its foot opens upward.
  const [up, setUp] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useClickOutside(wrapper, () => setOpen(false));

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const nodes = Array.from(
      menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ??
        []
    );
    const at = nodes.indexOf(document.activeElement as HTMLButtonElement);
    const by = e.key === 'ArrowDown' ? 1 : -1;
    nodes[(at + by + nodes.length) % nodes.length]?.focus();
  };

  return (
    <div ref={wrapper} className="relative">
      {/* no-tour-anchor: repeats on every step */}
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="tour-step-menu"
        onClick={() => {
          const box = trigger.current?.closest('ol')?.getBoundingClientRect();
          const at = trigger.current?.getBoundingClientRect();
          const height = items.length * 34 + 16;
          setUp(
            !!box &&
              !!at &&
              at.bottom + height > box.bottom &&
              at.top - height >= box.top
          );
          setOpen((v) => !v);
          requestAnimationFrame(() =>
            menu.current
              ?.querySelector<HTMLButtonElement>(
                '[role="menuitem"]:not([aria-disabled])'
              )
              ?.focus()
          );
        }}
        className={`mt-1.5 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 ${focusRing}`}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label={label}
          onKeyDown={onKeyDown}
          className={`absolute right-0 z-20 w-52 ${up ? 'bottom-full mb-1' : 'top-full mt-1'} overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-sm text-slate-700 shadow-lg`}
        >
          {items.map((item) => (
            // no-tour-anchor: repeats on every step
            <button
              key={item.id}
              type="button"
              role="menuitem"
              data-item={item.id}
              aria-disabled={item.disabled ? true : undefined}
              onClick={() => {
                if (item.disabled) return;
                close();
                item.onSelect();
              }}
              className={`flex w-full items-center gap-2 px-3 py-1.5 text-left font-medium hover:bg-slate-100 focus:bg-slate-100 focus:outline-hidden aria-disabled:cursor-not-allowed aria-disabled:opacity-40 ${
                item.danger ? 'text-brand-red-primary' : ''
              }`}
            >
              <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
