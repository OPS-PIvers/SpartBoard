// Right-click menu on the Playground canvas: clipboard, layer order and Replace for the Pieces or Frame under the pointer.
import React from 'react';
import {
  ArrowDownToLine,
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  ClipboardPaste,
  Copy,
  CopyPlus,
  SquareArrowOutUpRight,
  Replace,
  Scissors,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { useCardMenu } from '@/components/boardsModal/useCardMenu';
import type { ContextAction } from './contextMenuItems';

const MAC =
  typeof navigator !== 'undefined' &&
  /Mac|iP(hone|ad)/.test(navigator.platform);
const MOD = MAC ? '⌘' : 'Ctrl+';
const ALT_MOD = MAC ? '⌥⌘' : 'Ctrl+Alt+';

interface Item {
  action: ContextAction;
  label: string;
  icon: LucideIcon;
  keys?: string;
  danger?: boolean;
}

const ITEMS: Record<ContextAction, Item> = {
  'open-view': {
    action: 'open-view',
    label: 'Open connected view',
    icon: SquareArrowOutUpRight,
  },
  replace: { action: 'replace', label: 'Replace', icon: Replace },
  cut: { action: 'cut', label: 'Cut', icon: Scissors, keys: `${MOD}X` },
  copy: { action: 'copy', label: 'Copy', icon: Copy, keys: `${MOD}C` },
  paste: {
    action: 'paste',
    label: 'Paste',
    icon: ClipboardPaste,
    keys: `${MOD}V`,
  },
  duplicate: {
    action: 'duplicate',
    label: 'Duplicate',
    icon: CopyPlus,
    keys: `${MOD}D`,
  },
  delete: {
    action: 'delete',
    label: 'Delete',
    icon: Trash2,
    keys: 'Del',
    danger: true,
  },
  front: {
    action: 'front',
    label: 'Bring to front',
    icon: ArrowUpToLine,
    keys: `${ALT_MOD}]`,
  },
  forward: {
    action: 'forward',
    label: 'Bring forward',
    icon: ArrowUp,
    keys: `${MOD}]`,
  },
  backward: {
    action: 'backward',
    label: 'Send backward',
    icon: ArrowDown,
    keys: `${MOD}[`,
  },
  back: {
    action: 'back',
    label: 'Send to back',
    icon: ArrowDownToLine,
    keys: `${ALT_MOD}[`,
  },
};

interface Props {
  position: { x: number; y: number };
  groups: ContextAction[][];
  canPaste: boolean;
  onAction: (action: ContextAction) => void;
  onClose: () => void;
}

export const PlaygroundContextMenu: React.FC<Props> = ({
  position,
  groups,
  canPaste,
  onAction,
  onClose,
}) => {
  const { menuRef, style, onKeyDown } = useCardMenu(position, onClose);
  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Actions"
      data-testid="playground-context-menu"
      className="fixed z-popover min-w-[232px] rounded-xl border border-slate-200 bg-white py-1 shadow-xl animate-in fade-in zoom-in-95 duration-100"
      style={style}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {groups.map((group, g) => (
        <div
          key={group.join()}
          className={g > 0 ? 'mt-1 border-t border-slate-100 pt-1' : ''}
        >
          {group.map((action) => {
            const item = ITEMS[action];
            const Icon = item.icon;
            const disabled = action === 'paste' && !canPaste;
            return (
              <button
                {...tourFieldAttr(
                  'playground.context-menu',
                  'playground',
                  action
                )}
                key={action}
                type="button"
                role="menuitem"
                disabled={disabled}
                onClick={() => {
                  onClose();
                  onAction(action);
                }}
                className={`flex w-full items-center gap-2.5 whitespace-nowrap px-3 py-1.5 touch:min-h-11 text-left text-sm focus-visible:outline-hidden disabled:cursor-default disabled:text-slate-400 disabled:hover:bg-transparent ${
                  item.danger
                    ? 'text-brand-red-primary hover:bg-brand-red-primary/10 focus-visible:bg-brand-red-primary/10'
                    : 'text-slate-700 hover:bg-slate-100 focus-visible:bg-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                <span className="flex-1">{item.label}</span>
                {item.keys && (
                  <span className="pl-6 text-xs text-slate-500" aria-hidden>
                    {item.keys}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
};
