// The one look of an open menu: panel and rows. OverflowMenu, SplitButton and the Help menus draw with these.
import React from 'react';
import { Check, ChevronRight } from 'lucide-react';
import {
  menuPanelClass,
  menuRowClass,
  type MenuPanelLook,
} from './menuPanelStyles';
import { Spinner } from '@/components/common/Spinner';

type MenuIcon = React.ComponentType<{
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}>;

export interface MenuPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  look?: MenuPanelLook;
}

/** The open menu's box; rows go inside as MenuRow. */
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
  /** Spinner in place of the icon. */
  loading?: boolean;
  /** Colours the icon, e.g. a status. */
  iconClassName?: string;
  destructive?: boolean;
  /** Taller rows for a touch-first menu such as Help. */
  roomy?: boolean;
  /** Shortcut at the end of the row, e.g. "Ctrl+D". */
  hint?: string;
  /** A second, plain line under the label. */
  description?: string;
  checked?: boolean;
  /** Arrow at the end for a row that opens a side menu. */
  hasSub?: boolean;
}

/** The icon, label, shortcut, check and arrow of one menu row. */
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
      <kbd className="shrink-0 font-sans text-xxs text-slate-400">{hint}</kbd>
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

/** One menu row; the caller passes its tour anchor. */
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
