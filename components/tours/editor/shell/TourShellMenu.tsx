import React, { useRef, useState } from 'react';
import { MenuPanel, MenuRow } from '@/components/common/MenuPanel';
import { useTranslation } from 'react-i18next';
import { MoreHorizontal } from 'lucide-react';
import { useClickOutside } from '@/hooks/useClickOutside';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { headerIconBtn } from '@/components/common/lightChrome';
import type { TourAnchorAttrs, TourShellMenuItem } from './types';

/** The header's ⋯ menu; drops down inside the panel so it sits above the stage. */
export const TourShellMenu: React.FC<{
  items: readonly TourShellMenuItem[];
  footer?: React.ReactNode;
  /** Replaces the shared trigger anchor. */
  anchor?: TourAnchorAttrs;
}> = ({ items, footer, anchor }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useClickOutside(wrapper, () => setOpen(false));
  if (items.length === 0 && !footer) return null;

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
      menu.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ??
        []
    );
    const at = nodes.indexOf(document.activeElement as HTMLButtonElement);
    const by = e.key === 'ArrowDown' ? 1 : -1;
    nodes[(at + by + nodes.length) % nodes.length]?.focus();
  };

  return (
    <div
      ref={wrapper}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={t('tours.shell.menu')}
        title={t('tours.shell.menu')}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="tour-shell-menu"
        onClick={() => {
          setOpen((v) => !v);
          requestAnimationFrame(() =>
            menu.current
              ?.querySelector<HTMLButtonElement>('[role^="menuitem"]')
              ?.focus()
          );
        }}
        className={`${headerIconBtn} bg-white/10`}
        {...(anchor ?? tourAttr('tour-editor.menu'))}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <MenuPanel
          ref={menu}
          aria-label={t('tours.shell.menu')}
          onKeyDown={onKeyDown}
          className={`absolute right-0 top-full z-10 mt-1.5 ${footer ? 'w-64' : 'w-56'}`}
        >
          {items.map((item) => (
            <MenuRow
              key={item.id}
              role={
                item.pressed === undefined ? 'menuitem' : 'menuitemcheckbox'
              }
              aria-checked={item.pressed}
              aria-disabled={item.disabled ? true : undefined}
              icon={item.icon}
              label={item.label}
              checked={item.pressed}
              destructive={item.danger}
              onClick={() => {
                if (item.disabled) return;
                close();
                item.onSelect();
              }}
              {...(item.anchor ??
                tourFieldAttr(
                  'tour-editor.menu-item',
                  'guided-learning',
                  item.id
                ))}
            />
          ))}
          {footer && (
            <div className="mt-1 border-t border-slate-100 px-3 pb-1 pt-2">
              {footer}
            </div>
          )}
        </MenuPanel>
      )}
    </div>
  );
};
