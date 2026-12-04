// The app's checkbox: a native box in brand blue with its label beside it.
import React from 'react';

export interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: React.ReactNode;
  disabled?: boolean;
  id?: string;
}

export const Checkbox: React.FC<CheckboxProps> = ({
  checked,
  onChange,
  label,
  disabled = false,
  id,
}) => (
  <label
    className={`inline-flex items-center gap-2 text-sm font-medium text-slate-700 ${
      disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
    }`}
  >
    {/* no-tour-anchor: callers tag the checkbox they render */}
    <input
      id={id}
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      className="h-4 w-4 shrink-0 rounded-sm accent-brand-blue-primary"
    />
    {label}
  </label>
);
