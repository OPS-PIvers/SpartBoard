// A label and a Toggle that act as one switch: clicking the label flips it.
import React, { useId } from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { Toggle } from '@/components/common/Toggle';

export interface ToggleRowProps {
  label: React.ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
  disabled?: boolean;
  /** Small uppercase brand-blue label used inside collapsible section bodies. */
  compact?: boolean;
  /** `row` spreads label and switch across the width; `inline` keeps them together. */
  layout?: 'row' | 'inline';
  size?: 'xs' | 'sm' | 'md';
  showLabels?: boolean;
  variant?: 'standard' | 'transparent';
  activeColor?: string;
  /** Accessible name when the label is not plain text. */
  ariaLabel?: string;
  anchor?: TourAnchorAttrs;
  /** Layout only: padding, min height, hover background. */
  className?: string;
  /** Text colour and weight of the label. */
  labelClassName?: string;
}

const ROW_LABEL = 'text-sm font-bold text-brand-blue-dark';
const COMPACT_LABEL =
  'text-xxs font-bold text-brand-blue-primary/60 uppercase tracking-widest';
const INLINE_LABEL = 'text-sm font-semibold text-slate-700';

export const ToggleRow: React.FC<ToggleRowProps> = ({
  label,
  checked,
  onChange,
  hint,
  disabled,
  compact = false,
  layout = 'row',
  size = 'sm',
  showLabels = true,
  variant,
  activeColor,
  ariaLabel,
  anchor,
  className = '',
  labelClassName,
}) => {
  const id = useId();
  const textClass =
    labelClassName ??
    (compact ? COMPACT_LABEL : layout === 'inline' ? INLINE_LABEL : ROW_LABEL);
  const toggle = (
    <Toggle
      id={id}
      checked={checked}
      onChange={onChange}
      size={size}
      showLabels={showLabels}
      variant={variant}
      activeColor={activeColor}
      label={ariaLabel ?? (typeof label === 'string' ? label : undefined)}
      disabled={disabled}
      anchor={anchor}
    />
  );
  if (layout === 'inline') {
    return (
      <label
        htmlFor={id}
        className={`inline-flex items-center gap-2 rounded-lg px-2 py-1 transition-colors ${
          disabled
            ? 'cursor-not-allowed opacity-50'
            : 'cursor-pointer hover:bg-slate-100'
        } ${className}`}
      >
        <span className={textClass}>{label}</span>
        {toggle}
      </label>
    );
  }
  return (
    <div className={`${disabled ? 'opacity-40' : ''} ${className}`}>
      <div className="flex items-center justify-between gap-3">
        <label
          htmlFor={id}
          className={`min-w-0 flex-1 ${disabled ? '' : 'cursor-pointer'} ${textClass}`}
        >
          {label}
        </label>
        {toggle}
      </div>
      {hint && <p className="text-xxs text-slate-500 mt-0.5">{hint}</p>}
    </div>
  );
};
