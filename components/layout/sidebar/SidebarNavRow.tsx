import React from 'react';
import { ChevronRight, type LucideIcon } from 'lucide-react';

type SidebarNavRowProps = Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'className' | 'children' | 'type'
> & {
  label: React.ReactNode;
  /** Every row icon gets the same brand blue tile; pass `logo` only for a real product logo. */
  icon?: LucideIcon;
  logo?: React.ReactNode;
  /** Red dot on the icon tile. */
  dot?: boolean;
  /** Content of the blue count pill. */
  badge?: React.ReactNode;
  /** Anything else shown before the chevron (status dots, other badges). */
  trailing?: React.ReactNode;
};

/** One row of the main menu; the only place a row's icon color is set. */
export const SidebarNavRow: React.FC<SidebarNavRowProps> = ({
  label,
  icon: Icon,
  logo,
  dot = false,
  badge,
  trailing,
  ...buttonProps
}) => (
  <button
    {...buttonProps}
    type="button"
    className="group flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-brand-blue-lighter/40 transition-colors text-left"
  >
    <span className="relative w-8 h-8 rounded-lg bg-brand-blue-lighter flex items-center justify-center shrink-0">
      {logo ??
        (Icon && (
          <Icon className="w-4 h-4 text-brand-blue-light group-hover:text-brand-blue-primary transition-colors" />
        ))}
      {dot && (
        <span
          className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-brand-red-primary border-2 border-white"
          aria-hidden="true"
        />
      )}
    </span>
    <span className="grow text-[13px]">{label}</span>
    {badge !== undefined && (
      <span className="text-xxs bg-brand-blue-lighter text-brand-blue-primary px-2 py-0.5 rounded-full font-bold whitespace-nowrap">
        {badge}
      </span>
    )}
    {trailing}
    <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-brand-blue-primary transition-colors" />
  </button>
);
