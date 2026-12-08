// The app's checkbox: a native box in brand blue with its label, description and tour anchor.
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
  /** A second, smaller line under the label. */
  description?: React.ReactNode;
  /** Required when there is no label, such as a table row selector. */
  ariaLabel?: string;
  /** The mixed state of a select-all box. */
  indeterminate?: boolean;
  size?: 'sm' | 'md';
  /** `start` lines the box up with the first line of a wrapping label. */
  align?: 'center' | 'start';
  disabled?: boolean;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  /** Click on the box itself, such as stopping a row click. */
  onClick?: React.MouseEventHandler<HTMLInputElement>;
  /** Inline style on the box, for sizes set by container units. */
  style?: React.CSSProperties;
  testId?: string;
  /** Tooltip on the whole row. */
  title?: string;
  id?: string;
  name?: string;
  anchor?: TourAnchorAttrs;
  /** Spans the full width of its row instead of hugging its label. */
  fullWidth?: boolean;
  /** Layout only: padding, border, hover background. Without a label it styles the box itself. */
  className?: string;
  /** Text colour and weight of the label. */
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
