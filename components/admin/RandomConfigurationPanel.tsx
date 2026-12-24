import React, { useId } from 'react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import { RandomGlobalConfig, BuildingRandomDefaults } from '@/types';
import { SettingsRow } from '@/components/common/SettingsRow';
import { Card } from '@/components/common/Card';
import { tourFieldAttr } from '@/config/tourAnchors';

interface RandomConfigurationPanelProps {
  config: RandomGlobalConfig;
  onChange: (newConfig: RandomGlobalConfig) => void;
}

const VISUAL_STYLE_OPTIONS: {
  value: BuildingRandomDefaults['visualStyle'];
  label: string;
  description: string;
}[] = [
  { value: 'wheel', label: 'Wheel', description: 'Spinning prize wheel' },
  { value: 'slots', label: 'Slots', description: 'Slot machine spin' },
  { value: 'flash', label: 'Flash', description: 'Rapid text generator' },
];

export const RandomConfigurationPanel: React.FC<
  RandomConfigurationPanelProps
> = ({ config, onChange }) => {
  const fieldId = useId();
  const BUILDINGS = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);
  const canonicalId = canonicalBuildingId(selectedBuildingId);

  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    config.buildingDefaults ?? {}
  );
  const currentBuildingConfig: BuildingRandomDefaults = buildingDefaults[
    canonicalId
  ] ?? {
    buildingId: canonicalId,
  };

  const handleUpdateBuilding = (updates: Partial<BuildingRandomDefaults>) => {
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

  return (
    <div className="space-y-6">
      {/* Building Selector */}
      <div>
        <label className="text-xxs font-bold text-slate-500 uppercase mb-2 block">
          Configure Building Random Picker Defaults
        </label>
        <BuildingSelector
          selectedId={selectedBuildingId}
          onSelect={setSelectedBuildingId}
        />
      </div>

      <Card rounded="xl" shadow="none" className="bg-slate-50 space-y-4">
        {/* Default Visual Style */}
        <div>
          <span
            id={`${fieldId}-default-visual-style`}
            className="text-xxs font-bold text-slate-500 uppercase mb-2 block"
          >
            Default Visual Style
          </span>
          <div
            role="group"
            aria-labelledby={`${fieldId}-default-visual-style`}
            className="flex gap-1.5"
          >
            {VISUAL_STYLE_OPTIONS.map((opt) => {
              const isSelected =
                (currentBuildingConfig.visualStyle ?? 'flash') === opt.value;
              return (
                <button
                  key={opt.value}
                  {...tourFieldAttr(
                    'admin.widget-config.field',
                    'random',
                    `visualStyle-${opt.value}`
                  )}
                  onClick={() =>
                    handleUpdateBuilding({ visualStyle: opt.value })
                  }
                  aria-pressed={isSelected}
                  className={`flex-1 p-2 rounded-lg border text-left transition-colors ${
                    isSelected
                      ? 'bg-brand-blue-primary text-white border-brand-blue-primary shadow-xs'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-bold">{opt.label}</div>
                  <div
                    className={`text-xxs mt-0.5 ${isSelected ? 'text-blue-100' : 'text-slate-400'}`}
                  >
                    {opt.description}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sound Enabled */}
        <Card rounded="lg" padding="sm" className="shadow-none">
          <SettingsRow
            labelClassName="text-xxs font-bold text-slate-700"
            label="Sound Effects"
            toggle={{
              checked: currentBuildingConfig.soundEnabled ?? true,
              onChange: (checked) =>
                handleUpdateBuilding({ soundEnabled: checked }),
              size: 'xs',
              showLabels: false,
              anchor: tourFieldAttr(
                'admin.widget-config.field',
                'random',
                'soundEnabled'
              ),
            }}
          />
        </Card>
      </Card>
    </div>
  );
};
