import React from 'react';
import type { TextSizePresetField } from '@/components/settings/schema/types';
import type { FieldProps } from '../FieldProps';
import { StepSlider } from '@/components/common/StepSlider';
import {
  AUTO_TEXT_SIZE_STEP,
  TEXT_SIZE_PRESETS,
  presetFromScale,
} from '@/config/widgetAppearance';
import type { TextConfig } from '@/types';

type TextSizeValue = NonNullable<TextConfig['textSizePreset']>;

export const TextSizePreset: React.FC<
  FieldProps<TextSizePresetField<string>>
> = ({ value, onChange, id, describedBy, labelId, disabled, ctx }) => {
  const rawScale = ctx.config.scaleMultiplier;
  const offersAuto =
    ctx.widget.type === 'text' &&
    (value === AUTO_TEXT_SIZE_STEP.id ||
      ctx.canAccessFeature('note-auto-text'));
  const steps: readonly { id: TextSizeValue; label: string }[] = offersAuto
    ? [AUTO_TEXT_SIZE_STEP, ...TEXT_SIZE_PRESETS]
    : TEXT_SIZE_PRESETS;
  const selected =
    typeof value === 'string'
      ? (value as TextSizeValue)
      : presetFromScale(typeof rawScale === 'number' ? rawScale : 1);

  return (
    <div id={id}>
      <StepSlider
        steps={steps.map((p) => ({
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
