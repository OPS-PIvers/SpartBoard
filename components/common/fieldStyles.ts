// The one look for text fields: TextField, TextAreaField, NumberField and every field-shaped class string.
export type FieldSize = 'xs' | 'sm' | 'md' | 'lg';
export type FieldVariant = 'boxed' | 'inline' | 'mono';

export const FIELD_SIZES: Record<FieldSize, string> = {
  xs: 'px-2 py-1 text-xs rounded-sm',
  sm: 'px-2.5 py-1.5 text-xs rounded-lg',
  md: 'px-3 py-2 text-sm rounded-lg',
  lg: 'px-4 py-2.5 text-base rounded-xl',
};

const BOXED =
  'bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 focus:border-brand-blue-primary disabled:bg-slate-50 disabled:text-slate-500';

export const FIELD_VARIANTS: Record<FieldVariant, string> = {
  boxed: BOXED,
  inline:
    'bg-transparent border border-transparent text-slate-900 placeholder:text-slate-400 hover:border-slate-200 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 focus:border-brand-blue-primary disabled:text-slate-500',
  mono: `${BOXED} font-mono bg-slate-50`,
};

export interface FieldClassOptions {
  size?: FieldSize;
  variant?: FieldVariant;
  align?: 'left' | 'center';
  invalid?: boolean;
  /** Fills its row; off when the caller sets a width. */
  fullWidth?: boolean;
}

/** Class string for a text-like input or textarea; layout classes (width, flex) are added by the caller. */
export const fieldClass = ({
  size = 'md',
  variant = 'boxed',
  align = 'left',
  invalid = false,
  fullWidth = true,
}: FieldClassOptions = {}): string =>
  [
    fullWidth ? 'w-full' : '',
    FIELD_SIZES[size],
    FIELD_VARIANTS[variant],
    align === 'center' ? 'text-center tabular-nums' : '',
    invalid ? 'border-brand-red! focus:ring-brand-red/30!' : '',
  ]
    .filter(Boolean)
    .join(' ');

export const FIELD_HINT_CLASS = 'text-xs text-slate-500';
export const FIELD_ERROR_CLASS = 'text-xs text-brand-red';

/** True when a layout class already sets the width, so the field should not add w-full. */
export const setsWidth = (className: string): boolean =>
  /(^|\s)(w-\S+|flex-1)(\s|$)/.test(className);
