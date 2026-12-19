import React from 'react';
import { ChevronRight, type LucideIcon } from 'lucide-react';

type SidebarNavRowProps = Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'className' | 'children' | 'type'
> & {
  label: React.ReactNode;
  icon?: LucideIcon;
  logo?: React.ReactNode;
  dot?: boolean;
  badge?: React.ReactNode;
  trailing?: React.ReactNode;
};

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
