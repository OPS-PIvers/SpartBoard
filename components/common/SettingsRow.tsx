// One setting: a label and optional hint on the left, its control on the right (switch, choice group or any field).
import React, { useId } from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { pieceMarker } from '@/utils/pieceMarker';
import { Toggle } from './Toggle';
import { SegmentedControl } from './SegmentedControl';

interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ElementType;
  anchor?: TourAnchorAttrs;
  disabled?: boolean;
  title?: string;
}

interface SettingsRowBase {
  label: React.ReactNode;
  hint?: React.ReactNode;
  disabled?: boolean;
  /** Small uppercase brand-blue label used inside collapsible section bodies. */
  compact?: boolean;
  /** Accessible name when the label is not plain text. */
  ariaLabel?: string;
  /** Hairline under the row, for a list of settings. */
  divided?: boolean;
  /** Layout only: padding, margins. */
  className?: string;
  /** Text colour and weight of the label. */
  labelClassName?: string;
}

interface ToggleProps {
  toggle: {
    checked: boolean;
    onChange: (checked: boolean) => void;
    anchor?: TourAnchorAttrs;
    size?: 'xs' | 'sm' | 'md';
    showLabels?: boolean;
    variant?: 'standard' | 'transparent';
    activeColor?: string;
  };
  choice?: never;
  children?: never;
}

interface ChoiceProps<T extends string> {
  choice: {
    value: T;
    onChange: (value: T) => void;
    options: ChoiceOption<T>[];
    anchor?: TourAnchorAttrs;
    size?: 'default' | 'xxs' | 'touch';
  };
  toggle?: never;
  children?: never;
}

interface FieldProps {
  /** Any control; given the row's id so the label can name it. */
  children: React.ReactNode | ((id: string) => React.ReactNode);
  toggle?: never;
  choice?: never;
}

/** The row's one control, for wrappers that pass it through. */
export type SettingsRowControl<T extends string = string> =
  ToggleProps | ChoiceProps<T> | FieldProps;

export type SettingsRowProps<T extends string = string> = SettingsRowBase &
  SettingsRowControl<T>;

export const SETTINGS_ROW_LABEL = 'text-sm font-bold text-brand-blue-dark';
const COMPACT_LABEL =
  'text-xxs font-bold text-brand-blue-primary/60 uppercase tracking-widest';

/** The settings row every panel uses; the control wraps under the label when the row is narrow. */
export const SettingsRow = <T extends string = string>(
  props: SettingsRowProps<T>
): React.ReactElement => {
  const {
    label,
    hint,
    disabled,
    compact = false,
    ariaLabel,
    divided = false,
    className = '',
    labelClassName,
  } = props;
  const id = useId();
  const hintId = `${id}-hint`;
  const labelId = `${id}-label`;
  const name = ariaLabel ?? (typeof label === 'string' ? label : undefined);
  const textClass =
    labelClassName ?? (compact ? COMPACT_LABEL : SETTINGS_ROW_LABEL);

  let control: React.ReactNode;
  let labelFor: string | undefined = id;
  if (props.toggle) {
    const t = props.toggle;
    control = (
      <Toggle
        id={id}
        checked={t.checked}
        onChange={t.onChange}
        size={t.size ?? 'sm'}
        showLabels={t.showLabels ?? true}
        variant={t.variant}
        activeColor={t.activeColor}
        label={name}
        disabled={disabled}
        anchor={t.anchor}
        describedBy={hint ? hintId : undefined}
      />
    );
  } else if (props.choice) {
    const c = props.choice;
    labelFor = undefined;
    control = (
      <SegmentedControl
        role="radiogroup"
        value={c.value}
        onChange={c.onChange}
        options={c.options.map((o) => ({
          ...o,
          disabled: disabled ? true : o.disabled,
        }))}
        ariaLabel={name}
        ariaLabelledBy={name ? undefined : labelId}
        anchor={c.anchor}
        size={c.size}
      />
    );
  } else {
    control =
      typeof props.children === 'function'
        ? props.children(id)
        : props.children;
    if (typeof props.children !== 'function') labelFor = undefined;
  }

  const Label = labelFor ? 'label' : 'span';
  return (
    <div
      {...pieceMarker('SettingsRow', {
        label: typeof label === 'string' ? label : undefined,
        hint: typeof hint === 'string' ? hint : undefined,
        control: props.toggle ? 'toggle' : props.choice ? 'choice' : 'select',
        checked: props.toggle?.checked,
        value: props.choice?.value,
        options: props.choice?.options.map((o) => o.label).join('\n'),
        disabled,
      })}
      className={`${divided ? 'border-b border-slate-100 py-2.5 last:border-b-0' : ''} ${disabled ? 'opacity-40' : ''} ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <Label
          id={labelId}
          htmlFor={labelFor}
          className={`min-w-0 flex-1 basis-40 ${labelFor && !disabled ? 'cursor-pointer' : ''} ${textClass}`}
        >
          {label}
        </Label>
        <div className="flex max-w-full shrink-0 items-center">{control}</div>
      </div>
      {hint && (
        <p id={hintId} className="mt-0.5 text-xxs text-slate-500">
          {hint}
        </p>
      )}
    </div>
  );
};
