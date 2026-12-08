import React, { useId, useState } from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { pieceMarker } from '@/utils/pieceMarker';
import { FieldShell } from './FieldShell';
import {
  fieldClass,
  setsWidth,
  type FieldSize,
  type FieldVariant,
} from './fieldStyles';

interface FieldChromeProps {
  /** Shown above the field. Without one, pass aria-label. */
  label?: string;
  /** Keeps the label for screen readers only. */
  labelHidden?: boolean;
  hint?: string;
  error?: string;
  required?: boolean;
  size?: FieldSize;
  variant?: FieldVariant;
  align?: 'left' | 'center';
  anchor?: TourAnchorAttrs;
  /** Layout only, such as w-20 or flex-1. Lands on the label wrapper when there is one. */
  className?: string;
}

const useFieldChrome = (
  idProp: string | undefined,
  { label, labelHidden, hint, error }: FieldChromeProps
) => {
  const generated = useId();
  const id = idProp ?? generated;
  const messageId = `${id}-message`;
  return {
    id,
    messageId,
    describedBy: (own?: string) =>
      [own, (error ?? hint) ? messageId : undefined]
        .filter(Boolean)
        .join(' ') || undefined,
    visibleLabel: label && !labelHidden ? label : undefined,
    ariaLabel: label && labelHidden ? label : undefined,
  };
};

type NativeInput = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'size' | 'onChange' | 'value' | 'type' | 'className'
>;

export interface TextFieldProps extends NativeInput, FieldChromeProps {
  value: string;
  onChange: (value: string) => void;
  /** For callers that read the event, such as selectionStart or shiftKey. */
  onChangeEvent?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  type?: 'text' | 'email' | 'url' | 'search' | 'tel' | 'password';
  inputRef?: React.Ref<HTMLInputElement>;
}

/** The app's text box: boxed, inline or mono, with an optional label, hint and error. */
export const TextField: React.FC<TextFieldProps> = ({
  value,
  onChange,
  onChangeEvent,
  label,
  labelHidden,
  hint,
  error,
  required,
  size,
  variant,
  align,
  anchor,
  className = '',
  type = 'text',
  inputRef,
  id: idProp,
  'aria-label': ariaLabelProp,
  ...rest
}) => {
  const chrome = useFieldChrome(idProp, { label, labelHidden, hint, error });
  const control = (
    <input // no-tour-anchor: each caller passes its own anchor
      {...rest}
      {...anchor}
      ref={inputRef}
      id={chrome.id}
      type={type}
      value={value}
      required={required}
      aria-label={ariaLabelProp ?? chrome.ariaLabel}
      aria-invalid={error ? true : rest['aria-invalid']}
      aria-describedby={chrome.describedBy(rest['aria-describedby'])}
      onChange={(e) => {
        onChangeEvent?.(e);
        onChange(e.target.value);
      }}
      className={`${fieldClass({ size, variant, align, invalid: Boolean(error), fullWidth: chrome.visibleLabel ? true : !setsWidth(className) })} ${chrome.visibleLabel ? '' : className}`}
    />
  );
  const marker = pieceMarker('TextField', {
    label,
    placeholder: rest.placeholder,
    value,
    size,
    variant,
    hint,
    error,
    disabled: rest.disabled,
  });
  if (!chrome.visibleLabel) {
    return error || hint ? (
      <div {...marker} className={`space-y-1.5 ${className}`}>
        {control}
        <FieldMessage id={chrome.messageId} hint={hint} error={error} />
      </div>
    ) : (
      React.cloneElement(control, marker)
    );
  }
  return (
    <div {...marker} className={className}>
      <FieldShell
        label={chrome.visibleLabel}
        required={required}
        htmlFor={chrome.id}
        hint={hint}
        error={error}
        messageId={chrome.messageId}
      >
        {control}
      </FieldShell>
    </div>
  );
};

type NativeTextarea = Omit<
  React.TextareaHTMLAttributes<HTMLTextAreaElement>,
  'onChange' | 'value' | 'className'
>;

export interface TextAreaFieldProps extends NativeTextarea, FieldChromeProps {
  value: string;
  onChange: (value: string) => void;
  onChangeEvent?: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  /** Which way the box can be dragged taller. */
  resize?: 'none' | 'y';
  inputRef?: React.Ref<HTMLTextAreaElement>;
}

