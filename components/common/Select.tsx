// The app's dropdown: a native select (opened as the app's own list by utils/selectMenu) with one shared look.
import React, { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { pieceMarker } from '@/utils/pieceMarker';
import { FieldShell } from './FieldShell';
import {
  FIELD_ERROR_CLASS,
  FIELD_HINT_CLASS,
  FIELD_SIZES,
  fieldClass,
  setsWidth,
  type FieldSize,
} from './fieldStyles';

export type SelectLook = 'boxed' | 'quiet' | 'dark' | 'glass';
/** `scaled` sits on a widget face and grows with the widget and its text size. */
export type SelectSize = FieldSize | 'scaled';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SelectOptionGroup<T extends string = string> {
  group: string;
  options: SelectOption<T>[];
}

type NativeSelect = Omit<
  React.SelectHTMLAttributes<HTMLSelectElement>,
  'size' | 'onChange' | 'value' | 'className' | 'children'
>;

export interface SelectProps<T extends string = string> extends NativeSelect {
  value: T;
  onChange: (value: T) => void;
  /** Rows of the list; groups draw a heading above their rows. */
  options?: (SelectOption<T> | SelectOptionGroup<T>)[];
  /** A first row with an empty value, such as "Select a class". */
  placeholder?: string;
  /** Shown above the field. Without one, pass aria-label. */
  label?: string;
  labelHidden?: boolean;
  hint?: string;
  error?: string;
  size?: SelectSize;
  /** Font size for `size="scaled"`; padding and chevron follow it. */
  scaledFontSize?: string;
  /** `boxed` is the form field; `quiet` reads as text in a toolbar; `dark` sits on slate-800; `glass` sits on a frosted panel. */
  look?: SelectLook;
  anchor?: TourAnchorAttrs;
  selectRef?: React.Ref<HTMLSelectElement>;
  /** For callers that read the event. */
  onChangeEvent?: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  /** Layout only, such as w-40 or flex-1. */
  className?: string;
  /** Raw option elements, for callers that build them; options wins when both are set. */
  children?: React.ReactNode;
}

const CHEVRON_SIZE: Record<FieldSize, number> = {
  xs: 12,
  sm: 14,
  md: 16,
  lg: 18,
};
const CHEVRON_RIGHT: Record<FieldSize, string> = {
  xs: 'right-1.5',
  sm: 'right-2',
  md: 'right-2.5',
  lg: 'right-3',
};
const ARROW_ROOM: Record<FieldSize, string> = {
  xs: 'pr-5',
  sm: 'pr-7',
  md: 'pr-8',
  lg: 'pr-10',
};
const QUIET_SIZES: Record<FieldSize, string> = {
  xs: 'py-0.5 pl-1 text-xxs',
  sm: 'py-1 pl-1.5 text-xs',
  md: 'py-1 pl-2 text-sm',
  lg: 'py-1.5 pl-2.5 text-base',
};
const SCALED_FONT_SIZE =
  'calc(min(13px, 3.8cqmin) * var(--widget-text-scale, 1))';
const SCALED_SELECT_STYLE: React.CSSProperties = {
  fontSize: 'inherit',
  padding: '0.3em 1.9em 0.3em 0.6em',
};
const QUIET =
  'rounded-md border border-transparent bg-transparent font-semibold text-slate-700 hover:bg-slate-100 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40 disabled:text-slate-400 disabled:hover:bg-transparent';
const GLASS =
  'rounded-xl! border border-white/60 bg-white/80 font-bold text-slate-600 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 disabled:text-slate-400';
const DARK =
  'border border-slate-600 bg-slate-800 text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-light/50 focus:border-brand-blue-light disabled:text-slate-400';

const SCALED_LOOK: Record<SelectLook, string> = {
  boxed:
    'rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 focus:border-brand-blue-primary disabled:bg-slate-50 disabled:text-slate-500',
  quiet: QUIET,
  dark: `rounded-md ${DARK}`,
  glass: GLASS,
};

const selectClass = (
  look: SelectLook,
  size: SelectSize,
  invalid: boolean
): string => {
  if (size === 'scaled')
    return `${SCALED_LOOK[look]} ${invalid ? 'border-brand-red!' : ''} ${look === 'quiet' ? 'field-sizing-content' : 'w-full'} min-w-0 cursor-pointer appearance-none truncate disabled:cursor-not-allowed`;
  const box =
    look === 'quiet'
      ? `${QUIET} ${QUIET_SIZES[size]} field-sizing-content`
      : look === 'glass'
        ? `${FIELD_SIZES[size]} ${GLASS}`
        : look === 'dark'
          ? `${FIELD_SIZES[size]} ${DARK} ${invalid ? 'border-brand-red!' : ''}`
          : fieldClass({ size, invalid, fullWidth: false });
  return `${box} ${look === 'quiet' ? '' : 'w-full'} min-w-0 cursor-pointer appearance-none truncate ${ARROW_ROOM[size]} disabled:cursor-not-allowed`;
};

const isGroup = <T extends string>(
  o: SelectOption<T> | SelectOptionGroup<T>
): o is SelectOptionGroup<T> => 'group' in o;

const renderOption = <T extends string>(o: SelectOption<T>) => (
  <option key={o.value} value={o.value} disabled={o.disabled}>
    {o.label}
  </option>
);

/** One choice from a list: the field look of TextField, a drawn chevron, and the app's own list when opened. */
export const Select = <T extends string = string>({
  value,
  onChange,
  onChangeEvent,
  options,
  placeholder,
  label,
  labelHidden,
  hint,
  error,
  size = 'md',
  scaledFontSize = SCALED_FONT_SIZE,
  look = 'boxed',
  anchor,
  selectRef,
  className = '',
  children,
  style,
  id: idProp,
  'aria-label': ariaLabelProp,
  ...rest
}: SelectProps<T>): React.ReactElement => {
  const generated = useId();
  const id = idProp ?? generated;
  const messageId = `${id}-message`;
  const visibleLabel = label && !labelHidden ? label : undefined;
  const fullWidth =
    look !== 'quiet' && (visibleLabel ? true : !setsWidth(className));
  const describedBy =
    [rest['aria-describedby'], (error ?? hint) ? messageId : undefined]
      .filter(Boolean)
      .join(' ') || undefined;

  const scaled = size === 'scaled';
  const field = (
    <span
      className={`relative ${fullWidth ? 'flex w-full' : `inline-flex ${/(^|\s)max-w-/.test(className) ? '' : 'max-w-full'}`} ${visibleLabel || look === 'quiet' || error || hint ? '' : className} items-center`}
      style={scaled ? { fontSize: scaledFontSize } : undefined}
    >
      <select // no-tour-anchor: each caller passes its own anchor
        {...rest}
        {...anchor}
        ref={selectRef}
        id={id}
        value={value}
        aria-label={ariaLabelProp ?? (labelHidden ? label : undefined)}
        aria-invalid={error ? true : rest['aria-invalid']}
        aria-describedby={describedBy}
        onChange={(e) => {
          onChangeEvent?.(e);
          onChange(e.target.value as T);
        }}
        className={selectClass(
          look,
          size,
          Boolean(error) || rest['aria-invalid'] === true
        )}
        style={scaled ? { ...SCALED_SELECT_STYLE, ...style } : style}
      >
        {placeholder !== undefined && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options
          ? options.map((o) =>
              isGroup(o) ? (
                <optgroup key={`group-${o.group}`} label={o.group}>
                  {o.options.map(renderOption)}
                </optgroup>
              ) : (
                renderOption(o)
              )
            )
          : children}
      </select>
      <ChevronDown
        size={scaled ? '1em' : CHEVRON_SIZE[size]}
        aria-hidden="true"
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 ${scaled ? 'right-[0.5em]' : CHEVRON_RIGHT[size]} ${look === 'dark' ? 'text-slate-300' : 'text-slate-400'}`}
      />
    </span>
  );
  const marker = pieceMarker('Select', {
    label,
    options: options
      ?.flatMap((o) => (isGroup(o) ? o.options : [o]))
      .map((o) => o.label)
      .join('\n'),
    value,
    size,
    look,
    hint,
    error,
    disabled: rest.disabled,
  });

  if (visibleLabel) {
    return (
      <div {...marker} className={className}>
        <FieldShell
          label={visibleLabel}
          required={rest.required}
          htmlFor={id}
          hint={hint}
          error={error}
          messageId={messageId}
        >
          {field}
        </FieldShell>
      </div>
    );
  }
  if (error || hint) {
    return (
      <div {...marker} className={`space-y-1.5 ${className}`}>
        {field}
        <p
          id={messageId}
          className={error ? FIELD_ERROR_CLASS : FIELD_HINT_CLASS}
        >
          {error ?? hint}
        </p>
      </div>
    );
  }
  return look === 'quiet' ? (
    <span {...marker} className={`inline-flex ${className}`}>
      {field}
    </span>
  ) : (
    React.cloneElement(field, marker)
  );
};
