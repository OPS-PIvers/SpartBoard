import React from 'react';
import { Check, ChevronRight } from 'lucide-react';
import {
  menuPanelClass,
  menuRowClass,
  type MenuPanelLook,
} from './menuPanelStyles';
import { Spinner } from '@/components/common/Spinner';

export type MenuIcon = React.ComponentType<{
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}>;

export interface MenuPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  look?: MenuPanelLook;
}

export const MenuPanel = React.forwardRef<HTMLDivElement, MenuPanelProps>(
  ({ look = 'default', className = '', children, ...rest }, ref) => (
    <div
      ref={ref}
      role="menu"
      className={`${menuPanelClass(look)} ${className}`}
      {...rest}
    >
      {children}
    </div>
  )
);
MenuPanel.displayName = 'MenuPanel';

export interface MenuRowProps extends Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'children'
> {
  label: string;
  icon?: MenuIcon;
  loading?: boolean;
  iconClassName?: string;
  destructive?: boolean;
  roomy?: boolean;
  hint?: string;
  description?: string;
  checked?: boolean;
  hasSub?: boolean;
}

export const MenuRowContent: React.FC<
  Pick<
    MenuRowProps,
    | 'icon'
    | 'iconClassName'
    | 'loading'
    | 'label'
    | 'hint'
    | 'description'
    | 'checked'
    | 'hasSub'
  > & { checkHidden?: boolean }
> = ({
  icon: Icon,
  iconClassName,
  loading,
  label,
  hint,
  description,
  checked,
  hasSub,
  checkHidden,
}) => (
  <>
    {loading ? (
      <Spinner size="xs" className="shrink-0" />
    ) : (
      Icon && (
        <Icon
          size={14}
          className={`shrink-0 ${description ? 'mt-[3px]' : ''} ${iconClassName ?? ''}`}
        />
      )
    )}
    <span className="min-w-0 flex-1">
      <span className="block truncate">{label}</span>
      {description && (
        <span className="block text-xs font-normal text-slate-500">
          {description}
        </span>
      )}
    </span>
    {hint && (
      <kbd className="shrink-0 font-sans text-xxs text-slate-500">{hint}</kbd>
    )}
    {checked && (
      <Check
        size={14}
        className="shrink-0 text-brand-blue-primary"
        {...(checkHidden
          ? { 'aria-hidden': true }
          : { 'aria-label': 'Selected' })}
      />
    )}
    {hasSub && (
      <ChevronRight
        size={14}
        className="shrink-0 text-slate-400"
        aria-hidden="true"
      />
    )}
  </>
);

export const MenuRow = React.forwardRef<HTMLButtonElement, MenuRowProps>(
  (
    {
      label,
      icon,
      iconClassName,
      loading,
      destructive,
      roomy,
      hint,
      description,
      checked,
      hasSub,
      className = '',
      ...rest
    },
    ref
  ) => (
    // no-tour-anchor: the caller spreads its own anchor onto this row
    <button
      ref={ref}
      type="button"
      role="menuitem"
      className={`${menuRowClass(destructive, roomy)} ${description ? 'items-start!' : ''} ${className}`}
      {...rest}
    >
      <MenuRowContent
        icon={icon}
        iconClassName={iconClassName}
        loading={loading}
        label={label}
        hint={hint}
        description={description}
        checked={checked}
        hasSub={hasSub}
        checkHidden={
          rest.role === 'menuitemradio' || rest.role === 'menuitemcheckbox'
        }
      />
    </button>
  )
);
MenuRow.displayName = 'MenuRow';
