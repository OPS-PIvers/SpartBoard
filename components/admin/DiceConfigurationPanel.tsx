import React, { useId } from 'react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import { DiceGlobalConfig, BuildingDiceDefaults } from '@/types';
import { Card } from '@/components/common/Card';
import { tourFieldAttr } from '@/config/tourAnchors';

interface DiceConfigurationPanelProps {
  config: DiceGlobalConfig;
  onChange: (newConfig: DiceGlobalConfig) => void;
}

const DICE_COUNTS = [1, 2, 3, 4, 5, 6];

export const DiceConfigurationPanel: React.FC<DiceConfigurationPanelProps> = ({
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
  const currentBuildingConfig: BuildingDiceDefaults = buildingDefaults[
    canonicalId
  ] ?? {
    buildingId: canonicalId,
  };

  const handleUpdateBuilding = (updates: Partial<BuildingDiceDefaults>) => {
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

  const currentCount = currentBuildingConfig.count ?? 1;

  return (
    <div className="space-y-6">
      {/* Building Selector */}
      <div>
        <label className="text-xxs font-bold text-slate-500 uppercase mb-2 block">
          Configure Building Dice Defaults
        </label>
        <BuildingSelector
          selectedId={selectedBuildingId}
          onSelect={setSelectedBuildingId}
        />
      </div>

      <Card rounded="xl" shadow="none" className="bg-slate-50 space-y-4">
        {/* Default Dice Count */}
        <div>
          <span
            id={`${fieldId}-default-number-of-dice`}
            className="text-xxs font-bold text-slate-500 uppercase mb-2 block"
          >
            Default Number of Dice
          </span>
          <div
            role="group"
            aria-labelledby={`${fieldId}-default-number-of-dice`}
            className="flex gap-2"
          >
            {DICE_COUNTS.map((count) => (
              <button
                key={count}
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'dice',
                  `count-${count}`
                )}
                onClick={() => handleUpdateBuilding({ count })}
                aria-pressed={currentCount === count}
                className={`flex-1 py-2 rounded-lg border-2 text-sm font-black transition-all ${
                  currentCount === count
                    ? 'bg-brand-blue-primary text-white border-brand-blue-primary shadow-xs'
                    : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                }`}
              >
                {count}
              </button>
            ))}
          </div>
          <p className="text-xxs text-slate-400 mt-1.5">
            Widget default: 1 die
          </p>
        </div>
      </Card>
    </div>
  );
};
