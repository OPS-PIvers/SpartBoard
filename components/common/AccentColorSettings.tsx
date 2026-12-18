import React from 'react';
import { Palette, LucideIcon } from 'lucide-react';
import { TEXT_COLOR_SWATCHES } from '@/config/widgetAppearance';
import { ColorPresetPicker } from './ColorPresetPicker';

interface AccentColorSettingsProps {
  label: string;
  value?: string;
  fallback: string;
  fallbackLabel?: string;
  onChange: (color: string | undefined) => void;
  icon?: LucideIcon | React.ElementType;
  hideLabel?: boolean;
}

export const AccentColorSettings: React.FC<AccentColorSettingsProps> = ({
  label,
  value,
  fallback,
  fallbackLabel = 'Match',
  onChange,
  icon = Palette,
  hideLabel = false,
}) => (
  <ColorPresetPicker
    hideLabel={hideLabel}
    label={label}
    presets={TEXT_COLOR_SWATCHES}
    value={value}
    fallback={fallback}
    onChange={onChange}
    onClear={() => onChange(undefined)}
    clearLabel={fallbackLabel}
    icon={icon}
  />
);
