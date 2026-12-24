import React from 'react';
import type { FontFamilyField } from '@/components/settings/schema/types';
import type { FieldProps } from '../FieldProps';
import { FontSelect } from '@/components/common/FontSelect';

export const FontFamily: React.FC<FieldProps<FontFamilyField<string>>> = ({
  value,
  onChange,
  id,
  describedBy,
  labelId,
  disabled,
}) => (
  <div id={id}>
    <FontSelect
      value={typeof value === 'string' ? value : 'global'}
      onChange={(fontId) => onChange(fontId === 'global' ? undefined : fontId)}
      labelId={labelId}
      describedBy={describedBy}
      disabled={disabled}
    />
  </div>
);
