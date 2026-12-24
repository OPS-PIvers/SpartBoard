import { tourFieldAttr } from '@/config/tourAnchors';
import React, { useId } from 'react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import {
  NeedDoPutThenGlobalConfig,
  BuildingNeedDoPutThenDefaults,
  TextSizePreset,
} from '@/types';
import { Card } from '@/components/common/Card';
import { FONTS } from '@/config/fonts';
import { HexColorField } from './HexColorField';
import { Select } from '@/components/common/Select';

interface NeedDoPutThenConfigurationPanelProps {
  config: NeedDoPutThenGlobalConfig;
  onChange: (newConfig: NeedDoPutThenGlobalConfig) => void;
}

const TEXT_SIZE_PRESET_OPTIONS: { value: TextSizePreset; label: string }[] = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
  { value: 'x-large', label: 'Extra Large' },
];

export const NeedDoPutThenConfigurationPanel: React.FC<
  NeedDoPutThenConfigurationPanelProps
> = ({ config, onChange }) => {
  const fieldId = useId();
  const BUILDINGS = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);
  const canonicalId = canonicalBuildingId(selectedBuildingId);

  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    config.buildingDefaults ?? {}
  );
  const currentBuildingConfig: BuildingNeedDoPutThenDefaults = buildingDefaults[
    canonicalId
  ] ?? {
    buildingId: canonicalId,
  };

  const handleUpdateBuilding = (
    updates: Partial<BuildingNeedDoPutThenDefaults>
  ) => {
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

  const cardOpacity = currentBuildingConfig.cardOpacity ?? 1;

  return (
    <div className="space-y-6">
      {/* Building Selector */}
      <div>
        <label className="text-xxs font-bold text-slate-500 uppercase mb-2 block">
          Configure Building Need / Do / Put / Then Defaults
        </label>
        <BuildingSelector
          selectedId={selectedBuildingId}
          onSelect={setSelectedBuildingId}
        />
      </div>

      <Card rounded="xl" shadow="none" className="bg-slate-50 space-y-4">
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
            value={currentBuildingConfig.fontFamily ?? 'global'}
            anchor={tourFieldAttr(
              'admin.widget-config.field',
              'need-do-put-then',
              'fontFamily'
            )}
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

        {/* Default Text Size */}
        <div>
          <label
            htmlFor={`${fieldId}-default-text-size`}
            className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
          >
            Default Text Size
          </label>
          <Select
            id={`${fieldId}-default-text-size`}
            value={currentBuildingConfig.textSizePreset ?? 'medium'}
            anchor={tourFieldAttr(
              'admin.widget-config.field',
              'need-do-put-then',
              'textSizePreset'
            )}
            onChange={(next) =>
              handleUpdateBuilding({
                textSizePreset: next,
              })
            }
            size="sm"
          >
            {TEXT_SIZE_PRESET_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </div>

        {/* Default Text Colour */}
        <div
          {...tourFieldAttr(
            'admin.widget-config.field',
            'need-do-put-then',
            'fontColor'
          )}
        >
          <label className="text-xxs font-bold text-slate-500 uppercase mb-1 block">
            Default Text Colour
          </label>
          <HexColorField
            value={currentBuildingConfig.fontColor}
            onChange={(fontColor) => handleUpdateBuilding({ fontColor })}
            fallback="#1e293b"
            ariaLabel="Pick default Need / Do / Put / Then text colour"
          />
        </div>

        {/* Default Surface Colour */}
        <div
          {...tourFieldAttr(
            'admin.widget-config.field',
            'need-do-put-then',
            'cardColor'
          )}
        >
          <label className="text-xxs font-bold text-slate-500 uppercase mb-1 block">
            Default Surface Colour
          </label>
          <HexColorField
            value={currentBuildingConfig.cardColor}
            onChange={(cardColor) => handleUpdateBuilding({ cardColor })}
            fallback="#ffffff"
            ariaLabel="Pick default Need / Do / Put / Then surface colour"
          />
        </div>

        {/* Default Surface Opacity */}
        <div>
          <label className="text-xxs font-bold text-slate-500 uppercase mb-1 block">
            Default Surface Opacity ({Math.round(cardOpacity * 100)}%)
          </label>
          <input
            type="range"
            {...tourFieldAttr(
              'admin.widget-config.field',
              'need-do-put-then',
              'cardOpacity'
            )}
            min="0"
            max="1"
            step="0.05"
            value={cardOpacity}
            onChange={(e) =>
              handleUpdateBuilding({
                cardOpacity: parseFloat(e.target.value),
              })
            }
            className="w-full accent-brand-blue-primary"
            aria-label="Default Need / Do / Put / Then surface opacity"
          />
        </div>
      </Card>
    </div>
  );
};
