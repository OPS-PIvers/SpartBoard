import React from 'react';
import type { FieldProps } from '../FieldProps';
import type { TextField as TextFieldSchema } from '@/components/settings/schema/types';
import { TextField as CommonTextField } from '@/components/common/TextField';
import { resolveLabel } from '../resolveLabel';

export const TextField: React.FC<FieldProps<TextFieldSchema<string>>> = ({
  field,
  value,
  onChange,
  id,
  describedBy,
  disabled,
  ctx,
}) => {
  const placeholder = field.placeholder
    ? resolveLabel(ctx.t, ctx.widget.type, field.placeholder)
    : undefined;

  return (
    <CommonTextField
      id={id}
      value={typeof value === 'string' ? value : ''}
      onChange={onChange}
      onBlur={(e) => {
        const normalized = field.normalizeOnBlur?.(e.target.value);
        if (normalized !== undefined && normalized !== e.target.value) {
          onChange(normalized);
        }
      }}
      placeholder={placeholder}
      maxLength={field.maxLength}
      disabled={disabled}
      aria-describedby={describedBy}
      size="sm"
    />
  );
};
