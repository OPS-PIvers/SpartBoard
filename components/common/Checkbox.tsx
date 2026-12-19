import React, { useLayoutEffect, useRef } from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { pieceMarker } from '@/utils/pieceMarker';

export interface CheckboxProps {
  checked: boolean;
  onChange: (
    checked: boolean,
    event: React.ChangeEvent<HTMLInputElement>
  ) => void;
  label?: React.ReactNode;
  description?: React.ReactNode;
  ariaLabel?: string;
  indeterminate?: boolean;
  size?: 'sm' | 'md';
  align?: 'center' | 'start';
  disabled?: boolean;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  onClick?: React.MouseEventHandler<HTMLInputElement>;
  style?: React.CSSProperties;
  testId?: string;
  title?: string;
  id?: string;
  name?: string;
  anchor?: TourAnchorAttrs;
  fullWidth?: boolean;
  className?: string;
  labelClassName?: string;
}

const BOX = {
  sm: 'h-3.5 w-3.5',
  md: 'h-4 w-4',
} as const;
const TEXT = { sm: 'text-xs', md: 'text-sm' } as const;

export const Checkbox: React.FC<CheckboxProps> = ({
  checked,
  onChange,
  label,
  description,
  ariaLabel,
  indeterminate = false,
  size = 'md',
  align = 'center',
  disabled = false,
  ariaLabelledBy,
  ariaDescribedBy,
  onClick,
  style,
  testId,
  title,
  id,
  name,
  anchor,
  fullWidth = false,
  className = '',
  labelClassName = 'block font-medium text-slate-700',
}) => {
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);

  const input = (
    <input
      {...pieceMarker('Checkbox', {
        checked,
        label: typeof label === 'string' ? label : undefined,
        disabled,
      })}
      {...anchor}
      ref={ref}
      id={id}
      name={name}
      type="checkbox"
      checked={checked}
      disabled={disabled}
      data-testid={testId}
      aria-label={label ? undefined : ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      onClick={onClick}
      style={style}
      title={label || description ? undefined : title}
      onChange={(e) => onChange(e.target.checked, e)}
      className={`${BOX[size]} shrink-0 rounded-sm accent-brand-blue-primary ${
        align === 'start' ? 'mt-0.5' : ''
      } ${label || description ? '' : className}`}
    />
  );
  if (!label && !description) return input;
  return (
    <label
      title={title}
      className={`gap-2 ${fullWidth ? 'flex w-full' : 'inline-flex'} ${
        align === 'start' ? 'items-start' : 'items-center'
      } ${TEXT[size]} ${
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
      } ${className}`}
    >
      {input}
      <span className="min-w-0 flex-1">
        <span className={labelClassName}>{label}</span>
        {description && (
          <span className="block text-xs leading-relaxed text-slate-600">
            {description}
          </span>
        )}
      </span>
    </label>
  );
};
