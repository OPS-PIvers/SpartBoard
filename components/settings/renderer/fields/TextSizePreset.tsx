import React from 'react';
import type { TextSizePresetField } from '@/components/settings/schema/types';
import type { FieldProps } from '../FieldProps';
import { StepSlider } from '@/components/common/StepSlider';
import { TEXT_SIZE_PRESETS, presetFromScale } from '@/config/widgetAppearance';
import type { TextSizePreset as TextSizePresetValue } from '@/types';

export const TextSizePreset: React.FC<
  FieldProps<TextSizePresetField<string>>
> = ({ value, onChange, id, describedBy, labelId, disabled, ctx }) => {
  const rawScale = ctx.config.scaleMultiplier;
  const selected =
    typeof value === 'string'
      ? (value as TextSizePresetValue)
      : presetFromScale(typeof rawScale === 'number' ? rawScale : 1);

  return (
    <div id={id}>
      <StepSlider
        steps={TEXT_SIZE_PRESETS.map((p) => ({
          value: p.id,
          label: p.label,
        }))}
        value={selected}
        onChange={(preset) => onChange(preset)}
        labelId={labelId}
        describedBy={describedBy}
        disabled={disabled}
      />
    </div>
  );
};
