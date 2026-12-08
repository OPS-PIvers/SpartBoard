import React from 'react';
import { Check } from 'lucide-react';
import type { ActivityWallAppearance } from '@/types';
import { BACKGROUND_COLORS, BACKGROUND_GRADIENTS } from '@/config/backgrounds';
import { useBackgrounds } from '@/hooks/useBackgrounds';
import { tourAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

interface AppearancePickerProps {
  value: ActivityWallAppearance;
  onChange: (appearance: ActivityWallAppearance) => void;
  widgetId: string;
  widgetType: string;
}

const swatchClass = (selected: boolean) =>
  `relative h-12 w-full overflow-hidden rounded-lg border transition focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary ${
    selected
      ? 'border-brand-blue-primary ring-2 ring-brand-blue-primary/40'
      : 'border-slate-200 hover:border-slate-300'
  }`;

const SelectedMark: React.FC = () => (
  <span className="absolute inset-0 flex items-center justify-center bg-slate-900/30">
    <Check className="h-5 w-5 text-white" />
  </span>
);

/** Wall background picker; presets come from `admin_backgrounds` via `useBackgrounds()` (teacher-context only). */
export const AppearancePicker: React.FC<AppearancePickerProps> = ({
  value,
  onChange,
  widgetId,
  widgetType,
}) => {
  const { presets } = useBackgrounds();

  return (
    <div
      {...tourAttr('activity-wall-editor.appearance', widgetId, widgetType)}
      className="space-y-4"
    >
      <div>
        <SectionLabel
          as="p"
          size="xs"
          tracking="wider"
          tone="secondary"
          space="md"
        >
          Gradients
        </SectionLabel>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
          {BACKGROUND_GRADIENTS.map((gradient) => {
            const selected =
              value.kind === 'gradient' && value.value === gradient.id;
            return (
              // no-tour-anchor: one swatch per option, the tour points at the Appearance group
              <button
                key={gradient.id}
                type="button"
                aria-label={`Gradient ${gradient.label}`}
                aria-pressed={selected}
                onClick={() =>
                  onChange({ kind: 'gradient', value: gradient.id })
                }
                className={`${swatchClass(selected)} ${gradient.id}`}
              >
                {selected && <SelectedMark />}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <SectionLabel
          as="p"
          size="xs"
          tracking="wider"
          tone="secondary"
          space="md"
        >
          Colors
        </SectionLabel>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
          {BACKGROUND_COLORS.map((color) => {
            const selected = value.kind === 'color' && value.value === color.id;
            return (
              // no-tour-anchor: one swatch per option, the tour points at the Appearance group
              <button
                key={color.id}
                type="button"
                aria-label={`Color ${color.id.replace('bg-', '')}`}
                aria-pressed={selected}
                onClick={() => onChange({ kind: 'color', value: color.id })}
                className={`${swatchClass(selected)} ${color.id}`}
              >
                {selected && <SelectedMark />}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <SectionLabel
          as="p"
          size="xs"
          tracking="wider"
          tone="secondary"
          space="md"
        >
          Images
        </SectionLabel>
        {presets.length === 0 ? (
          <p className="text-xs text-slate-600">
            No background images are available for your account.
          </p>
        ) : (
          <div className="grid max-h-48 grid-cols-4 gap-2 overflow-y-auto pr-1 sm:grid-cols-6 pb-1">
            {presets.map((preset) => {
              const selected =
                value.kind === 'image' && value.value === preset.id;
              return (
                // no-tour-anchor: one preset per image, the tour points at the Appearance group
                <button
                  key={preset.id}
                  type="button"
                  aria-label={`Image ${preset.label}`}
                  aria-pressed={selected}
                  onClick={() => onChange({ kind: 'image', value: preset.id })}
                  className={swatchClass(selected)}
                >
                  <img
                    src={preset.thumbnailUrl ?? preset.id}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                  {selected && <SelectedMark />}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
