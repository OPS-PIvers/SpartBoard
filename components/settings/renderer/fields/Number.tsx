import React from 'react';
import type { FieldProps } from '../FieldProps';
import type { NumberField as NumberFieldSchema } from '@/components/settings/schema/types';
import { NumberField as CommonNumberField } from '@/components/common/TextField';

export const NumberField: React.FC<FieldProps<NumberFieldSchema<string>>> = ({
  field,
  value,
  onChange,
  id,
  describedBy,
  disabled,
}) => {
  const clamp = (n: number) => {
    let out = n;
    if (field.min !== undefined) out = Math.max(field.min, out);
    if (field.max !== undefined) out = Math.min(field.max, out);
    return out;
  };

  return (
    <CommonNumberField
      id={id}
      value={typeof value === 'number' ? value : undefined}
      onChange={onChange}
      normalize={clamp}
      min={field.min}
      max={field.max}
      step={field.step}
      disabled={disabled}
      aria-describedby={describedBy}
      size="sm"
    />
  );
};
