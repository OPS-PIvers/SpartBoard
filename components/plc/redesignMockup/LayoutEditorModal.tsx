import React from 'react';
import { ArrowDown, ArrowUp, type LucideIcon } from 'lucide-react';
import { IconButton } from '@/components/common/IconButton';
import { Toggle } from '@/components/common/Toggle';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export const OrderRow: React.FC<{
  label: string;
  icon?: LucideIcon;
  on: boolean;
  index: number;
  count: number;
  note?: React.ReactNode;
  lockedOn?: boolean;
  disabled?: boolean;
  onMove: (d: number) => void;
  onToggle: (on: boolean) => void;
  switchLabel?: string;
  anchors?: {
    up?: TourAnchorAttrs;
    down?: TourAnchorAttrs;
    toggle?: TourAnchorAttrs;
  };
}> = ({
  label,
  icon: Icon,
  on,
  index,
  count,
  note,
  lockedOn = false,
  disabled = false,
  onMove,
  onToggle,
  switchLabel,
  anchors,
}) => (
  <li className="flex items-center gap-3 py-2">
    {Icon && (
      <Icon className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
    )}
    <span
      className={`min-w-0 flex-1 truncate text-sm ${on && !disabled ? 'text-slate-800' : 'text-slate-500'}`}
    >
      {label}
    </span>
    {note}
    <IconButton
      icon={<ArrowUp className="h-3.5 w-3.5" />}
      label={`Move ${label} up`}
      size="sm"
      disabled={index === 0}
      onClick={() => onMove(-1)}
      {...anchors?.up}
    />
    <IconButton
      icon={<ArrowDown className="h-3.5 w-3.5" />}
      label={`Move ${label} down`}
      size="sm"
      disabled={index === count - 1}
      onClick={() => onMove(1)}
      {...anchors?.down}
    />
    <span title={lockedOn ? 'The landing page is always on' : undefined}>
      <Toggle
        size="sm"
        checked={on && !disabled}
        disabled={lockedOn || disabled}
        onChange={onToggle}
        label={switchLabel ?? `Show ${label}`}
        anchor={anchors?.toggle}
      />
    </span>
  </li>
);
