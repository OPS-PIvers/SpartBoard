import React, { useId } from 'react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import { NoteGlobalConfig, BuildingNoteDefaults } from '@/types';
import { STICKY_NOTE_COLORS } from '@/config/colors';
import { FONTS } from '@/config/fonts';
import { Card } from '@/components/common/Card';
import { HexColorField } from './HexColorField';
import { tourFieldAttr } from '@/config/tourAnchors';
import { Select } from '@/components/common/Select';

interface NoteConfigurationPanelProps {
  config: NoteGlobalConfig;
  onChange: (newConfig: NoteGlobalConfig) => void;
}

const STICKY_COLOR_OPTIONS = Object.entries(STICKY_NOTE_COLORS).map(
  ([name, hex]) => ({ name, hex })
);

const FONT_SIZE_OPTIONS = [
  { value: 14, label: 'Small' },
  { value: 18, label: 'Medium' },
  { value: 24, label: 'Large' },
  { value: 32, label: 'X-Large' },
];

const VERTICAL_ALIGN_OPTIONS = [
  { value: 'top', label: 'Top' },
  { value: 'center', label: 'Center' },
  { value: 'bottom', label: 'Bottom' },
] as const;

export const NoteConfigurationPanel: React.FC<NoteConfigurationPanelProps> = ({
  config,
  onChange,
}) => {
  const fieldId = useId();
  const BUILDINGS = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);
  const canonicalId = canonicalBuildingId(selectedBuildingId);

  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    config.buildingDefaults ?? {}
  );
  const currentBuildingConfig: BuildingNoteDefaults = buildingDefaults[
    canonicalId
  ] ?? {
    buildingId: canonicalId,
  };

  const handleUpdateBuilding = (updates: Partial<BuildingNoteDefaults>) => {
    onChange({
      ...config,
      buildingDefaults: {
        ...buildingDefaults,
        [canonicalId]: {
          ...currentBuildingConfig,
          ...updates,
        },
      },
    });
  };

  const activeColor =
    currentBuildingConfig.bgColor ?? STICKY_NOTE_COLORS.yellow;
  const activeFontSize = currentBuildingConfig.fontSize ?? 18;
  const activeVerticalAlign = currentBuildingConfig.verticalAlign ?? 'center';

  return (
    <div className="space-y-6">
      {/* Building Selector */}
      <div>
        <label className="text-xxs font-bold text-slate-500 uppercase mb-2 block">
          Configure Building Note Defaults
        </label>
        <BuildingSelector
          selectedId={selectedBuildingId}
          onSelect={setSelectedBuildingId}
        />
      </div>

      <Card rounded="xl" shadow="none" className="bg-slate-50 space-y-4">
        {/* Default Background Color */}
        <div>
          <span
            id={`${fieldId}-default-background-color`}
            className="text-xxs font-bold text-slate-500 uppercase mb-2 block"
          >
            Default Background Color
          </span>
          <div
            role="group"
            aria-labelledby={`${fieldId}-default-background-color`}
            className="flex gap-2"
          >
            {STICKY_COLOR_OPTIONS.map(({ name, hex }) => (
              <button
                key={name}
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'text',
                  `bgColor-${name}`
                )}
                onClick={() => handleUpdateBuilding({ bgColor: hex })}
                title={name.charAt(0).toUpperCase() + name.slice(1)}
                style={{ backgroundColor: hex }}
                aria-pressed={activeColor === hex}
                className={`w-9 h-9 rounded-lg border-2 transition-all ${
                  activeColor === hex
                    ? 'border-brand-blue-primary scale-110 shadow-xs'
                    : 'border-transparent hover:border-slate-300'
                }`}
              />
            ))}
          </div>
          <p className="text-xxs text-slate-500 mt-1">
            Current: <span className="font-mono">{activeColor}</span>
          </p>
        </div>

        {/* Default Font Size */}
        <div>
          <span
            id={`${fieldId}-default-font-size`}
            className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
          >
            Default Font Size
          </span>
          <div
            role="group"
            aria-labelledby={`${fieldId}-default-font-size`}
            className="flex gap-1.5"
          >
            {FONT_SIZE_OPTIONS.map(({ value, label }) => (
              <button
                key={value}
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'text',
                  `fontSize-${value}`
                )}
                onClick={() => handleUpdateBuilding({ fontSize: value })}
                aria-pressed={activeFontSize === value}
                className={`flex-1 py-1.5 text-xxs font-bold rounded-lg border transition-colors ${
                  activeFontSize === value
                    ? 'bg-brand-blue-primary text-white border-brand-blue-primary shadow-xs'
                    : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {label}
                <span className="block text-xxs opacity-70">{value}px</span>
              </button>
            ))}
          </div>
        </div>

        {/* Default Font Family */}
        <div>
          <label
            htmlFor={`${fieldId}-default-font-family`}
            className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
          >
            Default Font Family
          </label>
          <Select
            id={`${fieldId}-default-font-family`}
            anchor={tourFieldAttr(
              'admin.widget-config.field',
              'text',
              'fontFamily'
            )}
            value={currentBuildingConfig.fontFamily ?? 'global'}
            onChange={(next) => {
              const selected = next;
              handleUpdateBuilding({
                fontFamily: selected === 'global' ? undefined : selected,
              });
            }}
            size="sm"
          >
            {FONTS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.id === 'global'
                  ? 'Global (Dashboard default)'
                  : `${f.label} (${f.icon})`}
              </option>
            ))}
          </Select>
        </div>

        {/* Default Text Color */}
        <div>
          <label className="text-xxs font-bold text-slate-500 uppercase mb-1 block">
            Default Text Color
          </label>
          <HexColorField
            anchors={{
              swatch: tourFieldAttr(
                'admin.widget-config.field',
                'text',
                'fontColorSwatch'
              ),
              input: tourFieldAttr(
                'admin.widget-config.field',
                'text',
                'fontColorInput'
              ),
              clear: tourFieldAttr(
                'admin.widget-config.field',
                'text',
                'fontColorClear'
              ),
            }}
            value={currentBuildingConfig.fontColor}
            onChange={(fontColor) => handleUpdateBuilding({ fontColor })}
            fallback="#334155"
            ariaLabel="Pick default note text color"
          />
        </div>

        {/* Default Vertical Alignment */}
        <div>
          <span
            id={`${fieldId}-default-vertical-alignment`}
            className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
          >
            Default Vertical Alignment
          </span>
          <div
            role="group"
            aria-labelledby={`${fieldId}-default-vertical-alignment`}
            className="flex gap-1.5"
          >
            {VERTICAL_ALIGN_OPTIONS.map(({ value, label }) => (
              <button
                key={value}
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'text',
                  `verticalAlign-${value}`
                )}
                onClick={() => handleUpdateBuilding({ verticalAlign: value })}
                aria-pressed={activeVerticalAlign === value}
                className={`flex-1 py-1.5 text-xxs font-bold rounded-lg border transition-colors ${
                  activeVerticalAlign === value
                    ? 'bg-brand-blue-primary text-white border-brand-blue-primary shadow-xs'
                    : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </Card>
    </div>
  );
};
