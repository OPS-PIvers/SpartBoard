import React from 'react';
import { useTranslation } from 'react-i18next';
import type { LucideIcon } from 'lucide-react';
import { MenuPanel, MenuRow } from '@/components/common/MenuPanel';
import { useCardMenu } from '@/components/boardsModal/useCardMenu';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export interface BoardMenuItem {
  id: string;
  label: string;
  icon: LucideIcon;
  tour: TourAnchorAttrs;
  action: () => void;
  shortcut?: string;
  disabled?: boolean;
  /** Starts a new group with a hairline above it. */
  groupStart?: boolean;
}

interface BoardBackgroundMenuProps {
  position: { x: number; y: number };
  items: BoardMenuItem[];
  onClose: () => void;
}

/** Right-click menu on the board background; the host decides which items show. */
export const BoardBackgroundMenu: React.FC<BoardBackgroundMenuProps> = ({
  position,
  items,
  onClose,
}) => {
  const { t } = useTranslation();
  const { menuRef, style, onKeyDown } = useCardMenu(position, onClose);

  return (
    <MenuPanel
      ref={menuRef}
      aria-label={t('boardMenu.ariaLabel', { defaultValue: 'Board options' })}
      className="fixed z-popover min-w-[220px] font-sans animate-in fade-in zoom-in-95 duration-100"
      style={style}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => e.stopPropagation()}
    >
      {items.map((item, i) => (
        <React.Fragment key={item.id}>
          {item.groupStart && i > 0 && (
            <div role="separator" className="my-1 border-t border-slate-100" />
          )}
          <MenuRow
            icon={item.icon}
            label={item.label}
            hint={item.shortcut}
            disabled={item.disabled}
            className="touch:py-3"
            onClick={() => {
              onClose();
              item.action();
            }}
            {...item.tour}
          />
        </React.Fragment>
      ))}
    </MenuPanel>
  );
};
