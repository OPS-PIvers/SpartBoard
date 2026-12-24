import { tourFieldAttr } from '@/config/tourAnchors';
import React, { useId } from 'react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import { StationsGlobalConfig, BuildingStationsDefaults } from '@/types';
import { Card } from '@/components/common/Card';
import { FONTS } from '@/config/fonts';
import { HexColorField } from './HexColorField';
import { Select } from '@/components/common/Select';

interface StationsConfigurationPanelProps {
  config: StationsGlobalConfig;
  onChange: (newConfig: StationsGlobalConfig) => void;
}

export const StationsConfigurationPanel: React.FC<
  StationsConfigurationPanelProps
> = ({ config, onChange }) => {
  const fieldId = useId();
  const BUILDINGS = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);
  const canonicalId = canonicalBuildingId(selectedBuildingId);

  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    config.buildingDefaults ?? {}
  );
  const currentBuildingConfig: BuildingStationsDefaults = buildingDefaults[
    canonicalId
  ] ?? {
    buildingId: canonicalId,
  };

  const handleUpdateBuilding = (updates: Partial<BuildingStationsDefaults>) => {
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
          Configure Building Stations Defaults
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
            anchor={tourFieldAttr(
              'admin.widget-config.field',
              'stations',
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

        {/* Default Text Colour */}
        <div>
          <span
            id={`${fieldId}-default-text-colour`}
            className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
          >
            Default Text Colour
          </span>
          <div
            role="group"
            aria-labelledby={`${fieldId}-default-text-colour`}
            {...tourFieldAttr(
              'admin.widget-config.field',
              'stations',
              'fontColor'
            )}
          >
            <HexColorField
              value={currentBuildingConfig.fontColor}
              onChange={(fontColor) => handleUpdateBuilding({ fontColor })}
              fallback="#334155"
              ariaLabel="Pick default stations text colour"
            />
          </div>
        </div>

        {/* Default Surface Colour */}
        <div>
          <span
            id={`${fieldId}-default-surface-colour`}
            className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
          >
            Default Surface Colour
          </span>
          <div
            role="group"
            aria-labelledby={`${fieldId}-default-surface-colour`}
            {...tourFieldAttr(
              'admin.widget-config.field',
              'stations',
              'cardColor'
            )}
          >
            <HexColorField
              value={currentBuildingConfig.cardColor}
              onChange={(cardColor) => handleUpdateBuilding({ cardColor })}
              fallback="#ffffff"
              ariaLabel="Pick default stations surface colour"
            />
          </div>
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
              'stations',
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
            aria-label="Default stations surface opacity"
          />
        </div>
      </Card>
    </div>
  );
};
