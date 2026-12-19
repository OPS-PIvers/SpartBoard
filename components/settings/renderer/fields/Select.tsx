import React from 'react';
import type { FieldProps } from '../FieldProps';
import type { SelectField as SelectFieldSchema } from '@/components/settings/schema/types';
import { Select } from '@/components/common/Select';
import { resolveLabel } from '../resolveLabel';

export const SelectField: React.FC<FieldProps<SelectFieldSchema<string>>> = ({
  field,
  value,
  onChange,
  id,
  describedBy,
  disabled,
  ctx,
}) => {
  const current =
    typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  return (
    <Select // no-tour-anchor: covered by the settings.field row anchor
      id={id}
      size="sm"
      value={current}
      disabled={disabled}
      aria-describedby={describedBy}
      onChange={(next) => {
        const option = field.options.find((o) => String(o.value) === next);
        onChange(option ? option.value : next);
      }}
      options={field.options.map((option) => ({
        value: String(option.value),
        label: resolveLabel(ctx.t, ctx.widget.type, option.label),
      }))}
    />
  );
};