/** The app's multi-line text box, same look and label rules as TextField. */
export const TextAreaField: React.FC<TextAreaFieldProps> = ({
  value,
  onChange,
  onChangeEvent,
  label,
  labelHidden,
  hint,
  error,
  required,
  size,
  variant,
  align,
  anchor,
  className = '',
  resize = 'y',
  rows = 3,
  inputRef,
  id: idProp,
  'aria-label': ariaLabelProp,
  ...rest
}) => {
  const chrome = useFieldChrome(idProp, { label, labelHidden, hint, error });
  const control = (
    <textarea // no-tour-anchor: each caller passes its own anchor
      {...rest}
      {...anchor}
      ref={inputRef}
      id={chrome.id}
      rows={rows}
      value={value}
      required={required}
      aria-label={ariaLabelProp ?? chrome.ariaLabel}
      aria-invalid={error ? true : rest['aria-invalid']}
      aria-describedby={chrome.describedBy(rest['aria-describedby'])}
      onChange={(e) => {
        onChangeEvent?.(e);
        onChange(e.target.value);
      }}
      className={`${fieldClass({ size, variant, align, invalid: Boolean(error), fullWidth: chrome.visibleLabel ? true : !setsWidth(className) })} ${resize === 'none' ? 'resize-none' : 'resize-y'} ${chrome.visibleLabel ? '' : className}`}
    />
  );
  const marker = pieceMarker('TextAreaField', {
    label,
    placeholder: rest.placeholder,
    value,
    size,
    variant,
    hint,
    error,
    rows,
    disabled: rest.disabled,
  });
  if (!chrome.visibleLabel) {
    return error || hint ? (
      <div {...marker} className={`space-y-1.5 ${className}`}>
        {control}
        <FieldMessage id={chrome.messageId} hint={hint} error={error} />
      </div>
    ) : (
      React.cloneElement(control, marker)
    );
  }
  return (
    <div {...marker} className={className}>
      <FieldShell
        label={chrome.visibleLabel}
        required={required}
        htmlFor={chrome.id}
        hint={hint}
        error={error}
        messageId={chrome.messageId}
      >
        {control}
      </FieldShell>
    </div>
  );
};

const FieldMessage: React.FC<{ id: string; hint?: string; error?: string }> = ({
  id,
  hint,
  error,
}) => (
  <p
    id={id}
    className={error ? 'text-xs text-brand-red' : 'text-xs text-slate-500'}
  >
    {error ?? hint}
  </p>
);

export interface NumberFieldProps
  extends Omit<NativeInput, 'min' | 'max' | 'step'>, FieldChromeProps {
  value: number | undefined;
  /** Runs for each valid number typed, after normalize. */
  onChange: (value: number) => void;
  /** Runs while the text is empty or just "-". */
  onInvalid?: () => void;
  /** Clamp or round a typed number before it is saved. */
  normalize?: (n: number) => number;
  min?: number;
  max?: number;
  step?: number;
  inputRef?: React.Ref<HTMLInputElement>;
}

/** Number box that keeps a half-typed entry like "-" or an empty box until it loses focus. */
export const NumberField: React.FC<NumberFieldProps> = ({
  value,
  onChange,
  onInvalid,
  normalize,
  onFocus,
  onBlur,
  align,
  label,
  labelHidden,
  hint,
  error,
  required,
  size,
  variant,
  anchor,
  className = '',
  inputRef,
  id: idProp,
  'aria-label': ariaLabelProp,
  ...rest
}) => {
  const committed = value === undefined ? '' : String(value);
  const [draft, setDraft] = useState(committed);
  const [prevCommitted, setPrevCommitted] = useState(committed);
  const [focused, setFocused] = useState(false);
  if (prevCommitted !== committed) {
    setPrevCommitted(committed);
    // A normalized save must not overwrite what the person is still typing.
    if (!focused) setDraft(committed);
  }
  const chrome = useFieldChrome(idProp, { label, labelHidden, hint, error });
  const control = (
    <input // no-tour-anchor: each caller passes its own anchor
      {...rest}
      {...anchor}
      ref={inputRef}
      id={chrome.id}
      type="number"
      value={draft}
      required={required}
      aria-label={ariaLabelProp ?? chrome.ariaLabel}
      aria-invalid={error ? true : rest['aria-invalid']}
      aria-describedby={chrome.describedBy(rest['aria-describedby'])}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = e.target.valueAsNumber;
        if (e.target.value === '' || Number.isNaN(n)) {
          onInvalid?.();
          return;
        }
        const next = normalize ? normalize(n) : n;
        if (next !== value) onChange(next);
      }}
      onFocus={(e) => {
        setFocused(true);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        setDraft(committed);
        onBlur?.(e);
      }}
      className={`${fieldClass({ size, variant, align, invalid: Boolean(error), fullWidth: chrome.visibleLabel ? true : !setsWidth(className) })} ${chrome.visibleLabel ? '' : className}`}
    />
  );
  const marker = pieceMarker('NumberField', {
    label,
    value,
    size,
    min: rest.min,
    max: rest.max,
    disabled: rest.disabled,
  });
  if (!chrome.visibleLabel) {
    return error || hint ? (
      <div {...marker} className={`space-y-1.5 ${className}`}>
        {control}
        <FieldMessage id={chrome.messageId} hint={hint} error={error} />
      </div>
    ) : (
      React.cloneElement(control, marker)
    );
  }
  return (
    <div {...marker} className={className}>
      <FieldShell
        label={chrome.visibleLabel}
        required={required}
        htmlFor={chrome.id}
        hint={hint}
        error={error}
        messageId={chrome.messageId}
      >
        {control}
      </FieldShell>
    </div>
  );
};
