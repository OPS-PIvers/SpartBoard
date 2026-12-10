import React, { useId, useState } from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { isImeComposing } from '@/utils/imeComposing';
import { Toggle } from '@/components/common/Toggle';
import { handleRadioGroupKeyDown } from '@/components/common/radioGroupKeyNav';

/** The one label style for every assign step row; nested rows show their parent through StepSubRows. */
export const STEP_LABEL_CLASS =
  'min-w-0 text-sm font-bold text-brand-blue-dark';
const STEP_LABEL_UNAVAILABLE_CLASS = 'min-w-0 text-sm font-bold text-slate-400';

export const StepRowLabel: React.FC<{
  text: string;
  htmlFor?: string;
  unavailable?: boolean;
}> = ({ text, htmlFor, unavailable = false }) => {
  const className = unavailable
    ? STEP_LABEL_UNAVAILABLE_CLASS
    : STEP_LABEL_CLASS;
  return htmlFor ? (
    <label htmlFor={htmlFor} className={className}>
      {text}
    </label>
  ) : (
    <span className={className}>{text}</span>
  );
};

export const StepRow: React.FC<{
  label: string;
  hint?: string;
  hintId?: string;
  /** Id of the control the label names, for a select or input. */
  htmlFor?: string;
  title?: string;
  /** Greys the label for an option this item can't use. */
  unavailable?: boolean;
  /** Drops a wide control (a segmented choice) under the label when the row is narrow. */
  wrap?: boolean;
  children?: React.ReactNode;
}> = ({ label, hint, hintId, htmlFor, title, unavailable, wrap, children }) => (
  <div title={title}>
    <div
      className={`flex min-h-8 items-center justify-between gap-x-3 ${wrap ? 'flex-wrap gap-y-1' : ''}`}
    >
      <StepRowLabel text={label} htmlFor={htmlFor} unavailable={unavailable} />
      {children}
    </div>
    {hint && (
      <p id={hintId} className="pr-16 text-xxs text-slate-500">
        {hint}
      </p>
    )}
  </div>
);

export const StepToggleRow: React.FC<{
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  unavailable?: boolean;
  hint?: string;
  title?: string;
  /** Rendered left of the toggle (a number field while the setting is on). */
  field?: React.ReactNode;
  anchor?: TourAnchorAttrs;
}> = ({
  label,
  checked,
  onChange,
  disabled,
  unavailable,
  hint,
  title,
  field,
  anchor,
}) => {
  const hintId = useId();
  return (
    <StepRow
      label={label}
      hint={hint}
      hintId={hintId}
      title={title}
      unavailable={unavailable}
    >
      <span className="flex shrink-0 items-center gap-2">
        {field}
        <Toggle
          checked={checked}
          onChange={onChange}
          size="sm"
          showLabels
          label={label}
          disabled={disabled}
          anchor={anchor}
          describedBy={hint ? hintId : undefined}
        />
      </span>
    </StepRow>
  );
};

/** Whole-number input that clamps and commits on blur or Enter. */
export const StepNumberField: React.FC<{
  value: number;
  min: number;
  max: number;
  onCommit: (next: number) => void;
  ariaLabel: string;
  unit?: string;
  widthClass?: string;
  anchor?: TourAnchorAttrs;
}> = ({
  value,
  min,
  max,
  onCommit,
  ariaLabel,
  unit,
  widthClass = 'w-16',
  anchor,
}) => {
  const [draft, setDraft] = useState(String(value));
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setDraft(String(value));
  }
  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    const next = Number.isFinite(parsed)
      ? Math.min(max, Math.max(min, parsed))
      : value;
    setDraft(String(next));
    if (next !== value) onCommit(next);
  };
  return (
    <span className="flex items-center gap-2">
      <input
        {...anchor}
        type="number"
        min={min}
        max={max}
        value={draft}
        aria-label={ariaLabel}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !isImeComposing(e)) commit();
        }}
        className={`${widthClass} rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm text-slate-800 tabular-nums focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary`}
      />
      {unit && <span className="text-xs text-slate-500">{unit}</span>}
    </span>
  );
};

/** Indented sub-settings under a parent toggle. */
export const StepSubRows: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <div className="ml-1 space-y-1.5 border-l-2 border-slate-100 pl-3">
    {children}
  </div>
);

export function StepSegmented<V extends string>({
  label,
  options,
  value,
  onSelect,
  anchor,
}: {
  label: string;
  options: readonly { value: V; label: string }[];
  value: V;
  onSelect: (next: V) => void;
  anchor: (value: V) => TourAnchorAttrs;
}): React.ReactElement {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) =>
        handleRadioGroupKeyDown(e, options, (o) => onSelect(o.value))
      }
      className="inline-flex overflow-hidden rounded-lg border border-slate-200 bg-white"
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onSelect(opt.value)}
            {...anchor(opt.value)}
            className={
              'px-3 py-1.5 text-xs font-bold transition ' +
              (active
                ? 'bg-brand-blue-primary text-white'
                : 'text-slate-600 hover:bg-slate-50')
            }
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
