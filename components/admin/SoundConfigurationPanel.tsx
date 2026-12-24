import React, { useId } from 'react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import { SoundGlobalConfig, BuildingSoundDefaults } from '@/types';
import { Card } from '@/components/common/Card';
import { tourFieldAttr } from '@/config/tourAnchors';

interface SoundConfigurationPanelProps {
  config: SoundGlobalConfig;
  onChange: (newConfig: SoundGlobalConfig) => void;
}

const VISUAL_OPTIONS: {
  value: BuildingSoundDefaults['visual'];
  label: string;
  description: string;
}[] = [
  {
    value: 'thermometer',
    label: 'Thermometer',
    description: 'Classic rising bar',
  },
  { value: 'speedometer', label: 'Speedometer', description: 'Circular gauge' },
  { value: 'line', label: 'Waveform', description: 'Audio waveform line' },
  { value: 'balls', label: 'Balls', description: 'Bouncing animated balls' },
];

export const SoundConfigurationPanel: React.FC<
  SoundConfigurationPanelProps
> = ({ config, onChange }) => {
  const fieldId = useId();
  const BUILDINGS = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);
  const canonicalId = canonicalBuildingId(selectedBuildingId);

  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    config.buildingDefaults ?? {}
  );
  const currentBuildingConfig: BuildingSoundDefaults = buildingDefaults[
    canonicalId
  ] ?? {
    buildingId: canonicalId,
  };

  const handleUpdateBuilding = (updates: Partial<BuildingSoundDefaults>) => {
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

  const sensitivity = currentBuildingConfig.sensitivity ?? 1;

  return (
    <div className="space-y-6">
      {/* Building Selector */}
      <div>
        <label className="text-xxs font-bold text-slate-500 uppercase mb-2 block">
          Configure Building Sound Meter Defaults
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
            className="grid grid-cols-2 gap-2"
          >
            {VISUAL_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'sound',
                  `visual-${opt.value}`
                )}
                onClick={() => handleUpdateBuilding({ visual: opt.value })}
                aria-pressed={
                  (currentBuildingConfig.visual ?? 'thermometer') === opt.value
                }
                className={`p-2 rounded-lg border text-left transition-colors ${
                  (currentBuildingConfig.visual ?? 'thermometer') === opt.value
                    ? 'bg-brand-blue-primary text-white border-brand-blue-primary shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-bold">{opt.label}</div>
                <div
                  className={`text-xxs mt-0.5 ${
                    (currentBuildingConfig.visual ?? 'thermometer') ===
                    opt.value
                      ? 'text-blue-100'
                      : 'text-slate-400'
                  }`}
                >
                  {opt.description}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Default Sensitivity */}
        <div>
          <label className="text-xxs font-bold text-slate-500 uppercase mb-1 block">
            Default Sensitivity ({sensitivity.toFixed(1)}x)
          </label>
          <p className="text-xxs text-slate-400 mb-2 leading-tight">
            Higher picks up quieter sounds.
          </p>
          <input
            aria-label="Default Sensitivity"
            {...tourFieldAttr(
              'admin.widget-config.field',
              'sound',
              'sensitivity'
            )}
            type="range"
            min="0.1"
            max="3.0"
            step="0.1"
            value={sensitivity}
            onChange={(e) =>
              handleUpdateBuilding({
                sensitivity: parseFloat(e.target.value),
              })
            }
            className="w-full accent-brand-blue-primary"
          />
          <div className="flex justify-between text-xxs text-slate-400 mt-0.5">
            <span>0.1x (Low)</span>
            <span>1.0x (Normal)</span>
            <span>3.0x (High)</span>
          </div>
        </div>
      </Card>
    </div>
  );
};
