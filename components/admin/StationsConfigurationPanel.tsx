import { tourFieldAttr } from '@/config/tourAnchors';
import React from 'react';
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

/**
 * Admin building-default panel for the Stations widget. Exposes the four
 * appearance fields the widget actually consumes (font family, text colour,
 * card surface colour, card opacity). `fontFamily` is stored in the shared
 * `TypographySettings` value space (`FONTS` ids like `'font-sans'`), so the
 * value seeded into a new widget instance matches what the teacher's own
 * Appearance tab would write — keeping the in-widget font selector in sync.
 */
export const StationsConfigurationPanel: React.FC<
  StationsConfigurationPanelProps
> = ({ config, onChange }) => {
  const BUILDINGS = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);
  // useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.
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
          <label className="text-xxs font-bold text-slate-500 uppercase mb-1 block">
            Default Font Family
          </label>
          <Select
            anchor={tourFieldAttr(
              'admin.widget-config.field',
              'stations',
              'fontFamily'
            )}
            value={currentBuildingConfig.fontFamily ?? 'global'}
            onChange={(next) => {
              const selected = next;
              handleUpdateBuilding({
                // 'global' is the sentinel for "inherit the dashboard font" —
                // persist it as undefined so saved configs only ever hold a
                // concrete FONTS id (mirrors TypographySettings behaviour).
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
          <label className="text-xxs font-bold text-slate-500 uppercase mb-1 block">
            Default Text Colour
          </label>
          <div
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
          <label className="text-xxs font-bold text-slate-500 uppercase mb-1 block">
            Default Surface Colour
          </label>
          <div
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
